import { describe, it, expect } from "vitest";
import { buildLegacyPayload, hasLegacyData } from "./legacyImport.js";
import { openDatabase } from "../db/schema.js";
import { createRepo } from "../db/repo.js";
import { createLibraryStore } from "./library.js";

// A realistic upstream localStorage dump (values already JSON-parsed).
const UPSTREAM = {
  saved: {
    movie_603: {
      id: 603,
      title: "The Matrix",
      poster_path: "/m.jpg",
      media_type: "movie",
      vote_average: 8.2,
      year: "1999",
    },
    tv_1396: {
      id: 1396,
      title: "Breaking Bad",
      poster_path: "/bb.jpg",
      media_type: "tv",
      vote_average: 8.9,
      year: "2008",
    },
    movie_27205: {
      id: 27205,
      title: "Inception",
      poster_path: "/i.jpg",
      media_type: "movie",
      vote_average: 8.4,
      year: "2010",
    },
  },
  savedOrder: ["tv_1396", "movie_603", "movie_gone"], // stale key; Inception missing from order
  progress: {
    movie_603: 45,
    tv_1396_s1e1: 100,
    tv_1396_s1e2: 12,
    "weird key": 5,
    tv_1396: 3,
  },
  watched: { tv_1396_s1e1: true, movie_27205: true, tv_1396_s1e3: false },
  history: [
    {
      id: 1396,
      title: "Breaking Bad",
      poster_path: "/bb.jpg",
      media_type: "tv",
      watchedAt: 3000,
      season: 1,
      episode: 2,
      episodeName: "Cat's in the Bag...",
    },
    {
      id: 603,
      title: "The Matrix",
      poster_path: "/m.jpg",
      media_type: "movie",
      watchedAt: 2000,
      season: null,
      episode: null,
      episodeName: null,
    },
    {
      id: 1396,
      title: "Breaking Bad",
      poster_path: "/bb.jpg",
      media_type: "tv",
      watchedAt: 1000,
      season: 1,
      episode: 1,
      episodeName: "Pilot",
    },
    { id: 5, title: "Broken", media_type: "tv", watchedAt: 500 }, // no episode → skipped
  ],
  searchHistory: ["matrix", "breaking"],
  tmdbLang: "de-DE",
  accentColor: "#ff0000", // device-scoped: must not move
};

const read = (k) => (k in UPSTREAM ? UPSTREAM[k] : null);

describe("buildLegacyPayload", () => {
  const { payload, skipped } = buildLegacyPayload(read);

  it("reports what it couldn't map", () => {
    expect(skipped.sort()).toEqual(
      [
        "progress:weird key",
        "progress:tv_1396",
        "history:tv_5_sundefinedeundefined",
      ].sort(),
    );
  });

  it("keeps watchlist order, appends unordered items, drops stale keys", () => {
    expect(payload.watchlist.map((w) => w.media_key)).toEqual([
      "tv:1396",
      "movie:603",
      "movie:27205",
    ]);
  });

  it("merges progress, watched and history per media_key", () => {
    const byKey = Object.fromEntries(
      payload.watch.map((w) => [w.media_key, w]),
    );
    expect(byKey["tv:1396:s1e1"]).toMatchObject({
      progress: 100,
      completed: true,
      in_history: true,
      last_played: 1000,
      season: 1,
      episode: 1,
    });
    expect(byKey["tv:1396:s1e2"]).toMatchObject({
      progress: 12,
      completed: false,
      in_history: true,
      last_played: 3000,
    });
    expect(byKey["movie:27205"]).toMatchObject({
      completed: true,
      in_history: false,
      progress: 0,
    });
    expect(byKey["tv:1396:s1e3"]).toBeUndefined(); // watched:false is not a row
  });

  it("moves only profile-scoped settings", () => {
    expect(payload.settings).toEqual({
      searchHistory: ["matrix", "breaking"],
      tmdbLang: "de-DE",
    });
  });

  it("collects show and episode display metadata", () => {
    const meta = Object.fromEntries(payload.meta.map((m) => [m.media_key, m]));
    expect(meta["tv:1396"]).toMatchObject({
      title: "Breaking Bad",
      poster_path: "/bb.jpg",
      year: "2008",
    });
    expect(meta["tv:1396:s1e2"]).toMatchObject({
      episode_name: "Cat's in the Bag...",
    });
  });

  it("hasLegacyData", () => {
    expect(hasLegacyData(read)).toBe(true);
    expect(hasLegacyData(() => null)).toBe(false);
  });
});

describe("end to end: upstream data → library.db → pages' view", () => {
  it("round-trips into the same shapes the pages consumed upstream", () => {
    const repo = createRepo(openDatabase(":memory:"));
    const profile = repo.importLegacy(buildLegacyPayload(read).payload);
    expect(profile.name).toBe("Me");
    expect(repo.importLegacy(buildLegacyPayload(read).payload)).toBeNull(); // once only

    const store = createLibraryStore({ call: (op, ...a) => repo[op](...a) });
    store.getState().hydrate(repo.snapshot(profile.id));
    const st = store.getState();

    expect(st.savedOrder).toEqual(["tv_1396", "movie_603", "movie_27205"]);
    expect(st.saved.movie_603).toEqual(UPSTREAM.saved.movie_603);
    expect(st.progress).toEqual({
      movie_603: 45,
      tv_1396_s1e1: 100,
      tv_1396_s1e2: 12,
      // Marked watched without playing: finished titles read as 100% now.
      movie_27205: 100,
    });
    expect(st.watched).toEqual({ tv_1396_s1e1: true, movie_27205: true });
    expect(st.history).toEqual(UPSTREAM.history.slice(0, 3));
    expect(repo.getSettings(profile.id)).toEqual({
      searchHistory: ["matrix", "breaking"],
      tmdbLang: "de-DE",
    });
  });
});
