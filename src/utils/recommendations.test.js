import { describe, it, expect } from "vitest";
import { recommendationInputs, SEED_WINDOW_MS } from "./recommendations.js";

const NOW = 1_800_000_000_000;
const h = (id, ago, media_type = "movie") => ({
  id,
  media_type,
  watchedAt: NOW - ago,
});

describe("recommendationInputs", () => {
  it("seeds from history and from titles marked watched elsewhere, newest first", () => {
    const { seeds } = recommendationInputs(
      [h(1, 5000), h(2, 1000)],
      [h(3, 500), h(4, 3000, "tv")],
      { now: NOW },
    );
    expect(seeds.map((s) => s.id)).toEqual([3, 2, 4, 1]);
  });

  it("de-duplicates a title that is in both", () => {
    const { seeds } = recommendationInputs([h(1, 100)], [h(1, 50)], {
      now: NOW,
    });
    expect(seeds).toHaveLength(1);
  });

  it("ignores old activity and caps the count", () => {
    const many = Array.from({ length: 8 }, (_, i) => h(i, i * 10));
    const { seeds } = recommendationInputs(many, [h(99, SEED_WINDOW_MS + 1)], {
      now: NOW,
      count: 5,
    });
    expect(seeds.map((s) => s.id)).toEqual([0, 1, 2, 3, 4]);
  });

  it("excludes everything played or watched, however old", () => {
    const { exclude } = recommendationInputs(
      [h(1, 1)],
      [h(2, SEED_WINDOW_MS * 3, "tv")],
      { now: NOW },
    );
    expect([...exclude].sort()).toEqual(["movie_1", "tv_2"]);
  });
});
