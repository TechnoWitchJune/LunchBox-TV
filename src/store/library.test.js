import { describe, it, expect, beforeEach } from "vitest";
import { createLibraryStore, HISTORY_LIMIT } from "./library.js";

function fakeStorage(initial = {}) {
  const data = new Map(
    Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]),
  );
  return {
    get: (k) => (data.has(k) ? JSON.parse(data.get(k)) : null),
    set: (k, v) => data.set(k, JSON.stringify(v)),
    remove: (k) => data.delete(k),
    raw: data,
  };
}

const movie = {
  id: 603,
  title: "The Matrix",
  poster_path: "/m.jpg",
  release_date: "1999-03-31",
  vote_average: 8.2,
};
const show = { id: 1396, name: "Breaking Bad", first_air_date: "2008-01-20" };

describe("library store", () => {
  let storage, store, s;
  beforeEach(() => {
    storage = fakeStorage();
    store = createLibraryStore(storage, () => 1000);
    s = () => store.getState();
  });

  it("hydrates from storage", () => {
    storage = fakeStorage({
      progress: { movie_1: 40 },
      watched: { movie_2: true },
    });
    store = createLibraryStore(storage);
    expect(store.getState().progress).toEqual({ movie_1: 40 });
    expect(store.getState().watched).toEqual({ movie_2: true });
    expect(store.getState().savedOrder).toBeNull();
  });

  it("toggleSave adds then removes, keeping order and persisting both keys", () => {
    expect(s().toggleSave(movie)).toBe("added");
    expect(s().toggleSave(show)).toBe("added");
    expect(s().savedOrder).toEqual(["movie_603", "tv_1396"]);
    expect(s().saved.movie_603).toEqual({
      id: 603,
      title: "The Matrix",
      poster_path: "/m.jpg",
      media_type: "movie",
      vote_average: 8.2,
      year: "1999",
    });
    expect(s().saved.tv_1396.media_type).toBe("tv");
    expect(s().toggleSave(movie)).toBe("removed");
    expect(s().savedOrder).toEqual(["tv_1396"]);
    expect(storage.get("saved")).toEqual(s().saved);
    expect(storage.get("savedOrder")).toEqual(["tv_1396"]);
  });

  it("toggleSave on a legacy library with no order derives order from keys", () => {
    storage = fakeStorage({
      saved: { movie_1: { id: 1 }, movie_2: { id: 2 } },
    });
    store = createLibraryStore(storage);
    store.getState().toggleSave({ id: 3, title: "x" });
    expect(store.getState().savedOrder).toEqual([
      "movie_1",
      "movie_2",
      "movie_3",
    ]);
  });

  it("saveProgress skips no-op writes", () => {
    s().saveProgress("movie_603", 10);
    const before = s().progress;
    storage.raw.clear();
    s().saveProgress("movie_603", 10);
    expect(s().progress).toBe(before);
    expect(storage.raw.size).toBe(0);
  });

  it("saveProgress never loses other keys (the upstream stale-closure bug)", () => {
    s().saveProgress("tv_1_s1e1", 50);
    s().saveProgress("tv_1_s1e2", 20);
    expect(storage.get("progress")).toEqual({ tv_1_s1e1: 50, tv_1_s1e2: 20 });
  });

  it("markWatched / markUnwatched", () => {
    s().markWatched("movie_603");
    expect(storage.get("watched")).toEqual({ movie_603: true });
    s().markUnwatched("movie_603");
    expect(storage.get("watched")).toEqual({});
  });

  describe("history", () => {
    it("dedupes TV per episode and movies per id, newest first", () => {
      s().addHistory({ ...show, season: "1", episode: "1" });
      s().addHistory({ ...show, season: 1, episode: 2 });
      s().addHistory({ ...show, season: 1, episode: 1 });
      s().addHistory(movie);
      s().addHistory(movie);
      const h = s().history.map((e) => [e.id, e.season, e.episode]);
      expect(h).toEqual([
        [603, null, null],
        [1396, 1, 1],
        [1396, 1, 2],
      ]);
      expect(s().history[0].watchedAt).toBe(1000);
    });

    it("caps at HISTORY_LIMIT", () => {
      for (let i = 0; i < HISTORY_LIMIT + 5; i++)
        s().addHistory({ id: i, title: "m" });
      expect(s().history).toHaveLength(HISTORY_LIMIT);
      expect(s().history[0].id).toBe(HISTORY_LIMIT + 4);
    });

    it.each([false, 0])("is a no-op when history is disabled (%s)", (flag) => {
      storage.set("historyEnabled", flag);
      s().addHistory(movie);
      expect(s().history).toEqual([]);
    });

    it("removeHistory removes only the matching episode", () => {
      s().addHistory({ ...show, season: 1, episode: 1 });
      s().addHistory({ ...show, season: 1, episode: 2 });
      s().removeHistory({ id: 1396, media_type: "tv", season: 1, episode: 1 });
      expect(s().history.map((e) => e.episode)).toEqual([2]);
      expect(storage.get("history")).toHaveLength(1);
    });
  });
});
