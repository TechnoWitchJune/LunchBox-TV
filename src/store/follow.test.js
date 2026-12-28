import { describe, it, expect } from "vitest";
import { summarize } from "./follow";

describe("summarize (§16.3)", () => {
  it("cuts a series down to its episodes and next airing", () => {
    const d = {
      name: "Show",
      poster_path: "/p.jpg",
      first_air_date: "2024-01-01",
      next_episode_to_air: {
        season_number: 2,
        episode_number: 4,
        air_date: "2027-01-03",
      },
    };
    const seasons = [
      {
        episodes: [
          {
            season_number: 2,
            episode_number: 3,
            name: "Three",
            air_date: "2026-12-27",
          },
        ],
      },
      null,
    ];
    expect(summarize("tv", d, seasons)).toEqual({
      title: "Show",
      poster_path: "/p.jpg",
      firstAirDate: "2024-01-01",
      episodes: [
        { season: 2, episode: 3, name: "Three", airDate: "2026-12-27" },
      ],
      next: { season: 2, episode: 4, airDate: "2027-01-03" },
    });
  });
  it("cuts a movie down to its release", () => {
    expect(
      summarize("movie", {
        original_title: "Film",
        release_date: "",
        status: "Planned",
      }),
    ).toEqual({
      title: "Film",
      poster_path: null,
      releaseDate: null,
      status: "Planned",
    });
  });
});
