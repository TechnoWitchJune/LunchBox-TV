import { describe, it, expect } from "vitest";
import {
  catsFor,
  firstCat,
  resolveView,
  parseSettingsPath,
  CATEGORIES,
} from "./settingsView";

describe("settings view", () => {
  it("each view lists only its categories, in the table's order", () => {
    expect(catsFor("profile")).toEqual([
      "profile",
      "kids",
      "playback",
      "subtitles",
      "home",
      "appearance",
      "language",
      "notifications",
    ]);
    expect(catsFor("all")).toEqual([
      "playback",
      "subtitles",
      "appearance",
      "controller",
      "language",
      "notifications",
      "downloads",
      "sources",
      "backup",
      "about",
    ]);
    expect(CATEGORIES.every((c) => c.scopes.length)).toBe(true);
  });
  it("opens on This profile unless told otherwise", () => {
    expect(resolveView()).toEqual({ scope: "profile", cat: "profile" });
    expect(resolveView(undefined, "home")).toEqual({
      scope: "profile",
      cat: "home",
    });
  });
  it("deep links pick scope and category, falling back to the first", () => {
    expect(resolveView("all", "downloads")).toEqual({
      scope: "all",
      cat: "downloads",
    });
    expect(resolveView("all", "kids")).toEqual({
      scope: "all",
      cat: "playback",
    });
    expect(parseSettingsPath("settings/all/backup")).toEqual({
      scope: "all",
      cat: "backup",
    });
    expect(parseSettingsPath("home")).toBeNull();
  });
  it("maps the old section names", () => {
    expect(resolveView(null, null, "downloads")).toEqual({
      scope: "all",
      cat: "downloads",
    });
    expect(resolveView(null, null, "subtitles")).toEqual({
      scope: "all",
      cat: "subtitles",
    });
    expect(resolveView(null, null, "content")).toEqual({
      scope: "profile",
      cat: "kids",
    });
  });
  it("firstCat keeps a valid category", () => {
    expect(firstCat("all", "about")).toBe("about");
    expect(firstCat("profile", "about")).toBe("profile");
  });
});
