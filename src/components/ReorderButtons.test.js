import { it, expect } from "vitest";
import { moveItem } from "./ReorderButtons";

it("moveItem moves one step and ignores out-of-range moves", () => {
  expect(moveItem(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
  expect(moveItem(["a", "b", "c"], 2, 1)).toEqual(["a", "c", "b"]);
  const l = ["a", "b"];
  expect(moveItem(l, 0, -1)).toBe(l);
  expect(moveItem(l, 1, 2)).toBe(l);
});
