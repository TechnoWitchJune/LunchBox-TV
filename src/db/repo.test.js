import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "node:module";
import { openDatabase, migrate, MIGRATIONS } from "./schema.js";
import { createRepo, HISTORY_LIMIT } from "./repo.js";
import { mergeRecord } from "../sync/merge.js";

const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite");

const movie = (id) => ({
  media_key: `movie:${id}`,
  tmdb_id: id,
  media_type: "movie",
});
const ep = (id, s, e) => ({
  media_key: `tv:${id}:s${s}e${e}`,
  tmdb_id: id,
  media_type: "tv",
  season: s,
  episode: e,
});

let clock;
let repo;
let changes;
let db;

beforeEach(() => {
  clock = 1_000_000;
  db = openDatabase(":memory:");
  repo = createRepo(db, { now: () => clock });
  changes = [];
  repo.onChange((c) => changes.push(c));
});

describe("schema", () => {
  it("migrates a fresh database to the latest version", () => {
    expect(db.prepare("PRAGMA user_version").get().user_version).toBe(
      MIGRATIONS.length,
    );
  });

  it("is idempotent", () => {
    expect(() => migrate(db)).not.toThrow();
  });

  it("refuses a database from a newer build", () => {
    const d = new DatabaseSync(":memory:");
    d.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    expect(() => migrate(d)).toThrow(/newer than this build/);
  });

  it("enforces foreign keys", () => {
    expect(() =>
      db
        .prepare(
          "INSERT INTO playlists (id, profile_id, name, created, updated_at) VALUES ('x','nope','n',1,1)",
        )
        .run(),
    ).toThrow();
  });
});

describe("profiles", () => {
  it("creates a profile in the implicit household with a watchlist", () => {
    const p = repo.createProfile({ name: "  Me  " });
    expect(p).toMatchObject({
      name: "Me",
      account_id: "household",
      has_pin: false,
    });
    expect(p.pin_hash).toBeUndefined();
    expect(repo.listPlaylists(p.id)).toEqual([
      expect.objectContaining({
        id: `wl_${p.id}`,
        kind: "watchlist",
        item_count: 0,
      }),
    ]);
  });

  it("rejects empty names", () => {
    expect(() => repo.createProfile({ name: "  " })).toThrow();
  });

  it("never exposes pin_hash", () => {
    const p = repo.createProfile({ name: "Kid", is_kid: true });
    repo.updateProfile(p.id, { pin_hash: "scrypt$..." });
    const listed = repo.listProfiles()[0];
    expect(listed).toMatchObject({ has_pin: true, is_kid: 1 });
    expect(listed.pin_hash).toBeUndefined();
    expect(repo.getPinHash(p.id)).toBe("scrypt$...");
  });

  it("deleting a profile tombstones it and everything it owned", () => {
    const p = repo.createProfile({ name: "Gone" });
    repo.saveProgress(p.id, movie(1), { progress: 50 });
    const pl = repo.createPlaylist(p.id, "Mix");
    repo.addItem(pl.id, movie(1));
    repo.setSetting(p.id, "tmdbLang", "de-DE");
    changes.length = 0;

    repo.deleteProfile(p.id);

    expect(repo.listProfiles()).toEqual([]);
    expect(repo.listWatch(p.id)).toEqual([]);
    const deleted = changes
      .filter((c) => c.op === "delete")
      .map((c) => c.entity);
    expect(deleted.sort()).toEqual(
      [
        "playlist_items",
        "playlists",
        "playlists", // watchlist
        "profile_settings",
        "profiles",
        "watch_state",
      ].sort(),
    );
    const tombs = db.prepare("SELECT entity FROM tombstones").all();
    expect(tombs).toHaveLength(6);
  });
});

describe("independent profiles", () => {
  it("keep separate history, progress and watchlists", () => {
    const a = repo.createProfile({ name: "A" });
    const b = repo.createProfile({ name: "B" });
    repo.recordPlay(a.id, movie(603));
    repo.saveProgress(a.id, movie(603), {
      progress: 40,
      position_s: 2400,
      duration_s: 8160,
    });
    repo.addItem(repo.watchlistIdFor(b.id), movie(27205));

    expect(repo.listHistory(a.id).map((w) => w.media_key)).toEqual([
      "movie:603",
    ]);
    expect(repo.listHistory(b.id)).toEqual([]);
    expect(repo.listItems(repo.watchlistIdFor(a.id))).toEqual([]);
    expect(repo.listItems(repo.watchlistIdFor(b.id))).toHaveLength(1);
  });
});

describe("watch state", () => {
  let pid;
  beforeEach(() => {
    pid = repo.createProfile({ name: "Me" }).id;
    changes.length = 0;
  });

  it("recordPlay adds to history; history can be disabled", () => {
    repo.recordPlay(pid, movie(1));
    repo.recordPlay(pid, movie(2), { history: false });
    expect(repo.listHistory(pid).map((w) => w.media_key)).toEqual(["movie:1"]);
    expect(repo.getWatch(pid, "movie:2")).toMatchObject({ in_history: 0 });
  });

  it("history is newest-first and capped", () => {
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) {
      clock += 1000;
      repo.recordPlay(pid, movie(i));
    }
    const h = repo.listHistory(pid);
    expect(h).toHaveLength(HISTORY_LIMIT);
    expect(h[0].media_key).toBe(`movie:${HISTORY_LIMIT + 4}`);
  });

  it("removing from history keeps progress (upstream behaviour)", () => {
    repo.recordPlay(pid, ep(1396, 1, 2));
    repo.saveProgress(pid, ep(1396, 1, 2), { progress: 30 });
    repo.removeFromHistory(pid, "tv:1396:s1e2");
    expect(repo.listHistory(pid)).toEqual([]);
    expect(repo.getWatch(pid, "tv:1396:s1e2")).toMatchObject({
      progress: 30,
      season: 1,
      episode: 2,
    });
  });

  it.each([
    [
      "seconds known",
      { progress: 25, position_s: 600, duration_s: 2400 },
      { position_s: 600, duration_s: 2400, progress: 25 },
    ],
    [
      "percent only, no duration yet",
      { progress: 25 },
      { position_s: 0, duration_s: null, progress: 25 },
    ],
    ["clamps out-of-range percent", { progress: 140 }, { progress: 100 }],
    ["non-numeric percent → 0", { progress: "x" }, { progress: 0 }],
  ])("saveProgress: %s", (_, input, expected) => {
    repo.saveProgress(pid, movie(1), input);
    expect(repo.getWatch(pid, "movie:1")).toMatchObject(expected);
  });

  it("percent-only save derives position once duration is known", () => {
    repo.saveProgress(pid, movie(1), {
      progress: 10,
      position_s: 240,
      duration_s: 2400,
    });
    repo.saveProgress(pid, movie(1), { progress: 50 }); // manual "50%" button
    expect(repo.getWatch(pid, "movie:1")).toMatchObject({
      progress: 50,
      position_s: 1200,
    });
  });

  it("an unchanged save is not a write (no sync record)", () => {
    repo.saveProgress(pid, movie(1), { progress: 10, position_s: 60 });
    changes.length = 0;
    repo.saveProgress(pid, movie(1), { progress: 10, position_s: 60 });
    expect(changes).toEqual([]);
  });

  it("completion counts plays once per transition", () => {
    repo.setCompleted(pid, movie(1), true);
    repo.setCompleted(pid, movie(1), true);
    repo.setCompleted(pid, movie(1), false);
    repo.setCompleted(pid, movie(1), true);
    expect(repo.getWatch(pid, "movie:1")).toMatchObject({
      completed: 1,
      play_count: 2,
    });
  });
});

describe("playlists", () => {
  let pid;
  let plId;
  beforeEach(() => {
    pid = repo.createProfile({ name: "Me" }).id;
    plId = repo.createPlaylist(pid, "Friday").id;
  });

  const order = () => repo.listItems(plId).map((i) => i.tmdb_id);

  it("adds items in order and ignores duplicates", () => {
    repo.addItem(plId, movie(1));
    repo.addItem(plId, movie(2));
    repo.addItem(plId, movie(1));
    expect(order()).toEqual([1, 2]);
  });

  it("the watchlist can't be deleted; user playlists can", () => {
    expect(() => repo.deletePlaylist(repo.watchlistIdFor(pid))).toThrow();
    repo.addItem(plId, movie(1));
    repo.deletePlaylist(plId);
    expect(repo.listPlaylists(pid).map((p) => p.kind)).toEqual(["watchlist"]);
  });

  it.each([
    ["move last to first", [1, 2, 3, 4, 5], [5, 1, 2, 3, 4], 1],
    ["move first to last", [1, 2, 3, 4, 5], [2, 3, 4, 5, 1], 1],
    ["swap neighbours", [1, 2, 3, 4, 5], [1, 3, 2, 4, 5], 1],
    ["move middle to front", [1, 2, 3, 4, 5], [3, 1, 2, 4, 5], 1],
    ["no-op", [1, 2, 3], [1, 2, 3], 0],
    ["full reverse", [1, 2, 3, 4], [4, 3, 2, 1], 3],
  ])("reorder: %s (%#)", (_, initial, target, expectedWrites) => {
    for (const id of initial) repo.addItem(plId, movie(id));
    changes.length = 0;
    repo.reorderItems(
      plId,
      target.map((id) => `movie:${id}`),
    );
    expect(order()).toEqual(target);
    expect(changes.filter((c) => c.entity === "playlist_items")).toHaveLength(
      expectedWrites,
    );
  });

  it("repeated drags between the same neighbours keep a strict order", () => {
    for (const id of [1, 2, 3]) repo.addItem(plId, movie(id));
    let cur = [1, 2, 3];
    for (let i = 0; i < 40; i++) {
      // Alternate moving the last item to the middle.
      cur = [cur[0], cur[2], cur[1]];
      repo.reorderItems(
        plId,
        cur.map((id) => `movie:${id}`),
      );
      expect(order()).toEqual(cur);
    }
  });
});

describe("change records", () => {
  it("are whole rows that the sync merge accepts", () => {
    const pid = repo.createProfile({ name: "Me" }).id;
    repo.saveProgress(pid, movie(603), {
      progress: 40,
      position_s: 2400,
      duration_s: 8160,
    });
    const rec = changes.at(-1);
    expect(rec).toMatchObject({
      op: "upsert",
      entity: "watch_state",
      id: `${pid}|movie:603`,
    });
    expect(rec.data).toMatchObject({
      profile_id: pid,
      media_key: "movie:603",
      position_s: 2400,
    });
    expect(rec.data.updated_at).toBeUndefined(); // ts carries it

    const envelope = { v: 1, dev: "DEV", seq: 1, ...rec };
    expect(mergeRecord(envelope, {}, { now: clock }).action).toBe("upsert");
  });

  it("timestamps are strictly increasing, even within one millisecond", () => {
    const pid = repo.createProfile({ name: "Me" }).id;
    const pl = repo.createPlaylist(pid, "x");
    repo.addItem(pl.id, movie(1));
    repo.removeItem(pl.id, "movie:1");
    repo.addItem(pl.id, movie(1)); // re-add right after delete
    const ts = changes.map((c) => c.ts);
    expect([...ts].sort((x, y) => x - y)).toEqual(ts);
    expect(new Set(ts).size).toBe(ts.length);
    const tomb = db
      .prepare(
        "SELECT deleted_at FROM tombstones WHERE entity='playlist_items'",
      )
      .get();
    expect(changes.at(-1).ts).toBeGreaterThan(tomb.deleted_at);
  });
});

describe("settings and meta", () => {
  it("round-trips JSON settings per profile", () => {
    const a = repo.createProfile({ name: "A" }).id;
    const b = repo.createProfile({ name: "B" }).id;
    repo.setSetting(a, "searchHistory", ["matrix", "dune"]);
    repo.setSetting(b, "ageLimit", 12);
    expect(repo.getSettings(a)).toEqual({ searchHistory: ["matrix", "dune"] });
    expect(repo.getSettings(b)).toEqual({ ageLimit: 12 });
  });

  it("meta merges partial updates and is scoped to what a profile references", () => {
    const pid = repo.createProfile({ name: "Me" }).id;
    repo.upsertMeta([
      {
        ...movie(603),
        title: "The Matrix",
        poster_path: "/m.jpg",
        year: "1999",
      },
    ]);
    repo.upsertMeta([{ ...movie(603), vote_average: 8.2 }]);
    repo.upsertMeta([{ ...movie(999), title: "Unrelated" }]);
    repo.recordPlay(pid, movie(603));
    const meta = repo.metaForProfile(pid);
    expect(meta).toHaveLength(1);
    expect(meta[0]).toMatchObject({
      title: "The Matrix",
      poster_path: "/m.jpg",
      vote_average: 8.2,
    });
  });

  it("show-level meta is included for episodes in watch state", () => {
    const pid = repo.createProfile({ name: "Me" }).id;
    repo.upsertMeta([
      {
        media_key: "tv:1396",
        tmdb_id: 1396,
        media_type: "tv",
        title: "Breaking Bad",
      },
    ]);
    repo.recordPlay(pid, ep(1396, 1, 1));
    expect(repo.metaForProfile(pid).map((m) => m.media_key)).toEqual([
      "tv:1396",
    ]);
  });

  it("snapshot bundles everything the renderer needs", () => {
    const pid = repo.createProfile({ name: "Me" }).id;
    repo.addItem(repo.watchlistIdFor(pid), movie(603));
    const snap = repo.snapshot(pid);
    expect(snap.profile.name).toBe("Me");
    expect(snap.items[`wl_${pid}`]).toHaveLength(1);
    expect(repo.snapshot("nope")).toBeNull();
  });
});

describe("clearWatchData", () => {
  it("clears one profile's watch state only, with tombstones", () => {
    const a = repo.createProfile({ name: "A" }).id;
    const b = repo.createProfile({ name: "B" }).id;
    repo.recordPlay(a, movie(1));
    repo.saveProgress(a, movie(2), { progress: 30 });
    repo.recordPlay(b, movie(1));
    repo.clearWatchData(a);
    expect(repo.listWatch(a)).toEqual([]);
    expect(repo.listWatch(b)).toHaveLength(1);
    const tombs = db
      .prepare("SELECT entity_id FROM tombstones WHERE entity='watch_state'")
      .all()
      .map((r) => r.entity_id);
    expect(tombs.sort()).toEqual([`${a}|movie:1`, `${a}|movie:2`]);
  });
});
