import { describe, expect, it } from "vitest";
import { scrollForDrag, thumbGeometry } from "./pageScrollbarMath";

describe("thumbGeometry", () => {
  it("is null when the page doesn't scroll", () => {
    expect(
      thumbGeometry({ trackH: 500, clientH: 600, scrollH: 600, scrollTop: 0 }),
    ).toBeNull();
  });
  it("sizes the thumb by the visible share and places it by scroll", () => {
    const top = thumbGeometry({
      trackH: 400,
      clientH: 500,
      scrollH: 2000,
      scrollTop: 0,
    });
    expect(top).toEqual({ thumbH: 100, thumbTop: 0 });
    const end = thumbGeometry({
      trackH: 400,
      clientH: 500,
      scrollH: 2000,
      scrollTop: 1500,
    });
    expect(end.thumbTop).toBe(300);
  });
  it("keeps a minimum thumb size on very long pages", () => {
    const g = thumbGeometry({
      trackH: 400,
      clientH: 500,
      scrollH: 100000,
      scrollTop: 0,
      minThumb: 24,
    });
    expect(g.thumbH).toBe(24);
  });
});

describe("scrollForDrag", () => {
  const base = { trackH: 400, thumbH: 100, clientH: 500, scrollH: 2000 };
  it("maps thumb travel onto the scroll range", () => {
    expect(scrollForDrag({ ...base, from: 0, dy: 150 })).toBe(750);
  });
  it("clamps to the ends", () => {
    expect(scrollForDrag({ ...base, from: 0, dy: -50 })).toBe(0);
    expect(scrollForDrag({ ...base, from: 1400, dy: 999 })).toBe(1500);
  });
});
