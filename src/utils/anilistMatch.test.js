import { describe, it, expect } from "vitest";
import { pickAnilistMatch, buildAnilistSeasons } from "./api";

const m = (id, year, format = "TV", extra = {}) => ({
  id,
  format,
  startDate: { year, month: 1 },
  ...extra,
});

describe("pickAnilistMatch", () => {
  it("picks the entry that started in the TMDB year, not AniList's first hit", () => {
    // Frieren: the search ranks the new season above the series' first entry
    const list = [m(189513, 2026), m(154587, 2023, "TV", { idMal: 52991 })];
    expect(pickAnilistMatch(list, "2023").id).toBe(154587);
  });
  it("prefers the TV series over its ONA shorts the same year", () => {
    // Frieren's real search: Part 2 shorts, the 2023 shorts, then the series
    const list = [
      m(189513, 2025, "ONA"),
      { ...m(170068, 2023, "ONA"), startDate: { year: 2023, month: 10 } },
      { ...m(154587, 2023, "TV"), startDate: { year: 2023, month: 9 } },
      m(182255, 2026, "TV"),
    ];
    expect(pickAnilistMatch(list, "2023-09-29").id).toBe(154587);
  });
  it("a movie prefers the MOVIE entry", () => {
    const list = [m(1, 2016, "TV"), m(2, 2016, "MOVIE")];
    expect(pickAnilistMatch(list, "2016-08-26", "movie").id).toBe(2);
  });
  it("the closest month breaks a tie", () => {
    const list = [
      { ...m(1, 2020), startDate: { year: 2020, month: 1 } },
      { ...m(2, 2020), startDate: { year: 2020, month: 10 } },
    ];
    expect(pickAnilistMatch(list, "2020-10-03").id).toBe(2);
  });
  it("skips specials / music videos of the same year", () => {
    const list = [m(1, 2023, "SPECIAL"), m(2, 2023, "MUSIC"), m(3, 2023)];
    expect(pickAnilistMatch(list, "2023").id).toBe(3);
  });
  it("allows a year either side (late-December / early-January premieres)", () => {
    expect(pickAnilistMatch([m(1, 2019), m(2, 2021)], "2022").id).toBe(2);
  });
  it("no date: the series, not the ONA shorts AniList lists first (Frieren)", () => {
    // AniList's answer for "Frieren: Beyond Journey's End" (2026-12-29).
    const list = [
      { id: 189513, format: "ONA", startDate: { year: 2025, month: 4 } },
      { id: 170068, format: "ONA", startDate: { year: 2023, month: 10 } },
      { id: 154587, format: "TV", startDate: { year: 2023, month: 9 } },
      { id: 182255, format: "TV", startDate: { year: 2026, month: 1 } },
      { id: 206425, format: "ONA", startDate: { year: 2026, month: 1 } },
      { id: 209939, format: "TV", startDate: { year: 2027 } },
    ];
    expect(pickAnilistMatch(list, null).id).toBe(154587);
    expect(pickAnilistMatch(list, "2023-09-29").id).toBe(154587);
    expect(pickAnilistMatch(list, "2023").id).toBe(154587);
    // A movie with no date: the MOVIE entry.
    const movie = [
      { id: 1, format: "ONA", startDate: { year: 2020 } },
      { id: 2, format: "MOVIE", startDate: { year: 2020 } },
    ];
    expect(pickAnilistMatch(movie, null, "movie").id).toBe(2);
  });
  it("falls back to the first match", () => {
    expect(pickAnilistMatch([m(1, 2010), m(2, 2011)], "2023").id).toBe(1);
    expect(pickAnilistMatch([m(1, 2010), m(2, 2011)], null).id).toBe(1);
    expect(pickAnilistMatch([], "2023")).toBeNull();
    expect(pickAnilistMatch(null, "2023")).toBeNull();
  });
});

describe("buildAnilistSeasons", () => {
  it("carries each season's MAL id", () => {
    const s = buildAnilistSeasons({
      ...m(154587, 2023, "TV", { idMal: 52991 }),
      title: { english: "Frieren" },
      relations: {
        edges: [
          {
            relationType: "SEQUEL",
            node: {
              ...m(189513, 2026),
              type: "ANIME",
              idMal: 59978,
              title: {},
            },
          },
        ],
      },
    });
    expect(s.map((x) => [x.seasonNum, x.id, x.idMal])).toEqual([
      [1, 154587, 52991],
      [2, 189513, 59978],
    ]);
  });
});
