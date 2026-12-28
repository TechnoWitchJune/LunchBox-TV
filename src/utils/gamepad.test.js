import { describe, it, expect } from "vitest";
import { rightStickScroll } from "./gamepad";

const pad = (y) => ({ axes: [0, 0, 0, y] });

describe("rightStickScroll", () => {
  it("ignores the deadzone", () => {
    expect(rightStickScroll([pad(0.15)], 16)).toBe(0);
    expect(rightStickScroll([pad(-0.2)], 16)).toBe(0);
  });
  it("scrolls with the push: down positive, up negative, full tilt fastest", () => {
    const light = rightStickScroll([pad(0.5)], 16);
    const full = rightStickScroll([pad(1)], 16);
    expect(light).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(light);
    expect(full).toBeCloseTo(1.8 * 16);
    expect(rightStickScroll([pad(-1)], 16)).toBeCloseTo(-1.8 * 16);
  });
  it("the pad pushed furthest wins; missing pads are fine", () => {
    expect(rightStickScroll([null, pad(0.3), pad(-1)], 10)).toBeLessThan(0);
    expect(rightStickScroll([], 10)).toBe(0);
  });
});
