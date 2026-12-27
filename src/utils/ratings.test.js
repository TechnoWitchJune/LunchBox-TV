import { describe, it, expect } from "vitest";
import { ratingKey, ratingsFor } from "./ratings";
import { recommendationInputs } from "./recommendations";

describe("ratings", () => {
  it("keys are series-level", () => {
    expect(ratingKey("tv", 1396)).toBe("tv_1396");
    expect(ratingKey("movie", 603)).toBe("movie_603");
  });

  it("Liked membership is the liked rating and wins over a stored one", () => {
    const liked = [{ media_type: "movie", tmdb_id: 603 }];
    expect(ratingsFor(liked)).toEqual({ movie_603: "liked" });
    expect(
      ratingsFor(liked, { movie_603: "disliked", tv_1: "neutral" }),
    ).toEqual({ movie_603: "liked", tv_1: "neutral" });
  });

  it("a liked title you never watched seeds (next to a watched one), and isn't suggested", () => {
    const watched = {
      "movie:1": {
        media_key: "movie:1",
        tmdb_id: 1,
        media_type: "movie",
        completed: 1,
        in_history: 1,
        last_played: Date.now(),
      },
    };
    const r = recommendationInputs(watched, {
      ratings: ratingsFor([{ media_type: "tv", tmdb_id: 5 }]),
    });
    expect(r.seeds).toContainEqual({ id: 5, media_type: "tv", weight: 1 });
    expect(r.exclude.has("tv_5")).toBe(true);
  });
});
