import { describe, it, expect } from "vitest";
import {
  buildRecipeTargets,
  recipeLabel,
  isRecipeId,
  isNowhere,
  markNowhere,
  NOWHERE_MS,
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
    expect(tv.map((x) => x.id)).toEqual([
      "fmhy:movienerds",
      "fmhy:youshows",
      "fmhy:atlantic",
    ]);
    expect(tv[0].url).toBe(
      "https://movienerds.site/tv/1399?season=2&episode=3",
    );
    expect(tv[1].url).toBe(
      "https://youshows.org/watch/tv/1399?season=2&episode=3",
    );
    expect(tv[2].url).toBe("https://atlantic.st/embed/tv/1399/2/3");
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
  it("is remembered for a few hours, per key", () => {
    const ls = memStore();
    markNowhere("tv:1:s1e1", 1000, ls);
    expect(isNowhere("tv:1:s1e1", 2000, ls)).toBe(true);
    expect(isNowhere("tv:1:s1e2", 2000, ls)).toBe(false);
    expect(isNowhere("tv:1:s1e1", 1000 + NOWHERE_MS, ls)).toBe(false);
  });
  it("drops expired entries when it writes", () => {
    const ls = memStore();
    markNowhere("a", 0, ls);
    markNowhere("b", NOWHERE_MS + 1, ls);
    expect(Object.keys(JSON.parse(ls.getItem("lbxRecipeNowhere")))).toEqual([
      "b",
    ]);
  });
});
