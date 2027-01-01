import { describe, it, expect } from "vitest";
import { fitCardWidth } from "./useShelfFit";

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
