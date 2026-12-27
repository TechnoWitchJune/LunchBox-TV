import { describe, it, expect } from "vitest";
import { autoScale, resolveScale, clampOverscan } from "./uiScale";

describe("uiScale", () => {
  it("auto sizes for 10 feet: 1080p → 14px body reads ≥ 24px", () => {
    expect(autoScale(1080)).toBe(1.71);
    expect(14 * autoScale(1080)).toBeGreaterThanOrEqual(23.9);
    expect(autoScale(2160)).toBe(2.5); // capped
    expect(autoScale(500)).toBe(1); // never below 100 %
  });
  it("fixed choices and junk", () => {
    expect(resolveScale(1.15, 1080)).toBe(1.15);
    expect(resolveScale("1.5", 1080)).toBe(1.5);
    expect(resolveScale("auto", 720)).toBe(1.14);
    expect(resolveScale(undefined, 1080)).toBe(1.71);
    expect(resolveScale("nope", 1080)).toBe(1.71);
    expect(resolveScale(9, 1080)).toBe(3);
  });
  it("overscan is 0–10 %, default 5", () => {
    expect(clampOverscan(5)).toBe(5);
    expect(clampOverscan(-1)).toBe(0);
    expect(clampOverscan(40)).toBe(10);
    expect(clampOverscan("x")).toBe(0); // the default: fill the window
  });
});
