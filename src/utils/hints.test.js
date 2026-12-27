import { describe, it, expect } from "vitest";
import { padFamily, hintsFor } from "./hints";

const base = {
  device: "pad",
  family: "xbox",
  focus: null,
  dialog: false,
  canGoBack: false,
  tabs: false,
  player: false,
};
const show = (ctx) =>
  hintsFor({ ...base, ...ctx }).map((h) => `${h.glyph} ${h.label}`);

describe("padFamily", () => {
  it("recognises PlayStation, Nintendo, and defaults to Xbox", () => {
    expect(padFamily("054c-0ce6-DualSense Wireless Controller")).toBe("ps");
    expect(padFamily("Wireless Controller (STANDARD GAMEPAD)")).toBe("ps");
    expect(padFamily("057e-2009-Pro Controller")).toBe("nintendo");
    expect(padFamily("Xbox Wireless Controller (STANDARD GAMEPAD)")).toBe(
      "xbox",
    );
    expect(padFamily("")).toBe("xbox");
  });
});

describe("hintsFor", () => {
  it("hides for the mouse", () => {
    expect(hintsFor({ ...base, device: "mouse", focus: {} })).toEqual([]);
  });

  it("a title: A opens, View options, B back, Y search, Start profile", () => {
    expect(
      show({ focus: { select: "hints.open", options: true }, canGoBack: true }),
    ).toEqual([
      "A hints.open",
      "⧉ hints.options",
      "B hints.back",
      "Y hints.search",
      "≡ hints.profile",
    ]);
  });

  it("no Back at the root; LB/RB when the page has tabs", () => {
    expect(show({ focus: { select: "x" }, tabs: true })).toEqual([
      "A x",
      "LB RB hints.tabs",
      "Y hints.search",
      "≡ hints.profile",
    ]);
  });

  it("in a dialog: only select and Close", () => {
    expect(
      show({ focus: { select: "x", options: true }, dialog: true, tabs: true }),
    ).toEqual(["A x", "B hints.close"]);
  });

  it("follows the device: PlayStation glyphs, keyboard keys", () => {
    expect(
      show({ family: "ps", focus: { select: "x" }, canGoBack: true }),
    ).toEqual([
      "✕ x",
      "○ hints.back",
      "△ hints.search",
      "Options hints.profile",
    ]);
    expect(
      show({ device: "keyboard", focus: { select: "x", options: true } }),
    ).toEqual(["Enter x", "Shift+F10 hints.options", "Ctrl+F hints.search"]);
  });

  it("the player has its own two hints", () => {
    expect(show({ player: true, focus: { select: "x" } })).toEqual([
      "A hints.playPause",
      "B hints.exitPlayer",
    ]);
  });
});

describe("hintsFor: on-screen keyboard", () => {
  it("pad: key, X delete, Y space, LB RB cursor, ≡ done, B close", () => {
    expect(show({ osk: true, dialog: true, focus: { select: "x" } })).toEqual([
      "A hints.key",
      "X hints.backspace",
      "Y hints.space",
      "LB RB hints.cursor",
      "≡ hints.done",
      "B hints.close",
    ]);
  });
  it("PlayStation glyphs for X and Y", () => {
    expect(show({ osk: true, family: "ps" }).slice(1, 3)).toEqual([
      "□ hints.backspace",
      "△ hints.space",
    ]);
  });
});
