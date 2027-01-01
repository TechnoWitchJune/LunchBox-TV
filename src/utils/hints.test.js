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

  it("a title: A opens, View options, B back, Y search, Start menu", () => {
    expect(
      show({ focus: { select: "hints.open", options: true }, canGoBack: true }),
    ).toEqual([
      "A hints.open",
      "− hints.options",
      "B hints.back",
      "Y hints.search",
      "+ hints.menu",
    ]);
  });

  it("no Back at the root; LB/RB when the page has tabs", () => {
    expect(show({ focus: { select: "x" }, tabs: true })).toEqual([
      "A x",
      "LB RB hints.tabs",
      "Y hints.search",
      "+ hints.menu",
    ]);
  });

  it("an element's own Select action names the − hint (an episode's More)", () => {
    expect(
      show({
        focus: { select: "hints.play", options: true, optionsLabel: "More" },
        canGoBack: true,
      }),
    ).toContain("− More");
  });

  it("in a dialog: only select and Close", () => {
    expect(
      show({ focus: { select: "x", options: true }, dialog: true, tabs: true }),
    ).toEqual(["A x", "B hints.close"]);
  });

  it("follows the device: PlayStation glyphs, keyboard keys", () => {
    expect(
      show({ family: "ps", focus: { select: "x" }, canGoBack: true }),
    ).toEqual(["✕ x", "○ hints.back", "△ hints.search", "Options hints.menu"]);
    expect(
      show({ device: "keyboard", focus: { select: "x", options: true } }),
    ).toEqual(["Enter x", "Shift+F10 hints.options", "Ctrl+F hints.search"]);
  });

  it("in a row with ‹ ›: LB RB scroll the row, even on a page with tabs", () => {
    expect(
      show({ focus: { select: "x" }, rowPages: true, tabs: true }),
    ).toContain("LB RB hints.scrollRow");
  });

  it("in a Home shelf with See all: X (□, Y, Shift+Enter) opens it, not in a dialog", () => {
    const ctx = { focus: { select: "x" }, seeAll: true };
    expect(show(ctx)).toEqual([
      "A x",
      "X hints.seeAll",
      "Y hints.search",
      "+ hints.menu",
    ]);
    expect(show({ ...ctx, family: "ps" })).toContain("□ hints.seeAll");
    expect(show({ ...ctx, family: "nintendo" })).toContain("Y hints.seeAll");
    expect(show({ ...ctx, device: "keyboard" })).toContain(
      "Shift+Enter hints.seeAll",
    );
    expect(show({ ...ctx, dialog: true })).not.toContain("X hints.seeAll");
  });

  it("in the side menu: B closes it, no Start hint", () => {
    expect(
      show({ focus: { select: "x" }, rail: true, canGoBack: true }),
    ).toEqual(["A x", "B hints.closeMenu", "Y hints.search"]);
  });

  it("the player has its own two hints", () => {
    expect(show({ player: true, focus: { select: "x" } })).toEqual([
      "A hints.playPause",
      "B hints.exitPlayer",
    ]);
  });
});

describe("hintsFor: search results", () => {
  it("pad: B goes back to the top (the field), not Back", () => {
    const h = show({ backTop: true, canGoBack: true, focus: { select: "x" } });
    expect(h).toContain("B hints.backToTop");
    expect(h).not.toContain("B hints.back");
  });
  it("keyboard: Back as usual", () => {
    expect(
      show({ device: "keyboard", backTop: true, canGoBack: true }),
    ).not.toContain("Esc hints.backToTop");
  });
});

describe("hintsFor: the controller's search", () => {
  it("pad: key or result, X delete, Y space, + search, B close", () => {
    expect(
      show({ tvSearch: true, dialog: true, focus: { select: "hints.key" } }),
    ).toEqual([
      "A hints.key",
      "X hints.backspace",
      "Y hints.space",
      "+ hints.search",
      "B hints.close",
    ]);
    expect(
      show({
        tvSearch: true,
        dialog: true,
        focus: { select: "hints.open" },
      })[0],
    ).toBe("A hints.open");
  });
});

describe("hintsFor: on-screen keyboard", () => {
  it("pad: key, X delete, Y space, LB RB cursor, + done, B close", () => {
    expect(show({ osk: true, dialog: true, focus: { select: "x" } })).toEqual([
      "A hints.key",
      "X hints.backspace",
      "Y hints.space",
      "LB RB hints.cursor",
      "LT hints.shift",
      "L3 hints.caps",
      "+ hints.done",
      "B hints.close",
    ]);
  });
  it("into a search box, Start searches", () => {
    expect(show({ osk: true, oskSearch: true })).toContain("+ hints.search");
  });
  it("PlayStation glyphs for X and Y", () => {
    expect(show({ osk: true, family: "ps" }).slice(1, 3)).toEqual([
      "□ hints.backspace",
      "△ hints.space",
    ]);
  });
});
