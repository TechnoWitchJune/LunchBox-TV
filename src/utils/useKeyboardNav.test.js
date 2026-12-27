import { describe, it, expect } from "vitest";
import { keyBelongsToField } from "./useKeyboardNav";

const el = (tagName, type, extra = {}) => ({
  tagName,
  isContentEditable: false,
  getAttribute: (k) => (k === "type" ? type : null),
  ...extra,
});

describe("keyBelongsToField", () => {
  it("text boxes keep left/right, Backspace and Esc; up/down move the ring", () => {
    const input = el("INPUT", "search");
    expect(keyBelongsToField(input, "ArrowLeft")).toBe(true);
    expect(keyBelongsToField(input, "Backspace")).toBe(true);
    expect(keyBelongsToField(input, "ArrowDown")).toBe(false);
    expect(keyBelongsToField(el("INPUT", null), "ArrowUp")).toBe(false);
  });

  it("textareas, contenteditable and selects keep their keys", () => {
    expect(keyBelongsToField(el("TEXTAREA"), "ArrowDown")).toBe(true);
    expect(
      keyBelongsToField(
        el("DIV", null, { isContentEditable: true }),
        "ArrowUp",
      ),
    ).toBe(true);
    expect(keyBelongsToField(el("SELECT"), "ArrowDown")).toBe(true);
    expect(keyBelongsToField(el("SELECT"), "Escape")).toBe(false);
  });

  it("sliders and number boxes keep the arrows; buttons and checkboxes don't", () => {
    expect(keyBelongsToField(el("INPUT", "range"), "ArrowLeft")).toBe(true);
    expect(keyBelongsToField(el("INPUT", "number"), "ArrowUp")).toBe(true);
    expect(keyBelongsToField(el("INPUT", "checkbox"), "ArrowDown")).toBe(false);
    expect(keyBelongsToField(el("BUTTON"), "ArrowRight")).toBe(false);
    expect(keyBelongsToField(null, "ArrowRight")).toBe(false);
  });
});
