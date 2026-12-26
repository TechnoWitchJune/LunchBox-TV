import { describe, it, expect } from "vitest";
import {
  FUTURE_TOLERANCE_MS,
  compareVersion,
  mergeRecord,
  mergeWatchState,
  createMemoryState,
} from "./merge.js";

const NOW = 1_766_745_600_000;
const H = 60 * 60 * 1000;

let seq = 0;
function rec(fields) {
  return { v: 1, op: "upsert", dev: "AAA", seq: seq++, ...fields };
}

function ws(ts, dev, data) {
  return {
    ts,
    dev,
    data: {
      profile_id: "p1",
      media_key: "movie:603",
      tmdb_id: 603,
      media_type: "movie",
      duration_s: 8160,
      position_s: 0,
      completed: 0,
      last_played: 0,
      play_count: 1,
      ...data,
    },
  };
}

describe("compareVersion", () => {
  it.each([
    [{ ts: 1, dev: "A" }, { ts: 2, dev: "A" }, -1],
    [{ ts: 2, dev: "A" }, { ts: 1, dev: "Z" }, 1],
    [{ ts: 5, dev: "A" }, { ts: 5, dev: "B" }, -1],
    [{ ts: 5, dev: "B" }, { ts: 5, dev: "A" }, 1],
    [{ ts: 5, dev: "A" }, { ts: 5, dev: "A" }, 0],
  ])("%j vs %j → %i", (a, b, expected) => {
    expect(compareVersion(a, b)).toBe(expected);
  });
});

// ── Plain LWW (every entity except watch_state) ───────────────────────────

describe("mergeRecord — LWW on (ts, dev)", () => {
  const existing = { data: { name: "old" }, ts: 100, dev: "BBB" };

  it.each([
    ["newer ts wins", 101, "AAA", "upsert"],
    ["older ts loses", 99, "ZZZ", "skip"],
    ["equal ts, greater dev wins", 100, "CCC", "upsert"],
    ["equal ts, lesser dev loses", 100, "AAA", "skip"],
    ["exact duplicate is a no-op", 100, "BBB", "skip"],
  ])("%s", (_, ts, dev, action) => {
    const r = mergeRecord(
      rec({ entity: "playlists", id: "pl1", ts, dev, data: { name: "new" } }),
      { row: existing },
      { now: NOW },
    );
    expect(r.action).toBe(action);
    if (action === "upsert") expect(r.row.data.name).toBe("new");
  });

  it("playlist_items.ord is plain LWW (newer reorder wins outright)", () => {
    const r = mergeRecord(
      rec({
        entity: "playlist_items",
        id: "pl1|movie:603",
        ts: 200,
        data: { ord: 1.5 },
      }),
      { row: { data: { ord: 9 }, ts: 100, dev: "BBB" } },
      { now: NOW },
    );
    expect(r).toMatchObject({ action: "upsert", row: { data: { ord: 1.5 } } });
  });
});

// ── Tombstones ────────────────────────────────────────────────────────────

describe("mergeRecord — tombstones", () => {
  const base = { entity: "playlists", id: "pl1" };

  it.each([
    // [label, current, incoming, expected action]
    [
      "stale re-add after delete is suppressed",
      { tombstone: { ts: 200, dev: "A" } },
      { op: "upsert", ts: 150, data: {} },
      "skip",
    ],
    [
      "re-add at the same (ts, dev) as the delete is suppressed",
      { tombstone: { ts: 200, dev: "AAA" } },
      { op: "upsert", ts: 200, data: {} },
      "skip",
    ],
    [
      "re-add strictly after the delete resurrects",
      { tombstone: { ts: 200, dev: "A" } },
      { op: "upsert", ts: 201, data: {} },
      "upsert",
    ],
    [
      "delete newer than the row removes it",
      { row: { data: {}, ts: 100, dev: "A" } },
      { op: "delete", ts: 150 },
      "delete",
    ],
    [
      "delete older than the row keeps the row but records the tombstone",
      { row: { data: {}, ts: 300, dev: "A" } },
      { op: "delete", ts: 150 },
      "tombstone",
    ],
    [
      "delete with no row still writes a tombstone",
      {},
      { op: "delete", ts: 150 },
      "delete",
    ],
    [
      "older delete than the existing tombstone is a no-op",
      { tombstone: { ts: 200, dev: "A" } },
      { op: "delete", ts: 150 },
      "skip",
    ],
  ])("%s", (_, current, incoming, action) => {
    const r = mergeRecord(rec({ ...base, ...incoming }), current, {
      now: NOW,
    });
    expect(r.action).toBe(action);
  });
});

// ── watch_state per-field rules (§16.1.3) ────────────────────────────────

describe("mergeWatchState", () => {
  it.each([
    [
      // A later non-playback write (newer ts, older last_played) must not
      // clobber the position of the session that was actually played last.
      "position follows last_played, not ts",
      ws(2000, "HTPC", { position_s: 2400, last_played: 1900 }),
      ws(3000, "LAPTOP", { position_s: 120, last_played: 1000 }),
      { position_s: 2400, last_played: 1900, completed: 0 },
    ],
    [
      "most recently played position wins when it is also newest",
      ws(1000, "A", { position_s: 2400, last_played: 900 }),
      ws(3000, "B", { position_s: 120, last_played: 2900 }),
      { position_s: 120, last_played: 2900 },
    ],
    [
      "completed on either side → completed, position reset to 0",
      ws(1000, "A", { position_s: 0, completed: 1, last_played: 500 }),
      ws(3000, "B", { position_s: 1800, completed: 0, last_played: 2900 }),
      { position_s: 0, completed: 1, last_played: 2900 },
    ],
    [
      "completed survives an older-but-incomplete row",
      ws(3000, "A", { completed: 1, last_played: 2900 }),
      ws(1000, "B", { position_s: 500, completed: 0, last_played: 900 }),
      { position_s: 0, completed: 1 },
    ],
    [
      "play_count takes the max",
      ws(1000, "A", { play_count: 4, last_played: 900 }),
      ws(3000, "B", { play_count: 2, last_played: 2900 }),
      { play_count: 4 },
    ],
    [
      "equal last_played breaks on the greater position, not on ts",
      ws(1000, "A", { position_s: 900, last_played: 500 }),
      ws(3000, "B", { position_s: 300, last_played: 500 }),
      { position_s: 900 },
    ],
    [
      "progress travels with position (it comes from the same side)",
      ws(3000, "A", { position_s: 100, progress: 5, last_played: 900 }),
      ws(1000, "B", { position_s: 1800, progress: 60, last_played: 950 }),
      { position_s: 1800, progress: 60 },
    ],
    [
      "legacy rows (no position) break last_played ties on progress",
      ws(3000, "A", { position_s: 0, progress: 20, last_played: 500 }),
      ws(1000, "B", { position_s: 0, progress: 70, last_played: 500 }),
      { position_s: 0, progress: 70 },
    ],
    [
      "completion zeroes progress too",
      ws(1000, "A", { progress: 99, completed: 1, last_played: 500 }),
      ws(3000, "B", { progress: 40, position_s: 900, last_played: 900 }),
      { progress: 0, position_s: 0, completed: 1 },
    ],
  ])("%s", (_, a, b, expected) => {
    expect(mergeWatchState(a, b).data).toMatchObject(expected);
    // Commutative: argument order is irrelevant.
    expect(mergeWatchState(b, a)).toEqual(mergeWatchState(a, b));
  });

  // §16.1.3's own headline example: 40 min on the HTPC offline, then 2 min
  // on the laptop. The laptop genuinely played later, so it has the greater
  // last_played too and the rule as written still resumes at 2:00. Pinned
  // here so a rule change is a deliberate decision — OPEN QUESTION, see
  // notes/phase-0.md.
  it("design headline case: as specified, the later 2-minute session wins", () => {
    const htpc = ws(2000, "HTPC", { position_s: 2400, last_played: 1900 });
    const laptop = ws(3000, "LAPTOP", { position_s: 120, last_played: 2950 });
    expect(mergeWatchState(htpc, laptop).data.position_s).toBe(120);
  });

  it("non-merge fields and the version come from the (ts, dev) winner", () => {
    const a = ws(1000, "A", { duration_s: 100, last_played: 999 });
    const b = ws(3000, "B", { duration_s: 200, last_played: 1 });
    const m = mergeWatchState(a, b);
    expect(m).toMatchObject({ ts: 3000, dev: "B", data: { duration_s: 200 } });
  });

  it("is idempotent", () => {
    const a = ws(1000, "A", { position_s: 40, last_played: 10 });
    expect(mergeWatchState(a, a)).toEqual(a);
  });

  it("mergeRecord applies it and skips when nothing would change", () => {
    const row = ws(2000, "HTPC", { position_s: 2400, last_played: 1900 });
    const incoming = ws(1000, "LAPTOP", { position_s: 120, last_played: 1000 });
    const r = mergeRecord(
      rec({
        entity: "watch_state",
        id: "p1|movie:603",
        ts: incoming.ts,
        dev: incoming.dev,
        data: incoming.data,
      }),
      { row },
      { now: NOW },
    );
    expect(r.action).toBe("skip");
  });
});

// ── Validation, versioning, clock skew ───────────────────────────────────

describe("mergeRecord — envelope", () => {
  const ok = { entity: "playlists", id: "pl1", ts: NOW, data: {} };

  it.each([
    ["future format version is skipped, not rejected", { v: 2 }, "skip"],
    [
      "future version with an unrecognised envelope is still skipped",
      { v: 99, op: "merge3", data: undefined },
      "skip",
    ],
    ["bad op", { op: "patch" }, "reject"],
    ["missing id", { id: "" }, "reject"],
    ["non-numeric ts", { ts: "yesterday" }, "reject"],
    ["upsert without data", { data: undefined }, "reject"],
    ["missing dev", { dev: undefined }, "reject"],
    [
      "dated just inside the future tolerance is accepted",
      { ts: NOW + FUTURE_TOLERANCE_MS },
      "upsert",
    ],
    [
      "dated beyond the future tolerance is quarantined",
      { ts: NOW + FUTURE_TOLERANCE_MS + 1 },
      "reject",
    ],
  ])("%s", (_, override, action) => {
    const r = mergeRecord(rec({ ...ok, ...override }), {}, { now: NOW });
    expect(r.action).toBe(action);
  });

  it("rejects non-objects", () => {
    expect(mergeRecord(null, {}, { now: NOW }).action).toBe("reject");
    expect(mergeRecord([1], {}, { now: NOW }).action).toBe("reject");
  });
});

// ── Replay convergence ───────────────────────────────────────────────────

function permutations(arr) {
  if (arr.length <= 1) return [arr];
  return arr.flatMap((x, i) =>
    permutations([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [
      x,
      ...p,
    ]),
  );
}

function replay(records) {
  const s = createMemoryState();
  for (const r of records) s.apply(r, { now: NOW });
  return s;
}

describe("replay converges regardless of order", () => {
  const P = (ts, dev, op, extra = {}) =>
    rec({ entity: "playlists", id: "pl1", ts, dev, op, ...extra });
  const W = (ts, dev, data) =>
    rec({
      entity: "watch_state",
      id: "p1|movie:603",
      ts,
      dev,
      data: ws(ts, dev, data).data,
    });

  it.each([
    [
      "delete / re-add / stale delete / stale upsert",
      [
        P(5, "A", "delete"),
        P(10, "B", "upsert", { data: { name: "x" } }),
        P(3, "C", "delete"),
        P(4, "A", "upsert", { data: { name: "stale" } }),
      ],
    ],
    [
      "watch_state across three devices with ties",
      [
        W(1000, "A", { position_s: 40, last_played: 200 }),
        W(5000, "B", { position_s: 2, last_played: 100 }),
        W(3000, "C", { position_s: 10, last_played: 200 }),
        W(4000, "D", { position_s: 70, last_played: 150, play_count: 3 }),
      ],
    ],
    [
      "legacy progress-only rows with tied last_played",
      [
        W(1000, "A", { progress: 20, last_played: 500 }),
        W(2000, "B", { progress: 70, last_played: 500 }),
        W(3000, "C", { progress: 70, position_s: 10, last_played: 500 }),
      ],
    ],
    [
      "watch_state completion racing a resume",
      [
        W(1000, "A", { position_s: 500, last_played: 900 }),
        W(2000, "B", { completed: 1, last_played: 950 }),
        W(3000, "C", { position_s: 30, last_played: 960 }),
      ],
    ],
  ])("%s", (_, records) => {
    const expected = replay(records).snapshot();
    for (const order of permutations(records)) {
      expect(replay(order).snapshot()).toEqual(expected);
    }
    // Replaying everything twice changes nothing (torn runs repeat).
    expect(replay([...records, ...records]).snapshot()).toEqual(expected);
  });

  it("the delete/re-add case lands where LWW says it should", () => {
    const s = replay([
      P(5, "A", "delete"),
      P(10, "B", "upsert", { data: { name: "x" } }),
      P(3, "C", "delete"),
    ]);
    expect(s.get("playlists", "pl1")).toMatchObject({ ts: 10 });
    expect(s.tombstone("playlists", "pl1")).toMatchObject({ ts: 5 });
  });

  it("future-dated records land in rejects, not in state", () => {
    const s = replay([P(NOW + 25 * H, "A", "upsert", { data: {} })]);
    expect(s.get("playlists", "pl1")).toBeNull();
    expect(s.rejects).toHaveLength(1);
    expect(s.rejects[0].reason).toBe("future-dated");
  });
});
