import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  clampCardsPerRow,
  loadCardsPerRow,
  applyCardsPerRow,
} from "./cardsPerRow";
import { storage, STORAGE_KEYS } from "./storage";

// Tests run in node: an in-memory localStorage for the device keys.
beforeEach(() => {
  const m = new Map();
  globalThis.localStorage = {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
});
afterEach(() => {
  delete globalThis.localStorage;
});

/** Just what applyCardsPerRow touches on <html>. */
function fakeRoot() {
  const props = {};
  const attrs = new Set();
  return {
    style: {
      setProperty: (k, v) => (props[k] = v),
      getPropertyValue: (k) => props[k] ?? "",
    },
    toggleAttribute: (a, on) => (on ? attrs.add(a) : attrs.delete(a)),
    hasAttribute: (a) => attrs.has(a),
  };
}

describe("cards per row", () => {
  it("stays within 5–9", () => {
    expect(clampCardsPerRow(3)).toBe(5);
    expect(clampCardsPerRow(12)).toBe(9);
    expect(clampCardsPerRow("7")).toBe(7);
    expect(clampCardsPerRow("x")).toBe(5);
  });

  it("defaults to 5; the old compact switch becomes 7", () => {
    expect(loadCardsPerRow()).toBe(5);
    storage.set(STORAGE_KEYS.COMPACT_MODE, 1);
    expect(loadCardsPerRow()).toBe(7);
    storage.set(STORAGE_KEYS.CARDS_PER_ROW, 6);
    expect(loadCardsPerRow()).toBe(6);
  });

  it("sets the CSS variable, dense from 7", () => {
    const el = fakeRoot();
    expect(applyCardsPerRow(6, el)).toBe(6);
    expect(el.style.getPropertyValue("--cards-per-row")).toBe("6");
    expect(el.hasAttribute("data-cards-dense")).toBe(false);
    applyCardsPerRow(8, el);
    expect(el.hasAttribute("data-cards-dense")).toBe(true);
  });
});
