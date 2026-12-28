import { describe, it, expect } from "vitest";
import { applyKey, base32Filter } from "./oskEdit";

const run = (value, caret, ...keys) =>
  keys.reduce((s, k) => applyKey(s, k), { value, caret });

describe("applyKey", () => {
  it("types at the caret and moves it", () => {
    expect(run("", 0, "d", "u", "n", "e")).toEqual({ value: "dune", caret: 4 });
    expect(run("dne", 1, "u")).toEqual({ value: "dune", caret: 2 });
  });

  it("backspace deletes before the caret; nothing at the start", () => {
    expect(run("dune", 4, "backspace")).toEqual({ value: "dun", caret: 3 });
    expect(run("dune", 2, "backspace")).toEqual({ value: "dne", caret: 1 });
    expect(run("dune", 0, "backspace")).toEqual({ value: "dune", caret: 0 });
  });

  it("space, caret moves (clamped), home/end, clear", () => {
    expect(run("ab", 1, "space")).toEqual({ value: "a b", caret: 2 });
    expect(run("ab", 0, "left", "left")).toEqual({ value: "ab", caret: 0 });
    expect(run("ab", 2, "right")).toEqual({ value: "ab", caret: 2 });
    expect(run("abc", 1, "end")).toEqual({ value: "abc", caret: 3 });
    expect(run("abc", 2, "home")).toEqual({ value: "abc", caret: 0 });
    expect(run("abc", 2, "clear")).toEqual({ value: "", caret: 0 });
  });

  it("a caret past the end (or missing) means the end", () => {
    expect(applyKey({ value: "ab", caret: 99 }, "c")).toEqual({
      value: "abc",
      caret: 3,
    });
    expect(applyKey({ value: "ab" }, "c")).toEqual({ value: "abc", caret: 3 });
  });

  it("respects maxLength and a filter", () => {
    expect(applyKey({ value: "abc", caret: 3 }, "d", { maxLength: 3 })).toEqual(
      { value: "abc", caret: 3 },
    );
    const opts = { filter: base32Filter };
    expect(applyKey({ value: "", caret: 0 }, "a", opts).value).toBe("A");
    expect(applyKey({ value: "", caret: 0 }, "0", opts).value).toBe("O");
    expect(applyKey({ value: "", caret: 0 }, "9", opts)).toEqual({
      value: "",
      caret: 0,
    });
  });
});

describe("base32Filter", () => {
  it("upper-cases, maps 0/1/8, drops everything else", () => {
    expect(["a", "z", "2", "7", "0", "1", "8"].map(base32Filter)).toEqual([
      "A",
      "Z",
      "2",
      "7",
      "O",
      "I",
      "B",
    ]);
    expect(["9", "-", " ", "é"].map(base32Filter)).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});
