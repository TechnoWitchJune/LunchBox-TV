import { describe, it, expect } from "vitest";
import { titleActions, trailerKeyOf, isSeriesWatched } from "./titleActions.js";

const row = (key, f = {}) => {
  const [type, id, se] = key.split(":");
  const m = se && /s(\d+)e(\d+)/.exec(se);
  return {
    [key]: {
      media_key: key,
      media_type: type,
      tmdb_id: Number(id),
      season: m ? Number(m[1]) : null,
      episode: m ? Number(m[2]) : null,
      position_s: 0,
      duration_s: 0,
      progress: 0,
      completed: 0,
      completed_at: 0,
      position_at: 0,
      last_played: 0,
      ...f,
    },
  };
};
const fin = { completed: 1, completed_at: 5, last_played: 5 };
const movie = { id: 1, media_type: "movie", title: "M" };
const show = { id: 7, media_type: "tv", name: "S" };
const ids = (groups) => groups.map((g) => g.map((a) => a.id));
const videos = {
  videos: {
    results: [
      { site: "YouTube", type: "Teaser", key: "tz" },
      { site: "YouTube", type: "Trailer", key: "tr" },
    ],
  },
};

describe("titleActions", () => {
  it("a fresh movie on Home", () => {
    expect(ids(titleActions(movie, { canDownload: true }))).toEqual([
      ["play", "details", "download"],
      ["watchLaterAdd", "libraryAdd", "addToPlaylist"],
      ["markWatched"],
    ]);
  });

  it("in progress: Resume + Start Over; trailer once details load", () => {
    const watch = row("movie:1", { position_s: 60, last_played: 1 });
    const g = titleActions(movie, { watch, details: videos });
    expect(g[0].map((a) => a.id)).toEqual([
      "play",
      "startOver",
      "details",
      "trailer",
    ]);
    expect(g[0][0].label).toBe("resume");
  });

  it("surface-only items", () => {
    expect(ids(titleActions(movie, { surface: "continue" }))[2]).toEqual([
      "markWatched",
      "dismissContinue",
    ]);
    expect(ids(titleActions(movie, { surface: "history" }))[2]).toContain(
      "removeHistory",
    );
    expect(ids(titleActions(movie, { surface: "playlist" }))[2]).toContain(
      "removeFromPlaylist",
    );
    const dl = ids(
      titleActions(movie, {
        surface: "downloads",
        downloaded: true,
        canDownload: true,
      }),
    )[0];
    expect(dl).toContain("deleteDownload");
    expect(dl).not.toContain("download");
  });

  it("Watch Later toggles and watched toggles", () => {
    const g = titleActions(movie, {
      saved: { movie_1: {} },
      watch: row("movie:1", fin),
    });
    expect(ids(g)[1][0]).toBe("watchLaterRemove");
    expect(ids(g)[2][0]).toBe("markUnwatched");
  });

  it("Liked toggles", () => {
    expect(ids(titleActions(movie, { liked: true }))[1][1]).toBe(
      "libraryRemove",
    );
    expect(ids(titleActions(movie))[1][1]).toBe("libraryAdd");
  });

  it("unreleased: Notify me in place of Like (§16.3)", () => {
    const ids = (ctx) =>
      titleActions(movie, ctx)
        .flat()
        .map((a) => a.id);
    expect(ids({ unreleased: true })).toContain("notifyAdd");
    expect(ids({ unreleased: true })).not.toContain("libraryAdd");
    expect(ids({ unreleased: true, notify: true })).toContain("notifyRemove");
    expect(ids({})).toContain("libraryAdd");
    expect(ids({})).not.toContain("notifyAdd");
  });

  it("restricted / unreleased disable Play with a reason", () => {
    const r = titleActions(movie, { restricted: true, canDownload: true });
    expect(r[0][0]).toMatchObject({ disabled: true, reason: "restricted" });
    expect(ids(r)[0]).not.toContain("download");
    const u = titleActions(movie, { unreleased: true });
    expect(u[0][0].reason).toBe("unreleased");
    expect(u[2][0]).toMatchObject({ id: "markWatched", disabled: true });
  });

  it("series: Resume from the latest episode", () => {
    const watch = row("tv:7:s1e2", { position_s: 30, last_played: 2 });
    expect(titleActions(show, { watch })[0][0].label).toBe("resume");
  });
});

describe("isSeriesWatched", () => {
  const details = {
    seasons: [{ season_number: 1, episode_count: 2 }],
    last_episode_to_air: { season_number: 1, episode_number: 2 },
  };
  it("needs every aired episode with details", () => {
    const one = row("tv:7:s1e1", fin);
    expect(isSeriesWatched(one, 7, details)).toBe(false);
    const both = { ...one, ...row("tv:7:s1e2", fin) };
    expect(isSeriesWatched(both, 7, details)).toBe(true);
  });
  it("never started → not watched", () => {
    expect(isSeriesWatched({}, 7, null)).toBe(false);
  });
});

describe("trailerKeyOf", () => {
  it("prefers a trailer over a teaser", () => {
    expect(trailerKeyOf(videos)).toBe("tr");
    expect(trailerKeyOf(null)).toBe(null);
  });
});
