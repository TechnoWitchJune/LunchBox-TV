import { describe, it, expect } from "vitest";
import { spatialTarget, inBand } from "./focusEngine";

const R = (left, top, w = 100, h = 100) => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
});
const item = (id, ...a) => ({ id, rect: R(...a) });
const pick = (from, items, dir) => spatialTarget(from, items, dir)?.id ?? null;

describe("spatialTarget", () => {
  it("only considers items ahead in the pressed direction", () => {
    const from = R(200, 0);
    const items = [item("left", 0, 0), item("right", 400, 0)];
    expect(pick(from, items, "right")).toBe("right");
    expect(pick(from, items, "left")).toBe("left");
    expect(pick(from, items, "up")).toBe(null);
  });

  it("prefers an item in our band over a nearer diagonal one", () => {
    const from = R(0, 0);
    // In band but farther, vs. close but off the row.
    const items = [item("band", 400, 10), item("diag", 120, 150)];
    expect(pick(from, items, "right")).toBe("band");
  });

  it("walks a grid straight down a column", () => {
    const grid = [];
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++) grid.push(item(`${r}${c}`, c * 120, r * 120));
    const from = grid.find((g) => g.id === "01").rect;
    const others = grid.filter((g) => g.id !== "01");
    expect(pick(from, others, "down")).toBe("11");
    expect(pick(from, others, "right")).toBe("02");
    expect(pick(from, others, "left")).toBe("00");
  });

  it("from a wide element, picks the one overlapping it, then the closer centre", () => {
    const from = R(0, 0, 600, 40); // e.g. a search box
    const items = [
      item("a", 50, 100),
      item("b", 280, 100),
      item("c", 900, 100),
    ];
    // a and b both overlap the band at the same gap; b is closer to centre.
    expect(pick(from, items, "down")).toBe("b");
  });

  it("measures edge gaps, so a big neighbour isn't penalised for its size", () => {
    const from = R(0, 0, 100, 100);
    const items = [item("big", 110, -200, 400, 500), item("small", 300, 0)];
    expect(pick(from, items, "right")).toBe("big");
  });
});

describe("spatialTarget band preference is bounded", () => {
  it("still takes a near diagonal over something far away in line", () => {
    const from = R(0, 0);
    const items = [item("far", 1500, 0), item("near", 120, 150)];
    expect(pick(from, items, "right")).toBe("near");
  });
});

describe("inBand", () => {
  it("is true only when the rect overlaps our strip across the axis", () => {
    const from = R(200, 300, 100, 100);
    expect(inBand(from, R(0, 0, 50, 1000), "left")).toBe(true); // the rail
    expect(inBand(from, R(900, 0, 50, 40), "right")).toBe(false); // top bar
    expect(inBand(from, R(250, 900), "down")).toBe(true);
  });
});
