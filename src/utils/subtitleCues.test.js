import { describe, it, expect } from "vitest";
import {
  parseSubtitles,
  cueTextAt,
  cleanCueText,
  fromTextTrackCues,
} from "./subtitleCues";

const VTT = `WEBVTT

NOTE a comment

1
00:00:01.000 --> 00:00:03.500 align:start
<v Roger>Hello <i>there</i></v>

00:00:04.000 --> 00:00:05.000
Second &amp; last
`;

const SRT = `1\r\n00:00:01,000 --> 00:00:02,000\r\n{\\an8}Top line\r\n\r\n2\r\n00:01:00,5 --> 00:01:02,000\r\nTwo\r\nlines\r\n`;

describe("parseSubtitles", () => {
  it("reads WebVTT, dropping settings, notes and tags", () => {
    expect(parseSubtitles(VTT)).toEqual([
      { start: 1, end: 3.5, text: "Hello there" },
      { start: 4, end: 5, text: "Second & last" },
    ]);
  });
  it("reads SRT with commas, CRLF, ASS tags and short ms", () => {
    expect(parseSubtitles(SRT)).toEqual([
      { start: 1, end: 2, text: "Top line" },
      { start: 60.5, end: 62, text: "Two\nlines" },
    ]);
  });
  it("handles hours and sorts", () => {
    const c = parseSubtitles(
      "01:00:00.000 --> 01:00:01.000\nB\n\n00:00:00.000 --> 00:00:01.000\nA",
    );
    expect(c.map((x) => x.text)).toEqual(["A", "B"]);
    expect(c[1].start).toBe(3600);
  });
  it("skips junk", () => {
    expect(parseSubtitles("nothing here")).toEqual([]);
    expect(parseSubtitles(null)).toEqual([]);
  });
});

describe("cueTextAt", () => {
  const cues = parseSubtitles(VTT);
  it("finds the cue showing", () => {
    expect(cueTextAt(cues, 2)).toBe("Hello there");
    expect(cueTextAt(cues, 3.6)).toBe("");
    expect(cueTextAt(cues, 4.5)).toBe("Second & last");
  });
  it("applies the offset (positive = later)", () => {
    expect(cueTextAt(cues, 1.2, 0.5)).toBe("");
    expect(cueTextAt(cues, 1.6, 0.5)).toBe("Hello there");
    expect(cueTextAt(cues, 0.6, -0.5)).toBe("Hello there");
  });
  it("joins overlapping cues", () => {
    const c = [
      { start: 0, end: 10, text: "long" },
      { start: 2, end: 3, text: "short" },
    ];
    expect(cueTextAt(c, 2.5)).toBe("long\nshort");
  });
});

describe("helpers", () => {
  it("cleanCueText strips markup", () => {
    expect(cleanCueText("<c.yellow>Hi</c> &lt;3")).toBe("Hi <3");
  });
  it("fromTextTrackCues converts", () => {
    expect(
      fromTextTrackCues([
        { startTime: 2, endTime: 3, text: "b" },
        { startTime: 0, endTime: 1, text: "<i>a</i>" },
        { startTime: 5, endTime: 5, text: "zero" },
      ]),
    ).toEqual([
      { start: 0, end: 1, text: "a" },
      { start: 2, end: 3, text: "b" },
    ]);
  });
});
