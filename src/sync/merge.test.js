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

// Versioned watch_state row in the current shape. `pos` is the positions
// map: { dev: { pos, pct, at, b, fin } }.
function wp(ts, dev, { pos = {}, ...data } = {}) {
  const r = ws(ts, dev, data);
  r.data.positions = JSON.stringify(pos);
  return r;
}
const E = (pos, at, b = 0, extra = {}) => ({
  pos,
  pct: 0,
  at,
  b,
  fin: 0,
  ...extra,
});
const FIN = (at, b = 0) => ({ pos: 0, pct: 0, at, b, fin: 1 });
const merged = (...rows) => rows.reduce((m, r) => mergeWatchState(m, r));

describe("mergeWatchState — dismissed_at", () => {
  it("merges as max, whichever record is newer", () => {
    const a = wp(1000, "A", { dismissed_at: 900, last_played: 500 });
    const b = wp(2000, "B", { dismissed_at: 0, last_played: 600 });
    expect(mergeWatchState(a, b).data.dismissed_at).toBe(900);
    expect(mergeWatchState(b, a).data.dismissed_at).toBe(900);
  });
});

describe("mergeWatchState — resume position", () => {
  // §16.1.3's own headline example, which the original rule got wrong.
  it("headline: 40 min offline on the HTPC, then 2 min on a laptop that never saw it → 40:00", () => {
    const htpc = wp(2000, "HTPC", {
      pos: { HTPC: E(2400, 1900) },
      last_played: 1900,
    });
    const laptop = wp(3000, "LAPTOP", {
      pos: { LAPTOP: E(120, 2950) },
      last_played: 2950,
    });
    expect(mergeWatchState(htpc, laptop).data.position_s).toBe(2400);
    expect(mergeWatchState(laptop, htpc)).toEqual(
      mergeWatchState(htpc, laptop),
    );
  });

  it("a deliberate rewind on a device that HAD seen the 40 minutes wins", () => {
    const htpc = wp(2000, "HTPC", { pos: { HTPC: E(2400, 1900) } });
    // The laptop synced the HTPC's entry (b = 1900), then went back to 2:00.
    const laptop = wp(3000, "LAPTOP", {
      pos: { HTPC: E(2400, 1900), LAPTOP: E(120, 2950, 1900) },
    });
    const m = mergeWatchState(htpc, laptop).data;
    expect(m.position_s).toBe(120);
    expect(JSON.parse(m.positions)).not.toHaveProperty("HTPC"); // pruned
  });

  it("the same device's own later write always wins (rewinds included)", () => {
    const early = wp(1000, "A", { pos: { A: E(2400, 900) } });
    const later = wp(2000, "A", { pos: { A: E(60, 1900) } });
    expect(mergeWatchState(early, later).data.position_s).toBe(60);
  });

  it("progress travels with its position", () => {
    const a = wp(1000, "A", { pos: { A: { ...E(100, 900), pct: 5 } } });
    const b = wp(3000, "B", { pos: { B: { ...E(1800, 950), pct: 60 } } });
    expect(mergeWatchState(a, b).data).toMatchObject({
      position_s: 1800,
      progress: 60,
      position_at: 950,
    });
  });
});

describe("mergeWatchState — finishing and rewatching", () => {
  it("a finish beats a viewing that didn't know about it", () => {
    const done = wp(1000, "A", {
      completed: 1,
      completed_at: 500,
      pos: { A: FIN(500) },
    });
    const partial = wp(3000, "B", { pos: { B: E(1800, 2900) } });
    expect(mergeWatchState(done, partial).data).toMatchObject({
      completed: 1,
      position_s: 0,
      progress: 0,
    });
  });

  it("a rewatch started after the finish resumes — and the title stays watched", () => {
    const done = wp(1000, "A", {
      completed: 1,
      completed_at: 500,
      play_count: 1,
      pos: { A: FIN(500) },
    });
    const rewatch = wp(3000, "B", {
      completed: 1,
      completed_at: 500,
      play_count: 1,
      pos: { A: FIN(500), B: E(900, 2900, 500) },
    });
    const m = mergeWatchState(done, rewatch).data;
    expect(m).toMatchObject({
      completed: 1,
      position_s: 900,
      position_at: 2900,
    });
  });

  it("finishing the rewatch counts another play and resets the position", () => {
    const rewatching = wp(1000, "A", {
      completed: 1,
      completed_at: 500,
      play_count: 1,
      pos: { A: E(900, 2900, 0) },
    });
    const finished = wp(3000, "A", {
      completed: 1,
      completed_at: 3500,
      play_count: 2,
      pos: { A: FIN(3500) },
    });
    expect(mergeWatchState(rewatching, finished).data).toMatchObject({
      play_count: 2,
      position_s: 0,
      completed_at: 3500,
    });
  });

  it("mark unwatched syncs: the newer completed_at wins, even if it clears", () => {
    const watched = wp(3000, "A", { completed: 1, completed_at: 1000 });
    const unmarked = wp(2000, "B", { completed: 0, completed_at: 2000 });
    expect(mergeWatchState(watched, unmarked).data).toMatchObject({
      completed: 0,
      completed_at: 2000,
    });
  });

  it("equal completed_at → completed OR", () => {
    const a = wp(1000, "A", { completed: 1, completed_at: 1000 });
    const b = wp(2000, "B", { completed: 0, completed_at: 1000 });
    expect(mergeWatchState(a, b).data.completed).toBe(1);
  });

  it("play_count and last_played take the max", () => {
    const a = wp(1000, "A", { play_count: 4, last_played: 900 });
    const b = wp(3000, "B", { play_count: 2, last_played: 2900 });
    expect(mergeWatchState(a, b).data).toMatchObject({
      play_count: 4,
      last_played: 2900,
    });
  });
});

describe("mergeWatchState — rows from before per-device positions", () => {
  it("a legacy row becomes one entry for the device that wrote it", () => {
    const old = ws(1000, "HTPC", { position_s: 2400, last_played: 900 });
    const m = mergeWatchState(old, old).data;
    expect(JSON.parse(m.positions)).toEqual({
      HTPC: { pos: 2400, pct: 0, at: 900, b: 0, fin: 0 },
    });
    expect(m.position_s).toBe(2400);
  });

  it("a legacy completed row is a finish, stale progress and all", () => {
    const old = ws(1000, "A", { progress: 99, completed: 1, last_played: 500 });
    const partial = wp(3000, "B", { pos: { B: { ...E(900, 900), pct: 40 } } });
    expect(mergeWatchState(old, partial).data).toMatchObject({
      completed: 1,
      completed_at: 500,
      position_s: 0,
      progress: 0,
    });
  });
});

describe("mergeWatchState — algebra", () => {
  // The counterexample that rules out a single row-level based_on: C knew A
  // but not B, and B didn't know A. The right answer is B (A is superseded by
  // C; B and C are concurrent and B is further) in every replay order.
  const A = wp(1000, "A", { pos: { A: E(3000, 10) } });
  const B = wp(2000, "B", { pos: { B: E(1800, 20) } });
  const C = wp(3000, "C", { pos: { A: E(3000, 10), C: E(300, 30, 15) } });

  it("three devices converge, in every order, on the right answer", () => {
    const orders = [
      [A, B, C],
      [A, C, B],
      [B, A, C],
      [B, C, A],
      [C, A, B],
      [C, B, A],
    ];
    const results = orders.map((o) => merged(...o).data);
    for (const r of results) expect(r).toEqual(results[0]);
    expect(results[0].position_s).toBe(1800);
  });

  it("is idempotent", () => {
    const m = mergeWatchState(A, C);
    expect(mergeWatchState(m, m)).toEqual(m);
    expect(mergeWatchState(m, A)).toEqual(m);
    expect(mergeWatchState(m, C)).toEqual(m);
  });

  it("non-merge fields and the version come from the (ts, dev) winner", () => {
    const a = ws(1000, "A", { duration_s: 100, last_played: 999 });
    const b = ws(3000, "B", { duration_s: 200, last_played: 1 });
    const m = mergeWatchState(a, b);
    expect(m).toMatchObject({ ts: 3000, dev: "B", data: { duration_s: 200 } });
  });

  it("mergeRecord applies it and skips when nothing would change", () => {
    const row = mergeWatchState(A, C);
    const r = mergeRecord(
      rec({
        entity: "watch_state",
        id: "p1|movie:603",
        ts: A.ts,
        dev: A.dev,
        data: A.data,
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
