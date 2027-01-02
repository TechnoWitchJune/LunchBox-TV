import { describe, it, expect } from "vitest";
import {
  buildRecipeTargets,
  recipeLabel,
  isRecipeId,
  isNowhere,
  markNowhere,
  NOWHERE_MS,
  NOWHERE_FIRST_MS,
} from "./recipeTier";
import { toPlayerSource } from "./sourceDefs";
import bundle from "../../sources/sources.json";

const sites = bundle.recipes.map(toPlayerSource);
const memStore = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
  };
};

describe("recipe targets", () => {
  it("one page per site, keyed fmhy:<site>", () => {
    const tv = buildRecipeTargets(
      { type: "tv", tmdbId: 1399, season: 2, episode: 3 },
      sites,
    );
    expect(tv.map((x) => x.id)).toEqual(["fmhy:movienerds", "fmhy:atlantic"]);
    expect(tv[0].url).toBe(
      "https://movienerds.site/watch/tv/1399?season=2&episode=3",
    );
    expect(tv[1].url).toBe("https://atlantic.st/embed/tv/1399/2/3");
    const movie = buildRecipeTargets({ type: "movie", tmdbId: 603 }, sites);
    expect(movie.map((x) => x.url)).toEqual([
      "https://movienerds.site/movie/603",
      "https://youshows.org/watch/movie/603",
      "https://atlantic.st/embed/movie/603",
    ]);
  });
  it("nothing without an id, or a series without an episode", () => {
    expect(buildRecipeTargets({ type: "movie" }, sites)).toEqual([]);
    expect(buildRecipeTargets({ type: "tv", tmdbId: 1 }, sites)).toEqual([]);
  });
  it("labels", () => {
    expect(isRecipeId("fmhy:atlantic")).toBe(true);
    expect(isRecipeId("vidfast")).toBe(false);
    expect(recipeLabel("fmhy:movienerds", sites)).toBe("MovieNerds");
    expect(recipeLabel("vidfast", sites)).toBe(null);
  });
});

describe("found nowhere", () => {
  it("one miss holds briefly, per key", () => {
    const ls = memStore();
    markNowhere("tv:1:s1e1", 1000, ls);
    expect(isNowhere("tv:1:s1e1", 2000, ls)).toBe(true);
    expect(isNowhere("tv:1:s1e2", 2000, ls)).toBe(false);
    expect(isNowhere("tv:1:s1e1", 1000 + NOWHERE_FIRST_MS, ls)).toBe(false);
  });
  it("a second miss (a later try) holds for hours", () => {
    const ls = memStore();
    markNowhere("k", 0, ls);
    markNowhere("k", NOWHERE_FIRST_MS + 1, ls);
    expect(isNowhere("k", NOWHERE_FIRST_MS * 3, ls)).toBe(true);
    expect(isNowhere("k", NOWHERE_FIRST_MS + 1 + NOWHERE_MS, ls)).toBe(false);
  });
  it("misses a day apart start over", () => {
    const ls = memStore();
    markNowhere("k", 0, ls);
    const day = 24 * 60 * 60 * 1000;
    markNowhere("k", day + 1, ls);
    expect(isNowhere("k", day + 1 + NOWHERE_FIRST_MS + 1, ls)).toBe(false);
  });
  it("reads the old format (a bare time) as two misses", () => {
    const ls = memStore();
    ls.setItem("lbxRecipeNowhere", JSON.stringify({ k: 1000 }));
    expect(isNowhere("k", 1000 + NOWHERE_FIRST_MS * 2, ls)).toBe(true);
  });
  it("drops old entries when it writes", () => {
    const ls = memStore();
    markNowhere("a", 0, ls);
    markNowhere("b", 25 * 60 * 60 * 1000, ls);
    expect(Object.keys(JSON.parse(ls.getItem("lbxRecipeNowhere")))).toEqual([
      "b",
    ]);
  });
});

describe("recipe targets carry the episode", () => {
  it("targets say what they're for (the wrong-title check)", () => {
    const t = buildRecipeTargets(
      { type: "tv", tmdbId: 95396, season: 1, episode: 3 },
      sites,
    );
    expect(t.length).toBeGreaterThan(0);
    for (const x of t)
      expect(x.expect).toEqual({
        type: "tv",
        tmdbId: 95396,
        season: 1,
        episode: 3,
      });
    expect(
      buildRecipeTargets({ type: "movie", tmdbId: 603 }, sites)[0].expect,
    ).toEqual({ type: "movie", tmdbId: 603 });
  });
  it("movienerds episodes use its /watch/ pages (its /tv/ page plays S1E1)", () => {
    const t = buildRecipeTargets(
      { type: "tv", tmdbId: 95396, season: 1, episode: 3 },
      sites,
    );
    expect(t.find((x) => x.id === "fmhy:movienerds").url).toBe(
      "https://movienerds.site/watch/tv/95396?season=1&episode=3",
    );
  });
  it("youshows is movie-only (its pages can't pick an episode)", () => {
    const t = buildRecipeTargets(
      { type: "tv", tmdbId: 95396, season: 1, episode: 3 },
      sites,
    );
    expect(t.find((x) => x.id === "fmhy:youshows")).toBeUndefined();
    expect(
      buildRecipeTargets({ type: "movie", tmdbId: 603 }, sites).some(
        (x) => x.id === "fmhy:youshows",
      ),
    ).toBe(true);
  });
});
