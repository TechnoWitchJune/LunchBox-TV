import { describe, it, expect } from "vitest";
import { rankSites, siteUrl, tier5Headings } from "./tier5.js";

const e = (id, heading_id, tier, ord, url, kind = 0) => ({
  id,
  heading_id,
  tier,
  ord,
  url,
  kind,
  name: id,
});

describe("Tier 5 site ranking", () => {
  const by = {
    "video/stream-aggregators": [
      e("plain", "video/stream-aggregators", 0, 1, "https://plain.st/"),
      e("star", "video/stream-aggregators", 2, 5, "https://star.st/"),
      e("index", "video/stream-aggregators", 2, 0, "https://idx.st/", 1),
      e("dupe", "video/stream-aggregators", 1, 2, "https://www.star.st/x"),
    ],
    "video/p-stream-forks": [
      e("fork", "video/p-stream-forks", 1, 0, "https://fork.st/"),
    ],
    "video/anime-streaming": [
      e("anime", "video/anime-streaming", 0, 0, "https://anime.st/"),
    ],
  };
  it("heading first, then FMHY tier; skips index links and repeated hosts", () => {
    expect(rankSites(by).map((x) => x.id)).toEqual(["fork", "star", "plain"]);
  });
  it("anime sites first for anime", () => {
    expect(tier5Headings({ isAnime: true })[0]).toBe("video/anime-streaming");
    expect(rankSites(by, { isAnime: true })[0].id).toBe("anime");
  });
  it("drops sites health says are down", () => {
    expect(
      rankSites(by, { health: { star: "dns_fail" } }).map((x) => x.id),
    ).toEqual(["fork", "dupe", "plain"]);
  });
  it("P-Stream forks open the title; other sites their home page", () => {
    const fork = by["video/p-stream-forks"][0];
    expect(
      siteUrl(fork, {
        type: "tv",
        tmdbId: 98410,
        seasonId: 533085,
        episodeId: 7606746,
      }),
    ).toBe("https://fork.st/media/tmdb-tv-98410/533085/7606746");
    expect(siteUrl(fork, { type: "movie", tmdbId: 603 })).toBe(
      "https://fork.st/media/tmdb-movie-603",
    );
    expect(
      siteUrl(by["video/stream-aggregators"][0], {
        type: "movie",
        tmdbId: 603,
      }),
    ).toBe("https://plain.st/");
  });
});

describe("Tier 5 with health", () => {
  it("slow sites go after the others in their heading", () => {
    const by = {
      "video/stream-aggregators": [
        {
          id: "a",
          heading_id: "video/stream-aggregators",
          tier: 2,
          ord: 0,
          url: "https://a.st/",
          kind: 0,
        },
        {
          id: "b",
          heading_id: "video/stream-aggregators",
          tier: 0,
          ord: 1,
          url: "https://b.st/",
          kind: 0,
        },
      ],
    };
    expect(rankSites(by, { health: { a: "slow" } }).map((x) => x.id)).toEqual([
      "b",
      "a",
    ]);
  });
});
