import { describe, it, expect } from "vitest";
import { pickSpotlight, continueLabel, matchRows } from "./homeRows";

const t = (k, o = {}) => {
  const m = {
    "home.rows.because": `Because you watched ${o.title}`,
    "home.rows.recommended": "Recommended for You",
    "actions.episodeCode": `S${o.s}:E${o.e}`,
    "actions.minutesLeft": `${o.count} min left`,
  };
  return m[k] ?? k;
};

describe("pickSpotlight", () => {
  const ip = { id: 1, media_type: "tv", name: "Show" };
  const rec = { id: 2, media_type: "movie", title: "Rec" };
  const tr = { id: 3, title: "Trend" };
  it("prefers in-progress, then recommendation, then trending", () => {
    expect(
      pickSpotlight({ inProgress: [ip], recommended: [rec], trending: [tr] }),
    ).toEqual({ item: ip, reason: { kind: "continue" } });
    expect(
      pickSpotlight({ recommended: [rec], trending: [tr] }).reason,
    ).toEqual({ kind: "recommended" });
    expect(pickSpotlight({ trending: [tr] })).toEqual({
      item: { media_type: "movie", ...tr },
      reason: { kind: "trending" },
    });
    expect(pickSpotlight({})).toBeNull();
  });
});

it("continue labels", () => {
  expect(
    continueLabel(
      { media_type: "tv", season: 1, episode: 2 },
      { duration_s: 2820, position_s: 1440 },
      t,
    ),
  ).toBe("S1:E2 · 23 min left");
  expect(
    continueLabel(
      { media_type: "movie" },
      { duration_s: 6000, position_s: 600 },
      t,
    ),
  ).toBe("90 min left");
  expect(continueLabel({ media_type: "movie" }, null, t)).toBeNull();
});

describe("matchRows", () => {
  it("finds rows by name and alias", () => {
    expect(matchRows("continue")).toEqual(["continue"]);
    expect(matchRows("trend")).toEqual(["trendingMovies", "trendingTV"]);
    expect(matchRows("saved")).toEqual(["watchLater"]);
    expect(matchRows("best")).toEqual(["topRated"]);
    expect(matchRows("because")).toEqual(["recommended"]);
    expect(matchRows("x")).toEqual([]);
    expect(matchRows("matrix")).toEqual([]);
  });
});
