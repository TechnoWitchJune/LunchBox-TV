import { describe, it, expect } from "vitest";
import { fitCardWidth, nextFit } from "./useShelfFit";

describe("fitCardWidth", () => {
  it("fills the visible height with both lines of posters", () => {
    // 808 visible; the shelf is 760 tall with 190 px posters (380 other).
    const w = fitCardWidth({ vis: 808, shelfH: 760, posterH: 190 });
    // (808 - 380 - 12) / 2 = 208 px posters → 138 px wide
    expect(w).toBe(138);
  });
  it("a roomier shelf (smaller card text) gets bigger cards", () => {
    expect(fitCardWidth({ vis: 1132, shelfH: 925, posterH: 275 })).toBe(
      Math.floor((1132 - (925 - 550) - 12) / 2 / 1.5),
    );
  });
  it("null when it can't tell", () => {
    expect(fitCardWidth({ vis: 0, shelfH: 700, posterH: 200 })).toBe(null);
    expect(fitCardWidth({ vis: 300, shelfH: 700, posterH: 100 })).toBe(null);
  });
});

describe("nextFit", () => {
  it("sets the first fit", () => {
    expect(nextFit({ now: NaN, w: 140, shelfH: 700, vis: 800 })).toBe(140);
  });
  it("ignores a 1–2 px wobble while the shelf fits (no flicker)", () => {
    expect(nextFit({ now: 237, w: 238, shelfH: 1209, vis: 1224 })).toBe(null);
    expect(nextFit({ now: 238, w: 237, shelfH: 1212, vis: 1224 })).toBe(null);
  });
  it("always shrinks when the shelf overflows, never grows then", () => {
    expect(nextFit({ now: 238, w: 237, shelfH: 1230, vis: 1224 })).toBe(237);
    expect(nextFit({ now: 237, w: 238, shelfH: 1230, vis: 1224 })).toBe(null);
  });
  it("follows a real change (window, Cards per row)", () => {
    expect(nextFit({ now: 140, w: 190, shelfH: 700, vis: 1000 })).toBe(190);
    expect(nextFit({ now: 190, w: 140, shelfH: 700, vis: 800 })).toBe(140);
  });
  it("applied to the 237 ↔ 238 loop, it settles", () => {
    // Each size's measure says the other one.
    const says = { 237: 238, 238: 237 };
    const shelfH = { 237: 1209, 238: 1212 };
    let now = 237;
    for (let i = 0; i < 10; i++) {
      const n = nextFit({ now, w: says[now], shelfH: shelfH[now], vis: 1224 });
      if (n) now = n;
    }
    expect(now).toBe(237);
  });
});
