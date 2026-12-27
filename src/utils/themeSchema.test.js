import { describe, expect, it } from "vitest";
import {
  contrast,
  checkContrast,
  parseTheme,
  safeDim,
  backgroundName,
  themeVars,
  DIM_MAX,
} from "./themeSchema";
import { THEME_PRESETS } from "./appearance";

const tokensOf = (vars) =>
  Object.fromEntries(
    Object.entries(vars).map(([k, v]) => [k.replace(/^--/, ""), v]),
  );

describe("contrast", () => {
  it("matches the WCAG reference values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 1);
    expect(contrast("#123456", "#123456")).toBe(1);
  });

  it("every built-in theme has readable body text", () => {
    for (const p of THEME_PRESETS.filter((t) => t.vars)) {
      expect(checkContrast(tokensOf(p.vars)).errors, p.id).toEqual([]);
    }
  });
});

describe("parseTheme", () => {
  it("accepts a valid theme and keeps only known, valid tokens", () => {
    const r = parseTheme(
      JSON.stringify({
        name: "Ocean",
        colors: {
          bg: "#0B1320",
          accent: "#3fa9f5",
          text: "#fff",
          evil: "#000",
          surface: "url(https://x.example/p.png)",
        },
        extra: 1,
      }),
    );
    expect(r.ok).toBe(true);
    expect(r.theme.name).toBe("Ocean");
    expect(r.theme.colors).toEqual({
      bg: "#0b1320",
      accent: "#3fa9f5",
      text: "#ffffff",
    });
    expect(r.warnings.join("\n")).toMatch(/evil/);
    expect(r.warnings.join("\n")).toMatch(/surface/);
    expect(r.warnings.join("\n")).toMatch(/extra/);
  });

  it("refuses broken JSON, non-objects, and unreadable text", () => {
    expect(parseTheme("{nope").ok).toBe(false);
    expect(parseTheme("[1,2]").ok).toBe(false);
    expect(parseTheme('"x"').ok).toBe(false);
    const grey = parseTheme(
      JSON.stringify({ colors: { bg: "#777777", text: "#888888" } }),
    );
    expect(grey.ok).toBe(false);
    expect(grey.errors[0]).toMatch(/Text: text on bg/);
  });

  it("ignores prototype keys", () => {
    const r = parseTheme('{"colors": {"__proto__": {"bg": "#fff"}}}');
    expect(r.ok).toBe(true);
    expect(r.theme.colors).toEqual({});
    expect({}.bg).toBeUndefined();
  });

  it("names the theme after the file when it has no name", () => {
    expect(parseTheme("{}", "my-theme.json").theme.name).toBe("my-theme");
  });

  it("only allows a bare image file name for the background", () => {
    for (const bad of [
      "https://tracker.example/p.png",
      "../secret.png",
      "/etc/x.png",
      "a\\b.png",
      "x.svg",
      ".hidden.png",
    ])
      expect(backgroundName(bad), bad).toBe(null);
    expect(backgroundName("Beach 2.jpg")).toBe("Beach 2.jpg");
    const r = parseTheme(
      JSON.stringify({ background: { image: "file:///etc/passwd" } }),
    );
    expect(r.theme.background).toBe(null);
  });
});

describe("safeDim (the mandatory scrim)", () => {
  it("raises the dim until text reads over a white or black photo", () => {
    const { dim, ok } = safeDim({}, 0.4);
    expect(ok).toBe(true);
    expect(dim).toBeGreaterThan(0.4);
    expect(dim).toBeLessThanOrEqual(DIM_MAX);
    const r = parseTheme(
      JSON.stringify({ background: { image: "b.jpg", dim: 0.1 } }),
    );
    expect(r.theme.background.dim).toBeGreaterThanOrEqual(dim);
  });

  it("drops the background when no dim can save the colours", () => {
    const r = parseTheme(
      JSON.stringify({
        colors: {
          bg: "#808080",
          surface: "#000000",
          surface2: "#000000",
          text: "#ffffff",
        },
        background: { image: "b.jpg" },
      }),
    );
    expect(r.theme.background).toBe(null);
  });
});

it("themeVars fills in the defaults", () => {
  const v = themeVars({ accent: "#00ff00" });
  expect(v["--accent"]).toBe("#00ff00");
  expect(v["--bg"]).toBe("#0a0a0a");
  expect(v["--focus-ring"]).toBe("#ffffff");
});
