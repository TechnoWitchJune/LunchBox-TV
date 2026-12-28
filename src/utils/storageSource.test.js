import { describe, it, expect, afterEach } from "vitest";
import {
  storage,
  bindProfileSettings,
  unbindProfileSettings,
} from "./storage.js";

afterEach(() => unbindProfileSettings());

describe("saved player source", () => {
  const read = (v) => {
    bindProfileSettings({ playerSource: v }, () => {});
    return storage.get("playerSource");
  };
  it("a removed source (Vidlove) reads as unset, so the default applies", () => {
    expect(read("vidlove")).toBe(null);
  });
  it("AllManga still maps to HiAnime; others are kept", () => {
    expect(read("allmanga")).toBe("hianime");
    expect(read("vidfast")).toBe("vidfast");
    expect(read(undefined)).toBe(null);
  });
});
