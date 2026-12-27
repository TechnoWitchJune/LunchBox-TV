import { describe, it, expect } from "vitest";
import { createRouter, current, canGoBack } from "./index.js";

describe("router", () => {
  it("starts at the initial route with nothing to go back to", () => {
    const r = createRouter("library");
    expect(current(r.getState())).toMatchObject({
      name: "library",
      params: null,
    });
    expect(canGoBack(r.getState())).toBe(false);
    expect(r.getState().back()).toBe(false);
  });

  it("navigate pushes (even to a page already on the stack), back pops", () => {
    const r = createRouter("home");
    const item = { id: 1 };
    r.getState().navigate("movie", item);
    r.getState().navigate("home"); // the detail page's "Back" button pushes home
    expect(r.getState().stack.map((e) => e.name)).toEqual([
      "home",
      "movie",
      "home",
    ]);
    expect(r.getState().back()).toBe(true);
    expect(current(r.getState())).toMatchObject({ name: "movie" });
    expect(current(r.getState()).params).toBe(item); // identity preserved
  });

  it("gives every visit a unique key", () => {
    const r = createRouter("home");
    r.getState().navigate("movie", { id: 1 });
    r.getState().navigate("movie", { id: 1 });
    const keys = r.getState().stack.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("goTo pops back to a top-level route already in the stack", () => {
    const r = createRouter("home");
    r.getState().navigate("movie", { id: 1 });
    r.getState().navigate("tv", { id: 2 });
    r.getState().goTo("home");
    expect(r.getState().stack.map((e) => e.name)).toEqual(["home"]);
    r.getState().goTo("history");
    r.getState().navigate("movie", { id: 3 });
    r.getState().goTo("history");
    expect(r.getState().stack.map((e) => e.name)).toEqual(["home", "history"]);
    r.getState().goTo("history");
    expect(r.getState().stack).toHaveLength(2);
  });
});
