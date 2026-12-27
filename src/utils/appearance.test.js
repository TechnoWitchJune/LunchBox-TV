import { describe, it, expect } from "vitest";
import {
  normalizeHex,
  accentFromHex,
  resolveAccent,
  colorGrid,
  hslToHex,
  ACCENT_PRESETS,
} from "./appearance";

describe("custom accent", () => {
  it("normalizes hex input", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex(" 3fa9f5 ")).toBe("#3fa9f5");
    expect(normalizeHex("#12345")).toBeNull();
    expect(normalizeHex("red")).toBeNull();
  });
  it("builds hover/dim/glow from one colour", () => {
    const a = accentFromHex("#3fa9f5");
    expect(a.color).toBe("#3fa9f5");
    expect(a.dim).toBe("rgba(63,169,245,0.15)");
    expect(a.color2).not.toBe(a.color);
  });
  it("resolves presets and hex values", () => {
    expect(resolveAccent("blue").color).toBe("#2563eb");
    expect(resolveAccent("#00ff00").color).toBe("#00ff00");
    expect(resolveAccent("nonsense")).toBe(ACCENT_PRESETS[0]);
  });
  it("grid: 5 colour rows + a grey row, 12 hues each, all valid", () => {
    const g = colorGrid();
    expect(g).toHaveLength(6);
    expect(g.every((row) => row.length === 12)).toBe(true);
    expect(g.flat().every((h) => normalizeHex(h) === h)).toBe(true);
    expect(g[5][0]).toBe("#000000");
    expect(g[5][11]).toBe("#ffffff");
    expect(hslToHex(0, 1, 0.5)).toBe("#ff0000");
  });
});
