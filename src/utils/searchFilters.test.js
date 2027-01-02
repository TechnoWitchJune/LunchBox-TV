import { describe, it, expect } from "vitest";
import {
  planSearch,
  genreOptions,
  sortResults,
  effectiveSort,
  activeFilters,
  filterLoaded,
} from "./searchFilters";
import { pushHistory, MAX_HISTORY } from "./searchHistory";
import { matchRows } from "./homeRows";

const NOW = "2026-12-27";
const plan = (state) => planSearch({ filters: {}, ...state }, { now: NOW });
const paths = (p) => p.sources.map((s) => s.paths[0]);
const ACTION = { name: "Action", ids: { movie: 28, tv: 10759 } };
const COMEDY = { name: "Comedy", ids: { movie: 35, tv: 35 } };
const HORROR = { name: "Horror", ids: { movie: 27 } };
const KEANU = { id: 6384, name: "Keanu Reeves" };
const movie = (o) => ({
  media_type: "movie",
  id: 1,
  title: "M",
  genre_ids: [],
  ...o,
});
const show = (o) => ({
  media_type: "tv",
  id: 2,
  name: "S",
  genre_ids: [],
  ...o,
});

describe("planSearch: no filters at all still shows a grid", () => {
  it("All → popular movies and TV", () => {
    const p = plan({ type: "all" });
    expect(p.mode).toBe("discover");
    expect(paths(p)).toEqual([
      "/discover/movie?sort_by=popularity.desc",
      "/discover/tv?sort_by=popularity.desc",
    ]);
  });
  it("one type, sorted on its own (no filter needed)", () => {
    expect(paths(plan({ type: "tv", sort: "newest" }))).toEqual([
      "/discover/tv?sort_by=first_air_date.desc&first_air_date.lte=2026-12-27",
    ]);
    expect(paths(plan({ type: "movie", sort: "rating" }))).toEqual([
      "/discover/movie?sort_by=vote_average.desc&vote_count.gte=200",
    ]);
  });
  it("Anime browses Japanese animation on the server", () => {
    expect(paths(plan({ type: "anime", sort: "title" }))).toEqual([
      "/discover/movie?with_genres=16&with_original_language=ja&sort_by=title.asc&vote_count.gte=50",
      "/discover/tv?with_genres=16&with_original_language=ja&sort_by=name.asc&vote_count.gte=50",
    ]);
  });
  it("people with no query → popular people", () => {
    expect(paths(plan({ type: "person" }))).toEqual(["/person/popular"]);
  });
});

describe("planSearch: filters combine", () => {
  it("genres AND year AND rating AND language, on the server", () => {
    const p = plan({
      type: "all",
      filters: {
        genres: [ACTION, COMEDY],
        year: { from: 2000, to: 2009 },
        rating: 7,
        language: "en",
      },
      sort: "oldest",
    });
    expect(paths(p)).toEqual([
      "/discover/movie?with_genres=28,35&primary_release_date.gte=2000-01-01&primary_release_date.lte=2009-12-31&vote_average.gte=7&vote_count.gte=50&with_original_language=en&sort_by=primary_release_date.asc",
      "/discover/tv?with_genres=35,10759&first_air_date.gte=2000-01-01&first_air_date.lte=2009-12-31&vote_average.gte=7&vote_count.gte=50&with_original_language=en&sort_by=first_air_date.asc",
    ]);
  });
  it("a genre with no TV equivalent drops the TV side", () => {
    expect(
      plan({ type: "all", filters: { genres: [HORROR] } }).sources.map(
        (s) => s.media_type,
      ),
    ).toEqual(["movie"]);
    expect(plan({ type: "tv", filters: { genres: [HORROR] } }).sources).toEqual(
      [],
    );
  });
  it("rating filter + Top rated sort: one vote_count.gte, the strictest", () => {
    expect(
      paths(plan({ type: "movie", filters: { rating: 7 }, sort: "rating" })),
    ).toEqual([
      "/discover/movie?vote_average.gte=7&vote_count.gte=200&sort_by=vote_average.desc",
    ]);
  });
  it("what discover applied isn't re-checked; ours-only filters still are", () => {
    const p = plan({
      type: "movie",
      filters: { year: { from: 1999, to: 1999 }, hideWatched: true },
    });
    // release_date (US) can differ from the primary release date discover used
    expect(
      p.keep(movie({ id: 5, release_date: "2000-02-01" }), {
        watched: new Set(),
      }),
    ).toBe(true);
    expect(p.keep(movie({ id: 5 }), { watched: new Set(["movie_5"]) })).toBe(
      false,
    );
  });
  it("anime + a genre merges into one with_genres", () => {
    expect(
      paths(plan({ type: "anime", filters: { genres: [COMEDY] } }))[1],
    ).toBe(
      "/discover/tv?with_genres=16,35&with_original_language=ja&sort_by=popularity.desc",
    );
  });
});

describe("planSearch: a person combines with everything", () => {
  it("only TV with an actor", () => {
    const p = plan({ type: "tv", filters: { person: KEANU } });
    expect(p.mode).toBe("credits");
    expect(paths(p)).toEqual(["/person/6384/tv_credits"]);
  });
  it("an actor AND a genre (any type), filtered on our side", () => {
    const p = plan({
      type: "all",
      filters: { person: KEANU, genres: [ACTION] },
    });
    expect(paths(p)).toEqual([
      "/person/6384/movie_credits",
      "/person/6384/tv_credits",
    ]);
    expect(p.keep(movie({ genre_ids: [28] }))).toBe(true);
    expect(p.keep(movie({ genre_ids: [18] }))).toBe(false);
    expect(p.keep(show({ genre_ids: [10759] }))).toBe(true);
  });
  it("an actor plus text matches titles", () => {
    const p = plan({
      type: "all",
      query: "matrix",
      filters: { person: KEANU },
    });
    expect(p.mode).toBe("credits");
    expect(p.keep(movie({ title: "The Matrix" }))).toBe(true);
    expect(p.keep(movie({ title: "John Wick" }))).toBe(false);
  });
  it("defaults to Popular (no best match without a text search)", () => {
    expect(effectiveSort({ query: "x", filters: { person: KEANU } })).toBe(
      "popular",
    );
  });
});

describe("planSearch: text search", () => {
  it("searches the tab's types; filters apply on our side", () => {
    const p = plan({ type: "all", query: " dune ", filters: { rating: 8 } });
    expect(p.mode).toBe("search");
    expect(paths(p)).toEqual([
      "/search/movie?query=dune",
      "/search/tv?query=dune",
    ]);
    expect(p.keep(movie({ vote_average: 8.4 }))).toBe(true);
    expect(p.keep(movie({ vote_average: 6 }))).toBe(false);
  });
  it("a single year goes to the server too", () => {
    expect(
      paths(
        plan({
          type: "tv",
          query: "x",
          filters: { year: { from: 2008, to: 2008 } },
        }),
      ),
    ).toEqual(["/search/tv?query=x&first_air_date_year=2008"]);
  });
  it("sort doesn't refetch: same sources for any sort", () => {
    expect(plan({ type: "movie", query: "x", sort: "newest" }).key).toBe(
      plan({ type: "movie", query: "x" }).key,
    );
    expect(effectiveSort({ query: "x" })).toBe("relevance");
  });
  it("Anime keeps only anime", () => {
    const p = plan({ type: "anime", query: "x" });
    expect(p.keep(show({ genre_ids: [16], original_language: "ja" }))).toBe(
      true,
    );
    expect(p.keep(show({ genre_ids: [16], original_language: "en" }))).toBe(
      false,
    );
  });
  it("Hide watched uses the library", () => {
    const p = plan({ type: "all", query: "x", filters: { hideWatched: true } });
    const watched = new Set(["movie_1"]);
    expect(p.keep(movie({ id: 1 }), { watched })).toBe(false);
    expect(p.keep(movie({ id: 3 }), { watched })).toBe(true);
  });
});

describe("genreOptions", () => {
  const lists = {
    movie: [
      { id: 28, name: "Action" },
      { id: 35, name: "Comedy" },
      { id: 27, name: "Horror" },
      { id: 16, name: "Animation" },
    ],
    tv: [
      { id: 35, name: "Comedy" },
      { id: 10759, name: "Action & Adventure" },
      { id: 16, name: "Animation" },
    ],
  };
  it("merges by name; aliases fold TV's combined genres in", () => {
    expect(genreOptions("all", lists)).toEqual([
      { name: "Action", ids: { movie: 28, tv: 10759 } },
      { name: "Animation", ids: { movie: 16, tv: 16 } },
      { name: "Comedy", ids: { movie: 35, tv: 35 } },
      { name: "Horror", ids: { movie: 27 } },
    ]);
  });
  it("one type shows its own list; anime leaves out Animation", () => {
    expect(genreOptions("tv", lists).map((g) => g.name)).toEqual([
      "Action & Adventure",
      "Animation",
      "Comedy",
    ]);
    expect(genreOptions("anime", lists).map((g) => g.name)).not.toContain(
      "Animation",
    );
    expect(genreOptions("person", lists)).toEqual([]);
  });
});

describe("sortResults / activeFilters", () => {
  const a = {
    title: "B",
    popularity: 5,
    vote_average: 9,
    vote_count: 3,
    release_date: "2001-01-01",
  };
  const b = {
    name: "A",
    popularity: 9,
    vote_average: 7,
    vote_count: 500,
    first_air_date: "2020-05-01",
  };
  const c = { title: "C", popularity: 1, vote_average: 8, vote_count: 100 };
  const ids = (xs) => xs.map((x) => x.title || x.name);
  it.each([
    ["relevance", ["B", "A", "C"]],
    ["popular", ["A", "B", "C"]],
    ["rating", ["C", "A", "B"]],
    ["newest", ["A", "B", "C"]],
    ["oldest", ["B", "A", "C"]],
    ["title", ["A", "B", "C"]],
  ])("%s", (sort, want) => {
    expect(ids(sortResults([a, b, c], sort))).toEqual(want);
  });
  it("only set filters are active", () => {
    expect(
      activeFilters({
        genres: [],
        rating: 7,
        year: {},
        hideWatched: false,
      }).map(([f]) => f.id),
    ).toEqual(["rating"]);
  });
});

describe("pushHistory", () => {
  it("puts the term first, dedupes, caps", () => {
    expect(pushHistory(["a", "b"], " b ")).toEqual(["b", "a"]);
    expect(pushHistory(["a"], "  ")).toEqual(["a"]);
    const long = Array.from({ length: 20 }, (_, i) => `t${i}`);
    expect(pushHistory(long, "new")).toHaveLength(MAX_HISTORY);
  });
});

describe("matchRows (spec examples)", () => {
  it.each([
    ["continue", ["continue"]],
    ["watch later", ["watchLater"]],
    ["saved", ["watchLater"]],
    ["best", ["topRated"]],
    ["because", ["recommended"]],
  ])("%s", (q, ids) => {
    expect(matchRows(q)).toEqual(ids);
  });
  it("trend finds both trending rows", () => {
    expect(matchRows("trend")).toEqual(["trendingMovies", "trendingTV"]);
  });
});

describe("filterLoaded (a See all page's own list)", () => {
  const list = [
    {
      id: 1,
      media_type: "movie",
      title: "Alpha",
      genre_ids: [28],
      vote_average: 8.1,
      popularity: 5,
      release_date: "2001-05-01",
      original_language: "en",
    },
    {
      id: 2,
      media_type: "tv",
      name: "Bravo",
      genre_ids: [16],
      vote_average: 6.5,
      popularity: 9,
      first_air_date: "2019-01-01",
      original_language: "ja",
      origin_country: ["JP"],
    },
    {
      id: 3,
      media_type: "movie",
      title: "Charlie",
      genre_ids: [35],
      vote_average: 7.2,
      popularity: 1,
      release_date: "2015-03-01",
      original_language: "fr",
    },
  ];
  const ids = (r) => r.map((i) => i.id);

  it("keeps the row's order with nothing set", () => {
    expect(ids(filterLoaded(list))).toEqual([1, 2, 3]);
    expect(ids(filterLoaded(list, { sort: "row" }))).toEqual([1, 2, 3]);
  });

  it("type tabs, text, filters and sorts combine", () => {
    expect(ids(filterLoaded(list, { type: "movie" }))).toEqual([1, 3]);
    expect(ids(filterLoaded(list, { type: "anime" }))).toEqual([2]);
    expect(ids(filterLoaded(list, { query: "ar" }))).toEqual([3]);
    expect(ids(filterLoaded(list, { filters: { rating: 7 } }))).toEqual([1, 3]);
    expect(
      ids(filterLoaded(list, { filters: { year: { from: 2010 } } })),
    ).toEqual([2, 3]);
    expect(ids(filterLoaded(list, { filters: { language: "fr" } }))).toEqual([
      3,
    ]);
    expect(ids(filterLoaded(list, { sort: "popular" }))).toEqual([2, 1, 3]);
    expect(ids(filterLoaded(list, { sort: "newest", type: "movie" }))).toEqual([
      3, 1,
    ]);
    expect(
      ids(filterLoaded(list, { sort: "title", filters: { rating: 7 } })),
    ).toEqual([1, 3]);
  });

  it("hide watched uses what you watched; a person filter is ignored", () => {
    const ctx = { watched: new Set(["movie_1"]) };
    expect(
      ids(filterLoaded(list, { filters: { hideWatched: true } }, ctx)),
    ).toEqual([2, 3]);
    expect(ids(filterLoaded(list, { filters: { person: { id: 9 } } }))).toEqual(
      [1, 2, 3],
    );
  });
});
