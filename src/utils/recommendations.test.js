import { describe, it, expect } from "vitest";
import {
  recommendationInputs,
  tasteWeight,
  HALF_LIFE_MS,
} from "./recommendations.js";
import { weightedMerge } from "./pagedFeed.js";

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const movieRow = (
  id,
  { ago = DAY, done = true, progress = 0, ...rest } = {},
) => ({
  media_key: `movie:${id}`,
  tmdb_id: id,
  media_type: "movie",
  completed: done ? 1 : 0,
  completed_at: done ? NOW - ago : 0,
  progress,
  last_played: NOW - ago,
  in_history: 1,
  play_count: done ? 1 : 0,
  ...rest,
});
const epRow = (id, e, { ago = DAY, done = true } = {}) => ({
  ...movieRow(id, { ago, done }),
  media_key: `tv:${id}:s1e${e}`,
  media_type: "tv",
  season: 1,
  episode: e,
});
const watchOf = (...rows) =>
  Object.fromEntries(rows.map((r) => [r.media_key, r]));

describe("tasteWeight (the one weighting function)", () => {
  it("finished counts more than half-watched; recency halves it", () => {
    const done = tasteWeight([movieRow(1)], { now: NOW });
    const half = tasteWeight([movieRow(1, { done: false, progress: 50 })], {
      now: NOW,
    });
    const old = tasteWeight([movieRow(1, { ago: DAY + HALF_LIFE_MS })], {
      now: NOW,
    });
    expect(done).toBeGreaterThan(half);
    expect(old / done).toBeCloseTo(0.5, 2);
  });
  it("a show counts more the more episodes you've finished", () => {
    const one = tasteWeight([epRow(5, 1)], { now: NOW });
    const ten = tasteWeight(
      Array.from({ length: 10 }, (_, i) => epRow(5, i + 1)),
      { now: NOW },
    );
    expect(ten).toBeGreaterThan(one);
  });
  it("giving up (removed from Continue Watching) counts little", () => {
    const kept = tasteWeight([movieRow(1, { done: false, progress: 40 })], {
      now: NOW,
    });
    const dropped = tasteWeight(
      [movieRow(1, { done: false, progress: 40, dismissed_at: NOW })],
      { now: NOW },
    );
    expect(dropped).toBeLessThan(kept / 2);
  });
  it("ratings override inference; disliked is zero", () => {
    expect(tasteWeight([movieRow(1)], { now: NOW, rating: "disliked" })).toBe(
      0,
    );
    expect(tasteWeight([], { now: NOW, rating: "liked" })).toBe(1.5);
    expect(tasteWeight([], { now: NOW, rating: "neutral" })).toBe(0.3);
  });
  it("rows removed from history and never finished say nothing", () => {
    expect(
      tasteWeight([movieRow(1, { done: false, progress: 30, in_history: 0 })], {
        now: NOW,
      }),
    ).toBe(0);
  });
});

describe("recommendationInputs", () => {
  it("seeds from the whole record, heaviest first, one per title", () => {
    const watch = watchOf(
      movieRow(1, { ago: 200 * DAY }), // old
      movieRow(2, { ago: 2 * DAY }), // recent, finished
      movieRow(3, { ago: DAY, done: false, progress: 20 }), // barely started
      ...Array.from({ length: 12 }, (_, i) =>
        epRow(9, i + 1, { ago: 3 * DAY }),
      ), // binged
    );
    const { seeds } = recommendationInputs(watch, { now: NOW });
    expect(seeds.map((s) => `${s.media_type}_${s.id}`)).toEqual([
      "movie_2",
      "tv_9",
      "movie_3",
      "movie_1",
    ]);
    expect(seeds.every((s) => s.weight > 0)).toBe(true);
  });

  it("caps the count", () => {
    const watch = watchOf(
      ...Array.from({ length: 8 }, (_, i) =>
        movieRow(i + 1, { ago: (i + 1) * DAY }),
      ),
    );
    expect(
      recommendationInputs(watch, { now: NOW, count: 5 }).seeds,
    ).toHaveLength(5);
  });

  it("excludes everything played or watched, however old", () => {
    const { exclude } = recommendationInputs(
      watchOf(movieRow(1), epRow(2, 1, { ago: 900 * DAY })),
      { now: NOW },
    );
    expect([...exclude].sort()).toEqual(["movie_1", "tv_2"]);
  });

  it("disliked titles are never seeds and never suggested", () => {
    const { seeds, exclude } = recommendationInputs(
      watchOf(movieRow(1), movieRow(2)),
      {
        now: NOW,
        ratings: { movie_1: "disliked", movie_7: "disliked" },
      },
    );
    expect(seeds.map((s) => s.id)).toEqual([2]);
    expect(exclude.has("movie_7")).toBe(true);
  });

  it("a liked title never watched here seeds alongside watched ones", () => {
    const { seeds } = recommendationInputs(watchOf(movieRow(1)), {
      now: NOW,
      ratings: { tv_42: "liked" },
    });
    expect(seeds.map((s) => s.id).sort()).toEqual([1, 42]);
  });

  it("nothing watched, but a Library → the Library seeds the row", () => {
    expect(
      recommendationInputs({}, { now: NOW, ratings: { tv_42: "liked" } }).seeds,
    ).toEqual([{ id: 42, media_type: "tv", weight: 1.5 }]);
    expect(recommendationInputs({}, { now: NOW }).seeds).toEqual([]);
  });

  it("the Library drives it: its titles outrank anything watched", () => {
    const binged = movieRow(1, { play_count: 3 }); // rewatched: 1.2
    const { seeds } = recommendationInputs(watchOf(binged), {
      now: NOW,
      ratings: { tv_42: "liked" },
    });
    expect(seeds.map((s) => s.id)).toEqual([42, 1]);
  });

  it("removing a watched title from history drops it at once", () => {
    const w = watchOf(movieRow(1), movieRow(2));
    const before = recommendationInputs(w, { now: NOW }).seeds.map((s) => s.id);
    expect(before.sort()).toEqual([1, 2]);
    const removed = { ...w, "movie:1": { ...w["movie:1"], in_history: 0 } };
    expect(
      recommendationInputs(removed, { now: NOW }).seeds.map((s) => s.id),
    ).toEqual([2]);
    // …and with everything removed there's no row.
    const none = { "movie:2": { ...w["movie:2"], in_history: 0 } };
    expect(recommendationInputs(none, { now: NOW }).seeds).toEqual([]);
  });

  it("marking unwatched (completed 0, progress 0) drops it at once", () => {
    const unwatched = movieRow(1, { done: false, progress: 0, play_count: 1 });
    const r = recommendationInputs(watchOf(unwatched), { now: NOW });
    expect(r.seeds).toEqual([]);
    expect(r.exclude.has("movie_1")).toBe(true); // still in history
  });

  it("a Library title removed from history still seeds (it's in your Library)", () => {
    const gone = movieRow(1, { in_history: 0 });
    expect(
      recommendationInputs(watchOf(gone), {
        now: NOW,
        ratings: { movie_1: "liked" },
      }).seeds.map((s) => s.id),
    ).toEqual([1]);
  });
});

describe("weightedMerge", () => {
  const it_ = (id) => ({ id, media_type: "movie" });
  it("orders by seed weight and boosts titles several seeds suggest", () => {
    const merged = weightedMerge(
      [
        [it_(1), it_(2), it_(3)], // heavy seed
        [it_(4), it_(3)], // light seed, also suggests 3
      ],
      [{ weight: 1 }, { weight: 0.2 }],
    );
    expect(merged.map((m) => m.id)).toEqual([1, 3, 2, 4]);
  });
});
