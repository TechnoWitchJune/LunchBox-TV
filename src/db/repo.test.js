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
  it("keeps a generated picture's seed (trimmed; blank = follow the name)", () => {
    const p = repo.createProfile({ name: "Ana", avatar_seed: "  Ana  " });
    expect(p.avatar_seed).toBe("Ana");
    expect(repo.updateProfile(p.id, { name: "Anabel" }).avatar_seed).toBe(
      "Ana",
    );
    expect(repo.updateProfile(p.id, { avatar_seed: " " }).avatar_seed).toBe(
      null,
    );
    expect(repo.createProfile({ name: "Bo" }).avatar_seed).toBe(null);
  });

  it("stores the generated picture's style (null = default)", () => {
    const p = repo.createProfile({ name: "Ana", avatar_style: "bottts" });
    expect(p.avatar_style).toBe("bottts");
    expect(
      repo.updateProfile(p.id, { avatar_style: "Bad Style!" }).avatar_style,
    ).toBe(null);
  });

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
      expect.objectContaining({
        id: `liked_${p.id}`,
        kind: "liked",
        name: "Liked",
        item_count: 0,
      }),
      // Hidden follow lists (§16.3).
      expect.objectContaining({ id: `follow_${p.id}`, kind: "follow" }),
      expect.objectContaining({ id: `mute_${p.id}`, kind: "mute" }),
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
        "playlists", // liked
        "playlists", // follow
        "playlists", // mute
        "profile_settings",
        "profiles",
        "watch_state",
      ].sort(),
    );
    const tombs = db.prepare("SELECT entity FROM tombstones").all();
    expect(tombs).toHaveLength(9);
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

  it("system lists can't be deleted or renamed; user playlists can", () => {
    expect(() => repo.deletePlaylist(repo.watchlistIdFor(pid))).toThrow();
    expect(() => repo.deletePlaylist(repo.likedIdFor(pid))).toThrow();
    expect(() => repo.renamePlaylist(repo.likedIdFor(pid), "X")).toThrow();
    expect(() => repo.deletePlaylist(repo.followIdFor(pid))).toThrow();
    expect(() => repo.deletePlaylist(repo.muteIdFor(pid))).toThrow();
    repo.addItem(plId, movie(1));
    repo.deletePlaylist(plId);
    expect(repo.listPlaylists(pid).map((p) => p.kind)).toEqual([
      "watchlist",
      "liked",
      "follow",
      "mute",
    ]);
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

describe("watched vs. where you are (rewatching)", () => {
  let me;
  const m = movie(603);
  const w = () => repo.getWatch(me, m.media_key);
  const play = (pct, s, dur = 8160) => {
    clock += 1000;
    return repo.saveProgress(me, m, {
      progress: pct,
      position_s: s,
      duration_s: dur,
    });
  };
  const finish = () => {
    clock += 1000;
    return repo.setCompleted(me, m, true);
  };
  beforeEach(() => {
    me = repo.createProfile({ name: "Me" }).id;
  });

  it("finishing resets the position and counts one play", () => {
    play(50, 4080);
    finish();
    expect(w()).toMatchObject({
      completed: 1,
      play_count: 1,
      position_s: 0,
      progress: 0,
    });
    expect(w().completed_at).toBe(clock);
    // Marking watched again changes nothing.
    const before = w();
    finish();
    expect(w()).toEqual(before);
  });

  it("a rewatch resumes and keeps the title watched; finishing it counts again", () => {
    play(50, 4080);
    finish();
    play(10, 816);
    expect(w()).toMatchObject({
      completed: 1,
      play_count: 1,
      position_s: 816,
      progress: 10,
    });
    expect(w().position_at).toBeGreaterThan(w().completed_at);
    finish();
    expect(w()).toMatchObject({ completed: 1, play_count: 2, position_s: 0 });
  });

  it("credits rolling after the finish aren't a rewatch", () => {
    play(97, 7900);
    finish();
    expect(play(98, 8000)).toMatchObject({ position_s: 0, progress: 0 });
    expect(play(100, 8160)).toMatchObject({ position_s: 0 });
  });

  it("marking watched without playing (seen elsewhere)", () => {
    finish();
    expect(w()).toMatchObject({
      completed: 1,
      play_count: 1,
      in_history: 0,
      position_s: 0,
    });
  });

  it("unmarking keeps the play count and stamps the change", () => {
    finish();
    clock += 1000;
    repo.setCompleted(me, m, false);
    expect(w()).toMatchObject({
      completed: 0,
      play_count: 1,
      completed_at: clock,
    });
    expect(repo.setCompleted(me, m, false)).toEqual(w()); // no-op
  });

  it("setCompletedMany marks a season in one go", () => {
    const eps = [1, 2, 3].map((e) => ep(1396, 1, e));
    repo.setCompletedMany(me, eps, true);
    expect(eps.map((e) => repo.getWatch(me, e.media_key).completed)).toEqual([
      1, 1, 1,
    ]);
    repo.setCompletedMany(me, eps, false);
    expect(eps.map((e) => repo.getWatch(me, e.media_key).completed)).toEqual([
      0, 0, 0,
    ]);
  });

  it("knowledge of another device's position never shrinks (no zombie positions)", () => {
    // The HTPC's 40 minutes arrive; this device then rewinds on purpose.
    const htpc = { pos: 2400, pct: 29, at: clock + 500, b: 0, fin: 0 };
    const rec = (data, ts) => ({
      v: 1,
      op: "upsert",
      entity: "watch_state",
      id: `${me}|${m.media_key}`,
      ts,
      dev: "HTPC",
      seq: 1,
      data,
    });
    const base = {
      profile_id: me,
      ...m,
      season: null,
      episode: null,
      duration_s: 8160,
      completed: 0,
      completed_at: 0,
      last_played: htpc.at,
      play_count: 0,
      in_history: 1,
    };
    repo.applyRecord(
      rec(
        {
          ...base,
          position_s: 2400,
          progress: 29,
          position_at: htpc.at,
          positions: JSON.stringify({ HTPC: htpc }),
        },
        clock + 500,
      ),
      { now: clock + 1000 },
    );
    clock += 1000;
    play(2, 120);
    expect(w().position_s).toBe(120); // deliberate rewind wins
    // Next day, a new session; the stale HTPC record replays again.
    clock += 24 * 60 * 60 * 1000;
    play(3, 200);
    repo.applyRecord(
      rec(
        {
          ...base,
          position_s: 2400,
          progress: 29,
          position_at: htpc.at,
          positions: JSON.stringify({ HTPC: htpc }),
        },
        clock - 1,
      ),
      { now: clock },
    );
    expect(w().position_s).toBe(200);
  });
});

describe("migration 2 (rewatch columns)", () => {
  it("stamps completed rows and drops their stale position", () => {
    const raw = new DatabaseSync(":memory:");
    raw.exec("PRAGMA foreign_keys = ON");
    raw.exec(MIGRATIONS[0]);
    raw.exec("PRAGMA user_version = 1");
    raw.exec(
      `INSERT INTO accounts (id, name, created, updated_at) VALUES ('household','H',1,1)`,
    );
    raw.exec(
      `INSERT INTO profiles (id, account_id, name, created, updated_at) VALUES ('p','household','Me',1,1)`,
    );
    raw.exec(`INSERT INTO watch_state (profile_id, media_key, tmdb_id, media_type, position_s, progress, completed, last_played, play_count, updated_at)
      VALUES ('p','movie:1',1,'movie',8000,99,1,5000,1,5000), ('p','movie:2',2,'movie',600,20,0,6000,0,6000)`);
    migrate(raw);
    const rows = raw
      .prepare("SELECT * FROM watch_state ORDER BY media_key")
      .all();
    expect(rows[0]).toMatchObject({
      completed_at: 5000,
      position_at: 5000,
      position_s: 0,
      progress: 0,
      positions: "{}",
    });
    expect(rows[1]).toMatchObject({
      completed_at: 0,
      position_at: 6000,
      position_s: 600,
      progress: 20,
    });
  });
});

describe("remembered sources (source_cache)", () => {
  it("stores, updates and lists a show's source stats", () => {
    expect(
      repo.saveSourceStats("tv:1", {
        vidking: { ok: 2, fail: 0.5, ms: 4200 },
        vidsrc: { ok: 0, fail: 1, ms: null },
      }),
    ).toBe(2);
    repo.saveSourceStats("tv:1", {
      vidking: { ok: 3, fail: 0.5, ms: 3900, height: 1080 },
    });
    const rows = repo
      .listSourceStats()
      .sort((a, b) => a.source_id.localeCompare(b.source_id));
    expect(rows).toEqual([
      {
        title_key: "tv:1",
        source_id: "vidking",
        ok: 3,
        fail: 0.5,
        ms: 3900,
        height: 1080,
      },
      {
        title_key: "tv:1",
        source_id: "vidsrc",
        ok: 0,
        fail: 1,
        ms: null,
        height: null,
      },
    ]);
    // Synced like the rest: every write is a change record.
    expect(changes.filter((c) => c.entity === "source_cache")).toHaveLength(3);
  });

  it("an unchanged row is not a write", () => {
    repo.saveSourceStats("movie:5", { a: { ok: 1, fail: 0, ms: 100 } });
    const n = changes.length;
    expect(
      repo.saveSourceStats("movie:5", { a: { ok: 1, fail: 0, ms: 100 } }),
    ).toBe(0);
    expect(changes.length).toBe(n);
  });

  it("keeps dubbed anime apart and rejects bad keys", () => {
    repo.saveSourceStats("tv:9|dub", { a: { ok: 1, fail: 0 } });
    expect(repo.saveSourceStats("tv:9:s1e1", { a: { ok: 1 } })).toBe(0);
    expect(repo.saveSourceStats("tv:9", { "bad id!": { ok: 1 } })).toBe(0);
    expect(repo.listSourceStats().map((r) => r.title_key)).toEqual([
      "tv:9|dub",
    ]);
  });

  it("forgets everything with tombstones", () => {
    repo.saveSourceStats("tv:1", { a: { ok: 1 }, b: { fail: 1 } });
    expect(repo.forgetSourceStats()).toBe(2);
    expect(repo.listSourceStats()).toEqual([]);
    expect(
      changes.filter((c) => c.entity === "source_cache" && c.op === "delete"),
    ).toHaveLength(2);
  });

  it("goes through export / import", () => {
    repo.saveSourceStats("tv:1", { a: { ok: 2, fail: 0, ms: 50 } });
    const bundle = repo.exportBundle();
    const db2 = openDatabase(":memory:");
    const repo2 = createRepo(db2, { now: () => clock });
    repo2.importBundle(bundle);
    expect(repo2.listSourceStats()).toEqual([
      {
        title_key: "tv:1",
        source_id: "a",
        ok: 2,
        fail: 0,
        ms: 50,
        height: null,
      },
    ]);
  });
});
