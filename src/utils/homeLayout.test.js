import { describe, it, expect } from "vitest";
import { mergeNewRows, HOME_ROWS } from "./homeLayout";

describe("mergeNewRows", () => {
  it("slots a new row in after the row it follows by default", () => {
    expect(
      mergeNewRows([
        "topRated",
        "continue",
        "recommended",
        "trendingMovies",
        "trendingTV",
      ]),
    ).toEqual([
      "topRated",
      "continue",
      "newEpisodes",
      "watchLater",
      "recommended",
      "trendingMovies",
      "trendingTV",
    ]);
  });
  it("puts it first when nothing it follows is there", () => {
    expect(mergeNewRows([])).toEqual(HOME_ROWS.map((r) => r.id));
  });
  it("keeps a complete saved order unchanged", () => {
    const all = HOME_ROWS.map((r) => r.id).reverse();
    expect(mergeNewRows(all)).toEqual(all);
  });
});
