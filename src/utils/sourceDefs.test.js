import { describe, it, expect } from "vitest";
import * as api from "./api";
import { buildPlayerSources, toPlayerSource } from "./sourceDefs";
import BUILT_IN from "../../sources/sources.json";
import GOLD from "./__fixtures__/sourceUrls.gold.json";

// GOLD was captured from the hand-written PLAYER_SOURCES before they moved
// into sources/sources.json: the data must build exactly the same URLs.
const snapshot = () => {
  const out = {};
  for (const s of api.PLAYER_SOURCES) {
    const id = s.id;
    out[id] = {
      movie: api.getSourceUrl(id, "movie", "603", null, null),
      movieColorLang: api.getSourceUrl(
        id,
        "movie",
        "603",
        null,
        null,
        { startAt: 30, x: null },
        "#e50914",
        "en",
      ),
      tv: api.getSourceUrl(id, "tv", "1399", 2, 5),
      tvIds: api.getSourceUrl(id, "tv", "1399", 2, 5, {}, "e50914", "de", {
        seasonId: 3624,
        episodeId: 63071,
      }),
      anime: api.getAnimeSourceUrl(id, "154587", 3, "dub", { a: 1 }),
      flags: {
        cleanUa: api.sourceUsesCleanUa(id),
        idType: api.sourceIdType(id),
        movieOnly: api.sourceIsMovieOnly(id),
        prog: api.sourceSupportsProgress(id),
        frames: api.sourceProgressViaFrames(id),
        skip: api.sourceSkipsResetGuard(id),
        async: api.sourceIsAsync(id),
        anime: api.sourceSupportsAnime(id),
        animeCap: api.sourceIsAnimeCapable(id),
        label: s.label,
        tag: s.tag,
        note: s.note,
      },
    };
  }
  out.__intercept = [...api.NEEDS_INTERCEPT];
  out.__next = api.PLAYER_SOURCES.map((s) => api.getNextNonAsyncSource(s.id));
  out.__unknown = api.getSourceUrl("nope", "movie", "1");
  return out;
};

describe("source definitions", () => {
  it("the built-in bundle builds the same URLs and flags as before", () => {
    expect(snapshot()).toEqual(GOLD);
  });

  it("TV_SOURCES leaves out movie-only sources", () => {
    expect(api.TV_SOURCES.map((s) => s.id)).toEqual(
      api.PLAYER_SOURCES.filter((s) => !api.sourceIsMovieOnly(s.id)).map(
        (s) => s.id,
      ),
    );
  });

  it("a domain change is a data edit", () => {
    const def = structuredClone(
      BUILT_IN.sources.find((s) => s.id === "vidrift"),
    );
    def.base_url = "https://embed.vidrift.example/";
    const s = toPlayerSource(def);
    expect(s.movieUrl(603)).toBe(
      "https://embed.vidrift.example/embed/movie/603",
    );
    expect(s.tvUrl(1, 2, 3)).toBe(
      "https://embed.vidrift.example/embed/tv/1/2/3",
    );
  });

  it("placeholders are URL-encoded", () => {
    const def = structuredClone(BUILT_IN.sources[0]);
    expect(toPlayerSource(def).movieUrl("a/b?c")).toBe(
      "https://vidsrc.to/embed/movie/a%2Fb%3Fc",
    );
  });

  it("applySourceBundle swaps the lists in place", () => {
    const before = api.PLAYER_SOURCES;
    const tv = api.TV_SOURCES;
    const next = structuredClone(BUILT_IN);
    next.sources = next.sources.filter((s) => s.id !== "vidsrc");
    next.sources.find((s) => s.id === "vidfast").base_url =
      "https://vf.example";
    try {
      api.applySourceBundle(next);
      expect(api.PLAYER_SOURCES).toBe(before);
      expect(api.TV_SOURCES).toBe(tv);
      expect(api.PLAYER_SOURCES[0].id).toBe("vidfast");
      expect(api.NEEDS_INTERCEPT).not.toContain("vidsrc");
      expect(api.getSourceUrl("vidfast", "movie", "1")).toMatch(
        /^https:\/\/vf\.example\/movie\/1\?/,
      );
    } finally {
      api.applySourceBundle(BUILT_IN);
    }
    expect(snapshot()).toEqual(GOLD);
  });

  it("an empty bundle is ignored", () => {
    api.applySourceBundle({ sources: [] });
    expect(api.PLAYER_SOURCES.length).toBe(BUILT_IN.sources.length);
    expect(buildPlayerSources(null)).toEqual([]);
  });
});
