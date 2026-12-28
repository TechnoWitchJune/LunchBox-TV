import { describe, it, expect } from "vitest";
import { applyView, TAB_SORTS, LIBRARY_TABS, DEFAULT_TAB } from "./libraryView";

const items = [
  { id: 1, title: "Bravo", media_type: "movie", watchedAt: 10 },
  { id: 2, name: "Alpha", media_type: "tv", watchedAt: 30 },
  { id: 3, title: "Charlie", media_type: "movie", watchedAt: 20 },
];
const ids = (l) => l.map((i) => i.id);

describe("applyView", () => {
  it("every tab has a default sort", () => {
    for (const t of LIBRARY_TABS)
      expect(TAB_SORTS[t].length).toBeGreaterThan(0);
  });
  it("history: recent, oldest, title", () => {
    expect(ids(applyView(items, "history", { sort: "recent" }))).toEqual([
      2, 3, 1,
    ]);
    expect(ids(applyView(items, "history", { sort: "oldest" }))).toEqual([
      1, 3, 2,
    ]);
    expect(ids(applyView(items, "history", { sort: "title" }))).toEqual([
      2, 1, 3,
    ]);
  });
  it("filters by type", () => {
    expect(
      ids(applyView(items, "continue", { sort: "recent", filter: "movie" })),
    ).toEqual([3, 1]);
    expect(ids(applyView(items, "continue", { filter: "tv" }))).toEqual([2]);
  });
  it("Watch Later keeps the order it was given (App sorts it)", () => {
    expect(ids(applyView(items, "watchLater", { sort: "title" }))).toEqual([
      1, 2, 3,
    ]);
  });
  it("downloads use completedAt and mediaType", () => {
    const dl = [
      { id: "a", name: "A", mediaType: "tv", completedAt: 1 },
      { id: "b", name: "B", mediaType: "movie", completedAt: 2 },
    ];
    expect(ids(applyView(dl, "downloaded", { sort: "recent" }))).toEqual([
      "b",
      "a",
    ]);
    expect(ids(applyView(dl, "downloaded", { filter: "tv" }))).toEqual(["a"]);
  });
  it("All (your Library): recently added, A–Z, top rated, newest", () => {
    const lib = [
      {
        id: 1,
        title: "Bravo",
        media_type: "movie",
        added: 5,
        vote_average: 6,
        year: "1999",
      },
      {
        id: 2,
        name: "Alpha",
        media_type: "tv",
        added: 9,
        vote_average: 8,
        year: "2024",
      },
      {
        id: 3,
        title: "Charlie",
        media_type: "movie",
        added: 1,
        vote_average: 7,
        year: "2010",
      },
    ];
    expect(ids(applyView(lib, "all", { sort: "added" }))).toEqual([2, 1, 3]);
    expect(ids(applyView(lib, "all", { sort: "title" }))).toEqual([2, 1, 3]);
    expect(ids(applyView(lib, "all", { sort: "rating" }))).toEqual([2, 3, 1]);
    expect(ids(applyView(lib, "all", { sort: "year" }))).toEqual([2, 3, 1]);
    expect(
      ids(applyView(lib, "all", { sort: "added", filter: "movie" })),
    ).toEqual([1, 3]);
  });
  it("All is the first tab and where Library first opens", () => {
    expect(LIBRARY_TABS.slice(0, 2)).toEqual(["all", "watchLater"]);
    expect(DEFAULT_TAB).toBe("all");
  });
  it("does not mutate its input", () => {
    const copy = [...items];
    applyView(items, "history", { sort: "title" });
    expect(items).toEqual(copy);
  });
});
