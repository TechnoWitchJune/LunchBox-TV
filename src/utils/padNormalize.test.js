import { describe, it, expect } from "vitest";
import { normalizePad, hatDirs, layoutFor } from "./padNormalize";

const XBOX_RAW_ID = "Xbox Wireless Controller (Vendor: 045e Product: 0b13)";
const rawPad = (pressed = [], hat = 1.2857, id = XBOX_RAW_ID) => ({
  id,
  index: 0,
  connected: true,
  mapping: "",
  axes: [0.1, -0.2, 0, 0, 0, 0, 0, 0, 0, hat],
  buttons: Array.from({ length: 16 }, (_, i) => ({
    pressed: pressed.includes(i),
    value: pressed.includes(i) ? 1 : 0,
  })),
});
const down = (p) =>
  p.buttons.map((b, i) => (b.pressed ? i : -1)).filter((i) => i >= 0);

describe("normalizePad", () => {
  it("leaves standard pads alone", () => {
    const p = { mapping: "standard", buttons: [], axes: [] };
    expect(normalizePad(p).pad).toBe(p);
  });
  it("Xbox over Bluetooth, raw: Y (4) → 3, X (3) → 2, LB/RB (6/7) → 4/5, View/Menu (10/11) → 8/9", () => {
    expect(down(normalizePad(rawPad([4])).pad)).toEqual([3]);
    expect(down(normalizePad(rawPad([3])).pad)).toEqual([2]);
    expect(down(normalizePad(rawPad([6, 7])).pad)).toEqual([4, 5]);
    expect(down(normalizePad(rawPad([10, 11])).pad)).toEqual([8, 9]);
    expect(down(normalizePad(rawPad([0, 1])).pad)).toEqual([0, 1]);
  });
  it("the hat axis becomes the D-pad buttons", () => {
    expect(down(normalizePad(rawPad([], -1)).pad)).toEqual([12]); // up
    expect(down(normalizePad(rawPad([], -3 / 7)).pad)).toEqual([15]); // right
    expect(down(normalizePad(rawPad([], 1 / 7)).pad)).toEqual([13]); // down
    expect(down(normalizePad(rawPad([], 5 / 7)).pad)).toEqual([14]); // left
    expect(down(normalizePad(rawPad([])).pad)).toEqual([]); // centred
  });
  it("keeps the sticks, reports unknown buttons", () => {
    const r = normalizePad(rawPad([15]));
    expect(r.pad.axes).toEqual([0.1, -0.2, 0, 0]);
    expect(r.pad.mapping).toBe("standard");
    expect(r.unmapped).toEqual([15]);
  });
  it("Sony raw: Cross is A, Square is X", () => {
    const id = "Wireless Controller (Vendor: 054c Product: 09cc)";
    expect(layoutFor(id)).toBe("sony");
    expect(down(normalizePad(rawPad([1], 1.29, id)).pad)).toEqual([0]);
    expect(down(normalizePad(rawPad([0], 1.29, id)).pad)).toEqual([2]);
  });
});

it("hatDirs: diagonals press two directions", () => {
  expect(hatDirs(-5 / 7)).toMatchObject({ up: true, right: true, down: false });
  expect(hatDirs(1.29)).toEqual({
    up: false,
    down: false,
    left: false,
    right: false,
  });
});
