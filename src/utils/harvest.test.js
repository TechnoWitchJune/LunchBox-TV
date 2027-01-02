import { describe, it, expect } from "vitest";
import {
  harvestOrder,
  recordAttempt,
  acceptStream,
  isCandidateUrl,
  wrongTitle,
} from "./harvest";

describe("harvestOrder", () => {
  const base = ["a", "b", "c", "d"];
  it("keeps the base order with no history", () => {
    expect(harvestOrder(base)).toEqual(base);
  });
  it("puts sources that give streams first", () => {
    const stats = { c: { ok: 5, fail: 0 }, a: { ok: 0, fail: 4 } };
    expect(harvestOrder(base, stats)).toEqual(["c", "b", "d", "a"]);
  });
  it("faster wins a tie", () => {
    const stats = {
      a: { ok: 3, fail: 0, ms: 20000 },
      b: { ok: 3, fail: 0, ms: 8000 },
    };
    expect(harvestOrder(base, stats).slice(0, 2)).toEqual(["b", "a"]);
  });
  it("the show's remembered best source goes first", () => {
    const stats = { c: { ok: 5, fail: 0 } };
    expect(
      harvestOrder(base, stats, { d: { ok: 1, fail: 0, ms: 9000 } })[0],
    ).toBe("d");
    expect(harvestOrder(base, stats, { zz: { ok: 3, fail: 0 } })[0]).toBe("c");
  });
  it("the show's board beats the overall stats; unseen sources sit in between", () => {
    const stats = { a: { ok: 20, fail: 0, ms: 1000 } };
    const show = {
      a: { ok: 0, fail: 2, ms: null }, // fails for this show
      b: { ok: 2, fail: 0, ms: 5000 },
      d: { ok: 2, fail: 0, ms: 3000 }, // as reliable, faster
    };
    expect(harvestOrder(base, stats, show)).toEqual(["d", "b", "c", "a"]);
  });
});

describe("recordAttempt", () => {
  it("counts and averages", () => {
    let s = recordAttempt({}, "a", true, 10000);
    s = recordAttempt(s, "a", true, 20000);
    s = recordAttempt(s, "a", false);
    expect(s.a).toEqual({ ok: 2, fail: 1, ms: 13000 });
  });
  it("halves old history", () => {
    const s = recordAttempt({ a: { ok: 30, fail: 10, ms: 1 } }, "a", false);
    expect(s.a.ok + s.a.fail).toBeLessThan(25);
  });
});

describe("acceptStream", () => {
  it.each([
    [{ ok: false, why: "HTTP 403" }, 3600, false],
    [{ ok: true, live: true }, 3600, false],
    [{ ok: true, durationS: 30 }, 3600, false],
    [{ ok: true, durationS: 1200 }, 3600, false],
    [{ ok: true, durationS: 3500 }, 3600, true],
    [{ ok: true, durationS: 20000 }, 3600, false],
    [{ ok: true, durationS: 1300 }, null, true],
    [{ ok: true, durationS: 400 }, null, false],
    [{ ok: true, file: true, bytes: 10 }, 3600, false],
    [{ ok: true, file: true, bytes: null }, 3600, true],
  ])("%j (runtime %s) → %s", (info, runtime, ok) => {
    expect(acceptStream(info, runtime).ok).toBe(ok);
  });
});

it("isCandidateUrl skips local servers", () => {
  expect(isCandidateUrl("https://cdn.x/a.m3u8")).toBe(true);
  expect(isCandidateUrl("http://127.0.0.1:5000/a.m3u8")).toBe(false);
  expect(isCandidateUrl("blob:https://x")).toBe(false);
});

describe("wrongTitle", () => {
  const ep = { type: "tv", tmdbId: 3562, season: 27, episode: 6 };
  it("spots another episode (youshows' default S1E1)", () => {
    expect(
      wrongTitle("https://vidy.st/tv/3562/1/1?color=A855F7&autoplay=true", ep),
    ).toBe("another episode (S1E1)");
    expect(
      wrongTitle("https://x.site/watch/tv/3562?season=1&episode=1", ep),
    ).toBe("another episode (S1E1)");
  });
  it("spots another title (VidSrc's featured Avengers frame beside The Matrix)", () => {
    const movie = { type: "movie", tmdbId: 603 };
    expect(
      wrongTitle(
        "https://player.vidmario.net/embed/movie/1003596?showNextEpisode=true",
        movie,
      ),
    ).toBe("another title (movie 1003596)");
    expect(wrongTitle("https://vidy.st/tv/999/1/1", ep)).toBe(
      "another title (tv 999)",
    );
  });
  it("passes the right title / episode", () => {
    expect(
      wrongTitle(
        "https://player.vidmario.net/embed/movie/603?showNextEpisode=true",
        { type: "movie", tmdbId: 603 },
      ),
    ).toBe(null);
    expect(
      wrongTitle("https://youshows.org/watch/tv/3562?season=27&episode=6", ep),
    ).toBe(null);
    expect(wrongTitle("https://vidy.st/tv/3562/27/6", ep)).toBe(null);
  });
  it("doesn't judge what it can't read", () => {
    expect(wrongTitle("https://api.cdn.net/hls/abc.m3u8", ep)).toBe(null);
    expect(wrongTitle("https://x.site/tv/3562", ep)).toBe(null); // no s/e
    expect(
      wrongTitle("https://aether.st/media/tmdb-tv-3562/10795/254764", ep),
    ).toBe(null);
    expect(
      wrongTitle("https://x.site/movie/tt0133093", {
        type: "movie",
        tmdbId: 603,
      }),
    ).toBe(null);
    expect(wrongTitle(null, ep)).toBe(null);
    expect(wrongTitle("https://vidy.st/tv/3562/1/1", null)).toBe(null);
  });
});
