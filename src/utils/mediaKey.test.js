import { describe, it, expect } from "vitest";
import {
  parseLegacyKey,
  parseMediaKey,
  legacyToMediaKey,
  mediaToLegacyKey,
  showKeyOf,
} from "./mediaKey.js";

describe("media keys", () => {
  it.each([
    ["movie_603", "movie:603"],
    ["tv_1396", "tv:1396"],
    ["tv_1396_s2e5", "tv:1396:s2e5"],
    ["tv_1396_s0e12", "tv:1396:s0e12"],
  ])("%s ↔ %s", (legacy, media) => {
    expect(legacyToMediaKey(legacy)).toBe(media);
    expect(mediaToLegacyKey(media)).toBe(legacy);
  });

  it("parses episode info as numbers", () => {
    expect(parseLegacyKey("tv_1396_s2e5")).toEqual({
      media_type: "tv",
      tmdb_id: 1396,
      season: 2,
      episode: 5,
      media_key: "tv:1396:s2e5",
      legacy_key: "tv_1396_s2e5",
    });
  });

  it.each([
    "movie_603_s1e1", // movies have no episodes
    "anime_1",
    "tv_abc",
    "tv_1396_s2",
    "",
    "movie:603",
  ])("rejects legacy %j", (k) => {
    expect(parseLegacyKey(k)).toBeNull();
  });

  it.each(["movie_603", "tv:1396:s2", "tv:x", "movie:603:s1e1"])(
    "rejects media key %j",
    (k) => {
      expect(parseMediaKey(k)).toBeNull();
    },
  );

  it("showKeyOf", () => {
    expect(showKeyOf("tv:1396:s1e2")).toBe("tv:1396");
    expect(showKeyOf("movie:603")).toBe("movie:603");
    expect(showKeyOf("bad")).toBeNull();
  });
});
