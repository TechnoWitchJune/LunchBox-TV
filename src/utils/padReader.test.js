import { describe, it, expect } from "vitest";
import { createPadReader } from "./padReader";

const pad = (index, { buttons = [], x = 0, y = 0 } = {}) => ({
  index,
  connected: true,
  axes: [x, y],
  buttons: Array.from({ length: 17 }, (_, i) => ({
    pressed: buttons.includes(i),
    value: buttons.includes(i) ? 1 : 0,
  })),
});
const kinds = (evs) => evs.filter((e) => e.type !== "connected");

describe("createPadReader", () => {
  it("button edges, and connection changes", () => {
    const r = createPadReader();
    expect(r.step([pad(0)], 0, true)).toEqual([
      { type: "connected", value: true },
    ]);
    expect(r.step([pad(0, { buttons: [0] })], 16, true)).toEqual([
      { type: "down", button: 0, pad: 0 },
    ]);
    expect(r.step([pad(0, { buttons: [0] })], 32, true)).toEqual([]); // held: no repeat
    expect(r.step([pad(0)], 48, true)).toEqual([
      { type: "up", button: 0, pad: 0 },
    ]);
    expect(r.step([], 64, true)).toEqual([{ type: "connected", value: false }]);
  });

  it("a button already down when the reader first sees the pad is held, not pressed", () => {
    // e.g. A opens a profile, the next screen's reader starts mid-press.
    const r = createPadReader();
    expect(kinds(r.step([pad(0, { buttons: [0] })], 0, true))).toEqual([]);
    expect(kinds(r.step([pad(0, { buttons: [0] })], 16, true))).toEqual([]);
    r.step([pad(0)], 32, true); // released
    expect(kinds(r.step([pad(0, { buttons: [0] })], 48, true))).toEqual([
      { type: "down", button: 0, pad: 0 },
    ]);
  });

  it("stick deadzone is hysteretic: engage past 0.50, hold until under 0.32", () => {
    const r = createPadReader();
    r.step([pad(0)], 0, true);
    expect(kinds(r.step([pad(0, { x: 0.45 })], 10, true))).toEqual([]); // not yet
    expect(kinds(r.step([pad(0, { x: 0.55 })], 20, true))).toEqual([
      { type: "dir", dir: "right", pad: 0 },
    ]);
    // Drifting back to 0.4 (inside the old flat 0.45) still holds: no re-press.
    expect(kinds(r.step([pad(0, { x: 0.4 })], 30, true))).toEqual([]);
    expect(kinds(r.step([pad(0, { x: 0.55 })], 40, true))).toEqual([]);
    // Released under 0.32, then pushed again → a new press.
    r.step([pad(0, { x: 0.3 })], 50, true);
    expect(kinds(r.step([pad(0, { x: 0.6 })], 60, true))).toEqual([
      { type: "dir", dir: "right", pad: 0 },
    ]);
  });

  it("held direction repeats after 320 ms, then every 105 ms", () => {
    const r = createPadReader();
    const down = pad(0, { buttons: [13] });
    const at = (t) =>
      r.step([down], t, true).filter((e) => e.type === "dir").length;
    expect(at(0)).toBe(1);
    expect(at(319)).toBe(0);
    expect(at(320)).toBe(1);
    expect(at(424)).toBe(0);
    expect(at(425)).toBe(1);
  });

  it("every pad's buttons work; the most recently used pad steers", () => {
    const r = createPadReader();
    r.step([pad(0), pad(1)], 0, true);
    expect(kinds(r.step([pad(0), pad(1, { buttons: [1] })], 10, true))).toEqual(
      [{ type: "down", button: 1, pad: 1 }],
    );
    // Pad 0 rests its stick right, pad 1 (just used) pushes down: pad 1 wins.
    const evs = kinds(
      r.step([pad(0, { x: 0 }), pad(1, { buttons: [1], y: 0.9 })], 20, true),
    );
    expect(evs).toEqual([{ type: "dir", dir: "down", pad: 1 }]);
    // Now pad 0 presses: it takes over.
    const evs2 = kinds(
      r.step(
        [pad(0, { buttons: [15] }), pad(1, { buttons: [1], y: 0.9 })],
        30,
        true,
      ),
    );
    expect(evs2).toEqual([
      { type: "down", button: 15, pad: 0 },
      { type: "dir", dir: "right", pad: 0 },
    ]);
  });

  it("emits nothing without focus; held buttons don't fire on refocus", () => {
    const r = createPadReader();
    r.step([pad(0)], 0, true);
    expect(kinds(r.step([pad(0, { buttons: [0], y: 1 })], 10, false))).toEqual(
      [],
    );
    expect(kinds(r.step([pad(0, { buttons: [0], y: 1 })], 20, true))).toEqual(
      [],
    ); // refocus: baseline
    expect(kinds(r.step([pad(0, { y: 1 })], 30, true))).toEqual([
      { type: "up", button: 0, pad: 0 },
    ]);
    expect(kinds(r.step([pad(0, { y: 1 })], 400, true))).toEqual([
      { type: "dir", dir: "down", pad: 0 },
    ]); // repeat later
  });

  it("is self-contained, so the player script can embed its source", () => {
    const rebuilt = new Function(`return (${createPadReader.toString()})`)();
    const r = rebuilt();
    r.step([pad(0)], 0, true);
    expect(kinds(r.step([pad(0, { buttons: [0] })], 1, true))).toEqual([
      { type: "down", button: 0, pad: 0 },
    ]);
  });
});
