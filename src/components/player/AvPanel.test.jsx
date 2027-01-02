import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AvPanel } from "./PlayerPanels";

const base = {
  onClose: () => {},
  audioTracks: [],
  audioTrack: -1,
  onAudio: () => {},
  dub: null,
  subtitleTracks: [],
  captured: [],
  subChoice: { kind: "off" },
  onSub: () => {},
  canSearch: false,
  online: null,
  onSearch: () => {},
  onOnline: () => {},
  offset: 0,
  onOffset: () => {},
  levels: [],
  level: -1,
  playingLevel: -1,
  onLevel: () => {},
  videoHeight: 0,
};
const html = (p) =>
  renderToStaticMarkup(createElement(AvPanel, { ...base, ...p }));
const count = (s, re) => (s.match(re) || []).length;

describe("Audio & subtitles panel", () => {
  it("hides Audio entirely when there's no choice", () => {
    const h = html({ audioTracks: [{ id: 0, name: "English" }] });
    expect(h).not.toMatch(/player\.direct\.audio</);
    expect(h).not.toMatch(/data-av-audio-track/);
  });
  it("lists the tracks when there are several", () => {
    const h = html({
      audioTracks: [
        { id: 0, name: "English" },
        { id: 1, name: "Deutsch" },
      ],
    });
    expect(h).toMatch(/player\.direct\.audio</);
    expect(count(h, /data-av-audio-track=/g)).toBe(2);
  });
  it("one quality: a single selected row with the detected height", () => {
    const h = html({ levels: [{ index: 0, height: 0 }], videoHeight: 1080 });
    expect(count(h, /data-av-quality=/g)).toBe(1);
    expect(h).toMatch(/data-av-quality-only/);
    expect(h).toMatch(/1080p/);
  });
  it("one quality with no known height: Auto", () => {
    const h = html({ levels: [] });
    expect(count(h, /data-av-quality=/g)).toBe(1);
    expect(h).toMatch(/data-av-quality="auto"/);
  });
  it("several: Auto plus each height", () => {
    const h = html({
      levels: [
        { index: 0, height: 1080 },
        { index: 1, height: 720 },
      ],
    });
    expect(count(h, /data-av-quality=/g)).toBe(3);
    expect(h).not.toMatch(/data-av-quality-only/);
  });
});
