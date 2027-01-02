import { describe, it, expect } from "vitest";
import {
  padButtonAction,
  padDirAction,
  keyAction,
  seekStep,
  formatTime,
} from "./playerInput";
import { BTN } from "./gamepad";

const hidden = { controls: false, prompt: false, hasEpisodes: true };
const shown = { ...hidden, controls: true };

describe("padButtonAction", () => {
  it("A pauses while hidden, presses the focused button otherwise", () => {
    expect(padButtonAction(BTN.A, hidden)).toEqual({ type: "pause" });
    expect(padButtonAction(BTN.A, shown)).toBeNull();
    expect(padButtonAction(BTN.A, { ...hidden, prompt: true })).toBeNull();
  });
  it("decision 3: LB/RB ±30, Y A&S, View episodes", () => {
    expect(padButtonAction(BTN.LB, hidden)).toEqual({ type: "seek", by: -30 });
    expect(padButtonAction(BTN.RB, shown)).toEqual({ type: "seek", by: 30 });
    expect(padButtonAction(BTN.Y, hidden)).toEqual({ type: "av" });
    expect(padButtonAction(BTN.BACK, hidden)).toEqual({ type: "episodes" });
    expect(
      padButtonAction(BTN.BACK, { ...hidden, hasEpisodes: false }),
    ).toEqual({ type: "toggle" });
  });
  it("X plays / pauses; Start toggles the controls; B is the dialog's", () => {
    expect(padButtonAction(BTN.X, hidden)).toEqual({ type: "pause" });
    expect(padButtonAction(BTN.X, shown)).toEqual({ type: "pause" });
    expect(padButtonAction(BTN.START, shown)).toEqual({ type: "toggle" });
    expect(padButtonAction(BTN.B, hidden)).toBeNull();
  });
  it("other buttons just show the controls", () => {
    expect(padButtonAction(BTN.RT, hidden)).toEqual({ type: "show" });
    expect(padButtonAction(BTN.RT, shown)).toBeNull();
  });
});

describe("padDirAction", () => {
  it("hidden: ←/→ seek (accelerating), ↑/↓ volume", () => {
    expect(padDirAction("left", { ...hidden, repeat: 0 })).toEqual({
      type: "seek",
      by: -10,
    });
    expect(padDirAction("right", { ...hidden, repeat: 9 })).toEqual({
      type: "seek",
      by: 30,
    });
    expect(padDirAction("up", hidden)).toEqual({ type: "volume", by: 0.1 });
    expect(padDirAction("down", hidden)).toEqual({ type: "volume", by: -0.1 });
  });
  it("shown: the ring moves, except ←/→ on the scrubber", () => {
    expect(padDirAction("left", shown)).toBeNull();
    expect(padDirAction("up", { ...shown, scrubber: true })).toBeNull();
    expect(
      padDirAction("right", { ...shown, scrubber: true, repeat: 0 }),
    ).toEqual({ type: "seek", by: 10 });
  });
  it("seekStep accelerates", () => {
    expect([0, 3, 8, 14].map(seekStep)).toEqual([10, 20, 30, 60]);
  });
});

describe("keyAction", () => {
  const k = (key, shift, s = {}) =>
    keyAction(key, shift, { ...hidden, hasNext: true, ...s });
  it("space / k pause; arrows seek and change volume while hidden", () => {
    expect(k(" ")).toEqual({ type: "pause" });
    expect(k("K")).toEqual({ type: "pause" });
    expect(k("ArrowRight", true)).toEqual({ type: "seek", by: 30 });
    expect(k("ArrowLeft")).toEqual({ type: "seek", by: -10 });
    expect(k("ArrowUp")).toEqual({ type: "volume", by: 0.1 });
  });
  it("shown: arrows still seek / change volume; space presses the focused button", () => {
    expect(k("ArrowLeft", false, { controls: true })).toEqual({
      type: "seek",
      by: -10,
    });
    expect(k("ArrowUp", false, { controls: true })).toEqual({
      type: "volume",
      by: 0.1,
    });
    expect(k(" ", false, { controls: true, onButton: true })).toBeNull();
  });
  it("letters and digits", () => {
    expect(k("m")).toEqual({ type: "mute" });
    expect(k("c")).toEqual({ type: "captions" });
    expect(k("e")).toEqual({ type: "episodes" });
    expect(k("e", false, { hasEpisodes: false })).toBeNull();
    expect(k("n")).toEqual({ type: "next" });
    expect(k("7")).toEqual({ type: "jump", pct: 70 });
    expect(k("q")).toBeNull();
  });
});

describe("formatTime", () => {
  it("formats", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(65.9)).toBe("1:05");
    expect(formatTime(3723)).toBe("1:02:03");
    expect(formatTime(NaN)).toBe("0:00");
  });
});
