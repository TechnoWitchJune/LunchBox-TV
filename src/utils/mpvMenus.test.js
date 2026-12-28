import { describe, it, expect } from "vitest";
import {
  avMenu,
  episodesMenu,
  upNextMenu,
  padAction,
  subResultsMenu,
  MENU,
} from "./mpvMenus";

const TRACKS = [
  { id: 1, type: "video", selected: true },
  {
    id: 1,
    type: "audio",
    lang: "ja",
    selected: true,
    codec: "aac",
    "demux-channel-count": 2,
  },
  { id: 2, type: "audio", lang: "hi", title: "Hindi" },
  { id: 1, type: "sub", lang: "en" },
];

describe("avMenu", () => {
  const values = (m) => m.items.filter((i) => i.value).map((i) => i.value);
  it("one flat list: audio, then subtitles, current ones active", () => {
    const m = avMenu({ tracks: TRACKS });
    expect(m.type).toBe(MENU.av);
    expect(m.items.some((i) => i.items)).toBe(false);
    expect(m.items[0]).toMatchObject({ title: "Audio", selectable: false });
    expect(values(m)).toEqual([
      "script-message lbx-aid 1",
      "script-message lbx-aid 2",
      "script-message lbx-sid no",
      "script-message lbx-sid 1",
    ]);
    expect(m.items[1]).toMatchObject({
      active: true,
      title: "Japanese",
      hint: "aac · 2ch",
    });
    expect(m.items[2]).toMatchObject({ title: "Hindi", separator: true });
    expect(m.items[3]).toMatchObject({ title: "Subtitles", selectable: false });
    expect(m.items[4]).toMatchObject({ title: "Off", active: true });
    expect(m.selected_index).toBe(2); // 1-based: the playing audio track
    expect(m.items.some((i) => i.title === "Quality")).toBe(false); // one variant
  });
  it("adds quality (tallest first) and online search", () => {
    const m = avMenu({
      tracks: TRACKS,
      variants: [
        { index: 0, height: 720, bandwidth: 3e6 },
        { index: 1, height: 1080, bandwidth: 6e6 },
      ],
      pin: 0,
      canSearch: true,
    });
    const q = m.items.findIndex((i) => i.title === "Quality");
    expect(m.items.slice(q + 1).map((i) => i.title)).toEqual([
      "Auto",
      "1080p",
      "720p",
    ]);
    expect(m.items.at(-1).active).toBe(true);
    expect(values(m)).toContain("script-message lbx-subsearch");
  });
});

describe("episodesMenu", () => {
  const eps = [
    { number: 1, title: "Pilot", current: true },
    { number: 2, title: "Two", disabled: true },
  ];
  it("one season: a flat list", () => {
    const m = episodesMenu([{ number: 3, title: "Season 3", episodes: eps }]);
    expect(m.items[0]).toMatchObject({
      title: "1. Pilot",
      active: true,
      value: "script-message lbx-episode 3 1",
    });
    expect(m.items[1]).toMatchObject({ selectable: false, muted: true });
  });
  it("several seasons: submenus", () => {
    const m = episodesMenu([
      { number: 1, title: "Season 1", episodes: eps },
      { number: 2, title: "Season 2", episodes: [{ number: 1, title: "A" }] },
    ]);
    expect(m.items.map((i) => i.title)).toEqual(["Season 1", "Season 2"]);
    expect(m.items[0].active).toBe(true);
  });
});

it("upNextMenu shows the countdown and defaults to Play now", () => {
  const m = upNextMenu({ label: "S1E2 · Two", seconds: 8 });
  expect(m.title).toBe("Up next · 8s");
  expect(m.items[1].value).toBe("script-message lbx-upnext play");
  expect(m.selected_index).toBe(1);
});

it("subResultsMenu", () => {
  expect(
    subResultsMenu([{ release: "x.srt", language: "en" }]).items[0].value,
  ).toBe("script-message lbx-subpick 0");
  expect(subResultsMenu([]).items[0].selectable).toBe(false);
});

describe("padAction", () => {
  it("plays / seeks / changes volume with no menu", () => {
    expect(padAction({ button: 0 }).mpv[0]).toEqual(["cycle", "pause"]);
    expect(padAction({ dir: "left" }).mpv[0]).toEqual([
      "seek",
      -10,
      "relative",
    ]);
    expect(padAction({ dir: "up" }).mpv[0]).toEqual(["add", "volume", 10]);
    expect(padAction({ button: 5 }).mpv[0]).toEqual(["seek", 30, "relative"]);
    expect(padAction({ button: 4 }).mpv[0]).toEqual(["seek", -30, "relative"]);
    expect(padAction({ button: 1 })).toEqual({ app: "back" });
    expect(padAction({ button: 3 })).toEqual({ app: "av" });
  });
  it("View opens episodes only for series", () => {
    expect(padAction({ button: 8 }, { hasEpisodes: true })).toEqual({
      app: "episodes",
    });
    expect(padAction({ button: 8 })).toEqual({});
  });
  it("A skips while the skip prompt shows", () => {
    expect(padAction({ button: 0 }, { prompt: "skip" })).toEqual({
      app: "skip",
    });
  });
  it("drives the open menu", () => {
    const o = { menuOpen: true };
    expect(padAction({ dir: "down" }, o).mpv[0]).toEqual([
      "script-binding",
      "uosc/menu-next",
    ]);
    expect(padAction({ dir: "right" }, o).mpv[0]).toEqual([
      "keypress",
      "RIGHT",
    ]);
    expect(padAction({ button: 0 }, o).mpv[0]).toEqual([
      "script-binding",
      "uosc/menu-activate",
    ]);
    expect(padAction({ button: 1 }, o).mpv[0]).toEqual(["keypress", "ESC"]);
    expect(padAction({ button: 3 }, o).mpv[0]).toEqual(["keypress", "ESC"]);
    expect(padAction({ button: 5 }, o)).toEqual({});
  });
});
