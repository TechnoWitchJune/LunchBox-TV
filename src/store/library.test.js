import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openDatabase } from "../db/schema.js";
import { createRepo } from "../db/repo.js";
import { createLibraryStore, HISTORY_LIMIT } from "./library.js";
import {
  bindProfileSettings,
  unbindProfileSettings,
  storage,
  STORAGE_KEYS,
} from "../utils/storage.js";

// The store runs against a real repo on an in-memory database, so these tests
// also pin that optimistic renderer state and stored rows agree.

const movie = (id, extra = {}) => ({
  id,
  media_type: "movie",
  title: `Movie ${id}`,
  poster_path: `/m${id}.jpg`,
  release_date: "1999-03-31",
  vote_average: 8,
  ...extra,
});
const show = (id, extra = {}) => ({
  id,
  name: `Show ${id}`,
  first_air_date: "2008-01-20",
  poster_path: `/s${id}.jpg`,
  ...extra,
});

let clock;
let repo;
let store;
let errors;
let pid;

const flush = () => new Promise((r) => setTimeout(r, 0));
const s = () => store.getState();

async function load(profileId) {
  store.getState().hydrate(repo.snapshot(profileId));
}

beforeEach(async () => {
  clock = 1_000_000;
  repo = createRepo(openDatabase(":memory:"), { now: () => clock });
  errors = [];
  store = createLibraryStore(
    { call: (op, ...args) => repo[op](...args) },
    { now: () => clock, onError: (e) => errors.push(e) },
  );
  pid = repo.createProfile({ name: "Me" }).id;
  bindProfileSettings({}, () => {});
  await load(pid);
});

afterEach(() => {
  unbindProfileSettings();
  expect(errors).toEqual([]);
});

/** Reload from the database: what a restart would show. */
async function reloaded() {
  await flush();
  const fresh = createLibraryStore({ call: (op, ...a) => repo[op](...a) });
  fresh.getState().hydrate(repo.snapshot(pid));
  return fresh.getState();
}

describe("watchlist (upstream 'saved')", () => {
  it("toggleSave adds then removes, in order, and persists", async () => {
    expect(s().toggleSave(movie(1))).toBe("added");
    expect(s().toggleSave(show(2))).toBe("added");
    expect(s().savedOrder).toEqual(["movie_1", "tv_2"]);
    expect(s().saved.tv_2).toMatchObject({
      id: 2,
      title: "Show 2",
      media_type: "tv",
      year: "2008",
    });

    const r = await reloaded();
    expect(r.savedOrder).toEqual(["movie_1", "tv_2"]);
    expect(r.saved.movie_1).toMatchObject({
      title: "Movie 1",
      vote_average: 8,
    });

    expect(s().toggleSave(movie(1))).toBe("removed");
    expect(s().savedOrder).toEqual(["tv_2"]);
    expect((await reloaded()).savedOrder).toEqual(["tv_2"]);
  });

  it("reorderSaved persists the new order", async () => {
    for (const id of [1, 2, 3]) s().toggleSave(movie(id));
    await flush();
    s().reorderSaved(["movie_3", "movie_1", "movie_2"]);
    expect(s().savedOrder).toEqual(["movie_3", "movie_1", "movie_2"]);
    expect((await reloaded()).savedOrder).toEqual([
      "movie_3",
      "movie_1",
      "movie_2",
    ]);
  });
});

describe("progress and watched", () => {
  it("saveProgress keeps other keys and persists seconds for resume", async () => {
    s().saveProgress("movie_1", 10);
    s().saveProgress("tv_2_s1e1", 50, { seconds: 1200, duration: 2400 });
    expect(s().progress).toEqual({ movie_1: 10, tv_2_s1e1: 50 });
    const r = await reloaded();
    expect(r.progress).toEqual({ movie_1: 10, tv_2_s1e1: 50 });
    expect(r.resumePositionOf("tv_2_s1e1")).toBe(1200);
  });

  it("saveProgress skips no-op writes", async () => {
    s().saveProgress("movie_1", 10);
    await flush();
    const before = s().progress;
    s().saveProgress("movie_1", 10);
    expect(s().progress).toBe(before);
  });

  it("markWatched / markUnwatched persist", async () => {
    s().markWatched("tv_2_s1e3");
    expect(s().watched).toEqual({ tv_2_s1e3: true });
    expect((await reloaded()).watched).toEqual({ tv_2_s1e3: true });
    s().markUnwatched("tv_2_s1e3");
    expect(s().watched).toEqual({});
    expect((await reloaded()).watched).toEqual({});
  });

  it("no resume position once watched", async () => {
    s().saveProgress("movie_1", 90, { seconds: 5000, duration: 5500 });
    s().markWatched("movie_1");
    await flush();
    expect(s().resumePositionOf("movie_1")).toBe(0);
  });

  it("dismissFromContinue stamps dismissed_at, persists, and undoes", async () => {
    s().saveProgress("movie_1", 40, { seconds: 2000, duration: 5000 });
    await flush();
    clock += 1000;
    s().dismissFromContinue(["movie:1", "movie:404"]);
    expect(s().watch["movie:1"].dismissed_at).toBe(clock);
    expect(s().watch["movie:404"]).toBeUndefined();
    expect((await reloaded()).watch["movie:1"].dismissed_at).toBe(clock);
    // progress is untouched
    expect(s().resumePositionOf("movie_1")).toBe(2000);
    s().dismissFromContinue(["movie:1"], true);
    expect(s().watch["movie:1"].dismissed_at).toBe(0);
    expect((await reloaded()).watch["movie:1"].dismissed_at).toBe(0);
  });

  it("ignores unparseable keys", () => {
    s().saveProgress("anime_5", 10);
    s().markWatched("tv_2"); // whole series can't be marked
    expect(s().progress).toEqual({});
    expect(s().watched).toEqual({});
  });
});

describe("history", () => {
  it("dedupes TV per episode and movies per id, newest first", async () => {
    s().addHistory({ ...show(2), media_type: "tv", season: 1, episode: 1 });
    clock += 1000;
    s().addHistory(movie(1));
    clock += 1000;
    s().addHistory({
      ...show(2),
      media_type: "tv",
      season: 1,
      episode: 2,
      episodeName: "Cat's in the Bag",
    });
    clock += 1000;
    s().addHistory(movie(1));

    const view = (h) => h.map((e) => [e.id, e.season, e.episode]);
    expect(view(s().history)).toEqual([
      [1, null, null],
      [2, 1, 2],
      [2, 1, 1],
    ]);
    expect(s().history[1]).toMatchObject({
      title: "Show 2",
      poster_path: "/s2.jpg",
      episodeName: "Cat's in the Bag",
      media_type: "tv",
    });
    expect(view((await reloaded()).history)).toEqual(view(s().history));
  });

  it("caps at HISTORY_LIMIT", async () => {
    for (let i = 0; i < HISTORY_LIMIT + 3; i++) {
      clock += 1;
      s().addHistory(movie(i));
    }
    expect(s().history).toHaveLength(HISTORY_LIMIT);
    expect((await reloaded()).history).toHaveLength(HISTORY_LIMIT);
  });

  it.each([false, 0])(
    "disabled history (%s) still records progress",
    async (flag) => {
      bindProfileSettings({ historyEnabled: flag }, () => {});
      s().addHistory(movie(1));
      s().saveProgress("movie_1", 40);
      expect(s().history).toEqual([]);
      const r = await reloaded();
      expect(r.history).toEqual([]);
      expect(r.progress).toEqual({ movie_1: 40 });
    },
  );

  it("removeHistory removes only the matching episode and keeps progress", async () => {
    s().addHistory({ ...show(2), media_type: "tv", season: 1, episode: 1 });
    s().addHistory({ ...show(2), media_type: "tv", season: 1, episode: 2 });
    s().saveProgress("tv_2_s1e1", 30);
    s().removeHistory({ id: 2, media_type: "tv", season: 1, episode: 1 });
    expect(s().history.map((h) => h.episode)).toEqual([2]);
    const r = await reloaded();
    expect(r.history.map((h) => h.episode)).toEqual([2]);
    expect(r.progress.tv_2_s1e1).toBe(30);
  });

  it("restoreHistory undoes removeHistory", async () => {
    const ep = { ...show(2), media_type: "tv", season: 1, episode: 1 };
    s().addHistory(ep);
    await flush();
    s().removeHistory(ep);
    expect(s().history).toEqual([]);
    s().restoreHistory(ep);
    expect(s().history.map((h) => h.episode)).toEqual([1]);
    expect((await reloaded()).history.map((h) => h.episode)).toEqual([1]);
  });
});

describe("undo a Watch Later removal", () => {
  it("restoreToPlaylist puts it back where it was", async () => {
    for (const id of [1, 2, 3]) s().toggleSave(movie(id));
    await flush();
    const keys = s().playlistKeys();
    expect(keys).toEqual(["movie:1", "movie:2", "movie:3"]);
    s().toggleSave(movie(2));
    await flush();
    await s().restoreToPlaylist(null, movie(2), keys);
    expect(s().savedOrder).toEqual(["movie_1", "movie_2", "movie_3"]);
    expect((await reloaded()).savedOrder).toEqual([
      "movie_1",
      "movie_2",
      "movie_3",
    ]);
  });
});

describe("profiles are independent", () => {
  it("switching profiles swaps all library state", async () => {
    s().toggleSave(movie(1));
    s().addHistory(movie(1));
    s().saveProgress("movie_1", 60);
    await flush();

    const other = repo.createProfile({ name: "Kid", is_kid: true }).id;
    await load(other);
    expect(s()).toMatchObject({
      saved: {},
      savedOrder: [],
      progress: {},
      history: [],
    });

    s().toggleSave(movie(9));
    await flush();
    await load(pid);
    expect(s().savedOrder).toEqual(["movie_1"]);
    expect(s().progress).toEqual({ movie_1: 60 });
  });

  it("a write that resolves after a profile switch doesn't leak into the new profile", async () => {
    s().saveProgress("movie_1", 10); // in flight
    const other = repo.createProfile({ name: "B" }).id;
    await load(other);
    await flush();
    expect(s().progress).toEqual({});
  });
});

describe("playlists", () => {
  it("create, add, reorder, remove, rename, delete — all persisted", async () => {
    const pl = await s().createPlaylist("Friday night");
    s().addToPlaylist(pl.id, movie(1));
    s().addToPlaylist(pl.id, show(2));
    s().addToPlaylist(pl.id, movie(3));
    s().addToPlaylist(pl.id, movie(1)); // duplicate ignored
    await flush();
    const keys = (st) => st.items[pl.id].map((i) => i.media_key);
    expect(keys(s())).toEqual(["movie:1", "tv:2", "movie:3"]);

    s().reorderPlaylist(pl.id, ["movie:3", "movie:1", "tv:2"]);
    expect(keys(s())).toEqual(["movie:3", "movie:1", "tv:2"]);
    await flush();
    expect(keys(await reloaded())).toEqual(["movie:3", "movie:1", "tv:2"]);

    s().removeFromPlaylist(pl.id, "movie:1");
    await s().renamePlaylist(pl.id, "Saturday");
    let r = await reloaded();
    expect(keys(r)).toEqual(["movie:3", "tv:2"]);
    expect(r.playlists.find((p) => p.id === pl.id)).toMatchObject({
      name: "Saturday",
      item_count: 2,
    });
    expect(r.meta["tv:2"]).toMatchObject({ title: "Show 2" });

    await s().deletePlaylist(pl.id);
    r = await reloaded();
    expect(r.playlists.map((p) => p.kind)).toEqual([
      "watchlist",
      "liked",
      "follow",
      "mute",
    ]);
  });

  it("system lists can't be deleted from the store", async () => {
    await s().deletePlaylist(`wl_${pid}`);
    await s().deletePlaylist(`liked_${pid}`);
    await s().deletePlaylist(`follow_${pid}`);
    expect(s().playlists.map((p) => p.kind)).toEqual([
      "watchlist",
      "liked",
      "follow",
      "mute",
    ]);
  });

  it("toggleLike adds to and removes from Liked, persisted", async () => {
    const m = { id: 7, media_type: "movie", title: "Seven" };
    expect(s().isLiked(m)).toBe(false);
    expect(s().toggleLike(m)).toBe("liked");
    expect(s().isLiked(m)).toBe(true);
    await flush();
    let r = await reloaded();
    expect(r.items[`liked_${pid}`].map((i) => i.media_key)).toEqual([
      "movie:7",
    ]);
    expect(s().toggleLike(m)).toBe("unliked");
    await flush();
    r = await reloaded();
    expect(r.items[`liked_${pid}`] || []).toEqual([]);
  });

  it("Notify me and Mute are their own hidden lists, persisted (§16.3)", async () => {
    const m = { id: 9, media_type: "movie", title: "Soon" };
    const tv = { id: 5, media_type: "tv", name: "Show" };
    expect(s().toggleNotify(m)).toBe(true);
    expect(s().isNotify(m)).toBe(true);
    expect(s().isLiked(m)).toBe(false);
    expect(s().toggleMute(tv)).toBe(true);
    expect(s().isMuted(tv)).toBe(true);
    await flush();
    let r = await reloaded();
    expect(r.items[`follow_${pid}`].map((i) => i.media_key)).toEqual([
      "movie:9",
    ]);
    expect(r.items[`mute_${pid}`].map((i) => i.media_key)).toEqual(["tv:5"]);
    expect(s().toggleNotify(m)).toBe(false);
    expect(s().toggleMute(tv)).toBe(false);
    await flush();
    r = await reloaded();
    expect(r.items[`follow_${pid}`] || []).toEqual([]);
    expect(r.items[`mute_${pid}`] || []).toEqual([]);
  });
});

describe("rewatching and marking watched", () => {
  const tick = () => (clock += 1000);

  it("a finished movie starts over; a rewatch resumes and stays watched", async () => {
    s().saveProgress("movie_603", 50, { seconds: 4080, duration: 8160 });
    await flush();
    tick();
    s().markWatched("movie_603");
    await flush();
    expect(s().watched.movie_603).toBe(true);
    expect(s().progress.movie_603).toBe(100); // pages read finished as 100
    expect(s().resumePositionOf("movie_603")).toBe(0);

    tick();
    s().saveProgress("movie_603", 10, { seconds: 816, duration: 8160 });
    await flush();
    expect(s().watched.movie_603).toBe(true);
    expect(s().progress.movie_603).toBe(10);
    expect(s().resumePositionOf("movie_603")).toBe(816);
    expect(repo.getWatch(pid, "movie:603")).toMatchObject({
      completed: 1,
      position_s: 816,
    });
  });

  it("credits after the finish don't become a rewatch (optimistic and stored)", async () => {
    s().markWatched("movie_603");
    await flush();
    tick();
    s().saveProgress("movie_603", 99, { seconds: 8100, duration: 8160 });
    expect(s().progress.movie_603).toBe(100);
    await flush();
    expect(s().resumePositionOf("movie_603")).toBe(0);
  });

  it("marking many episodes (a whole show) is one batch, and feeds recommendations", async () => {
    const keys = [1, 2, 3].map((e) => `tv_1396_s1e${e}`);
    s().markManyWatched(keys);
    expect(keys.every((k) => s().watched[k])).toBe(true); // optimistic
    await flush();
    expect(
      keys.every(
        (k) => repo.getWatch(pid, `tv:1396:s1e${k.slice(-1)}`).completed,
      ),
    ).toBe(true);
    expect(s().watchedTitles).toEqual([
      expect.objectContaining({ id: 1396, media_type: "tv" }),
    ]);
    s().markManyUnwatched(keys);
    await flush();
    expect(keys.some((k) => s().watched[k])).toBe(false);
    expect(s().watchedTitles).toEqual([]);
  });
});

describe("marking watched adds to history", () => {
  it("a movie marked watched shows in history with its title", async () => {
    clock = 2_000_000;
    s().markWatched("movie_7", movie(7));
    expect(s().history).toMatchObject([
      { id: 7, media_type: "movie", title: "Movie 7", watchedAt: 2_000_000 },
    ]);
    const r = await reloaded();
    expect(r.history.map((h) => h.title)).toEqual(["Movie 7"]);
    expect(r.watched.movie_7).toBe(true);
  });

  it("marking a season adds its episodes, newest marking first", async () => {
    s().markManyWatched(["tv_9_s1e1", "tv_9_s1e2"], {
      ...show(9),
      media_type: "tv",
    });
    expect(
      s()
        .history.map((h) => [h.title, h.episode])
        .sort(),
    ).toEqual([
      ["Show 9", 1],
      ["Show 9", 2],
    ]);
    expect((await reloaded()).history).toHaveLength(2);
  });

  it("an already-watched title missing from history is added", async () => {
    s().addHistory(movie(3));
    s().markWatched("movie_3", movie(3));
    await flush();
    s().removeHistory(movie(3));
    expect(s().history).toEqual([]);
    clock += 1000;
    s().markWatched("movie_3", movie(3));
    expect(s().history.map((h) => h.id)).toEqual([3]);
    expect((await reloaded()).history.map((h) => h.id)).toEqual([3]);
  });

  it("not when watch history is turned off", async () => {
    storage.set(STORAGE_KEYS.HISTORY_ENABLED, 0);
    s().markWatched("movie_8", movie(8));
    expect(s().watched.movie_8).toBe(true);
    expect(s().history).toEqual([]);
    expect((await reloaded()).history).toEqual([]);
    storage.set(STORAGE_KEYS.HISTORY_ENABLED, 1);
  });
});
