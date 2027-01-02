import { describe, it, expect } from "vitest";
import { personCredits, ageFrom } from "./personCredits";

const mv = (id, date, extra = {}) => ({
  id,
  media_type: "movie",
  title: `M${id}`,
  release_date: date,
  ...extra,
});
const tv = (id, date, extra = {}) => ({
  id,
  media_type: "tv",
  name: `T${id}`,
  first_air_date: date,
  ...extra,
});
const keys = (list) => list.map((e) => `${e.item.media_type}_${e.item.id}`);

describe("personCredits", () => {
  it("sorts newest first, undated last", () => {
    const out = personCredits({
      cast: [
        mv(1, "2001-05-01"),
        tv(2, "2019-01-01"),
        mv(3, ""),
        mv(4, "2020-02-02"),
      ],
    });
    expect(keys(out)).toEqual(["movie_4", "tv_2", "movie_1", "movie_3"]);
  });

  it("lists a title once, with each role", () => {
    const out = personCredits({
      cast: [mv(1, "2010-01-01", { character: "Hero" })],
      crew: [
        mv(1, "2010-01-01", { job: "Director" }),
        mv(1, "2010-01-01", { job: "Director" }),
      ],
    });
    expect(out).toHaveLength(1);
    expect(out[0].roles).toEqual(["Hero", "Director"]);
  });

  it("keeps a movie and a show with the same id apart", () => {
    const out = personCredits({
      cast: [mv(7, "2000-01-01"), tv(7, "2001-01-01")],
    });
    expect(keys(out)).toEqual(["tv_7", "movie_7"]);
  });

  it("drops adult titles, talk and news shows, and people", () => {
    const out = personCredits({
      cast: [
        mv(1, "2000-01-01", { adult: true }),
        tv(2, "2000-01-01", { genre_ids: [10767] }),
        tv(3, "2000-01-01", { genre_ids: [10763, 18] }),
        { id: 4, media_type: "person" },
        tv(5, "2000-01-01", { genre_ids: [18] }),
      ],
    });
    expect(keys(out)).toEqual(["tv_5"]);
  });

  it("strips credit-only fields from the item", () => {
    const [e] = personCredits({
      cast: [mv(1, "2000-01-01", { character: "X", credit_id: "c", order: 2 })],
    });
    expect(e.item).not.toHaveProperty("character");
    expect(e.item).not.toHaveProperty("credit_id");
    expect(e.item).not.toHaveProperty("order");
    expect(e.item.title).toBe("M1");
  });

  it("copes with nothing", () => {
    expect(personCredits(null)).toEqual([]);
    expect(personCredits({})).toEqual([]);
  });
});

describe("ageFrom", () => {
  it("counts whole years", () => {
    expect(ageFrom("1970-03-12", "2020-03-11")).toBe(49);
    expect(ageFrom("1970-03-12", "2020-03-12")).toBe(50);
  });
  it("is null without a date", () => {
    expect(ageFrom(null)).toBe(null);
    expect(ageFrom("1970")).toBe(null);
  });
});
