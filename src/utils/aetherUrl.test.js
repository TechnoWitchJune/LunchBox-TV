import { describe, it, expect } from "vitest";
import { getSourceUrl } from "./api.js";

describe("Aether TV URLs", () => {
  it("route by TMDB season and episode ids", () => {
    const url = getSourceUrl("aether", "tv", 98410, 9, 1, {}, null, null, {
      seasonId: 533085,
      episodeId: 7606746,
    });
    expect(url).toBe("https://aether.st/media/tmdb-tv-98410/533085/7606746");
  });

  it("open the show, not S1E1, without ids", () => {
    expect(getSourceUrl("aether", "tv", 98410, 9, 1)).toBe(
      "https://aether.st/media/tmdb-tv-98410",
    );
  });

  it("leave number-routed sources alone", () => {
    expect(
      getSourceUrl("vidfast", "tv", 98410, 9, 1, {}, null, null, {
        seasonId: 1,
        episodeId: 2,
      }),
    ).toContain("/tv/98410/9/1");
  });
});
