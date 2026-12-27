import { describe, it, expect } from "vitest";
import {
  evaluateProgressSample,
  initialProgressState,
  resumeTarget,
  RESUME,
} from "./progress.js";

const opts = (over = {}) => ({
  now: 100_000,
  skipResetGuard: false,
  watchedThreshold: 20,
  ...over,
});
const sample = (currentTime, duration = 1000, extra = {}) => ({
  currentTime,
  duration,
  recentUserSeek: false,
  lastUserSeekTo: null,
  ...extra,
});

describe("evaluateProgressSample", () => {
  it.each([
    null,
    undefined,
    { currentTime: 3, duration: 0 },
    { currentTime: 3 },
  ])("ignores unusable sample %j", (r) => {
    expect(evaluateProgressSample(r, initialProgressState(), opts())).toEqual({
      kind: "none",
    });
  });

  it("saves floor percent and seconds, tracking position", () => {
    const s = initialProgressState();
    const r = evaluateProgressSample(sample(123.9), s, opts());
    expect(r).toEqual({
      kind: "save",
      pct: 12,
      seconds: 123,
      remaining: 1000 - 123.9,
      markWatched: false,
      finished: false,
    });
    expect(s.lastKnownTime).toBe(123.9);
  });

  it("clamps percent to 100", () => {
    expect(
      evaluateProgressSample(sample(1001), initialProgressState(), opts()).pct,
    ).toBe(100);
  });

  it("marks watched exactly once inside the threshold", () => {
    const s = initialProgressState();
    expect(evaluateProgressSample(sample(985), s, opts()).markWatched).toBe(
      true,
    );
    expect(evaluateProgressSample(sample(990), s, opts()).markWatched).toBe(
      false,
    );
  });

  it("does not mark watched when past the end (negative remaining)", () => {
    expect(
      evaluateProgressSample(sample(1005), initialProgressState(), opts())
        .markWatched,
    ).toBe(false);
  });

  describe("reset guard", () => {
    const watchedTo = (t) => ({ ...initialProgressState(), lastKnownTime: t });

    it("seeks back on a jump to ~0 after >30s, then ignores during cooldown", () => {
      const s = watchedTo(600);
      expect(evaluateProgressSample(sample(2), s, opts())).toEqual({
        kind: "seekBack",
        seekTo: 600,
      });
      expect(
        evaluateProgressSample(sample(1), s, opts({ now: 104_000 })),
      ).toEqual({
        kind: "ignore",
      });
      // after cooldown, a still-reset position triggers another seek-back
      expect(
        evaluateProgressSample(sample(1), s, opts({ now: 108_001 })).kind,
      ).toBe("seekBack");
      expect(s.lastKnownTime).toBe(600);
    });

    it.each([
      ["early in the video", watchedTo(30), sample(2)],
      ["not near zero", watchedTo(600), sample(6)],
      [
        "user seeked",
        watchedTo(600),
        sample(2, 1000, { recentUserSeek: true, lastUserSeekTo: 2 }),
      ],
    ])("does not fire when %s", (_l, s, r) => {
      expect(evaluateProgressSample(r, s, opts()).kind).toBe("save");
    });

    it("is disabled per source", () => {
      expect(
        evaluateProgressSample(
          sample(2),
          watchedTo(600),
          opts({ skipResetGuard: true }),
        ).kind,
      ).toBe("save");
    });

    it("a user seek moves the reference to the seek target", () => {
      const s = watchedTo(600);
      evaluateProgressSample(
        sample(40, 1000, { recentUserSeek: true, lastUserSeekTo: 35 }),
        s,
        opts(),
      );
      expect(s.lastKnownTime).toBe(35);
    });
  });
});

describe("resumeTarget", () => {
  const sample = (currentTime, duration = 2400) => ({ currentTime, duration });
  it.each([
    ["resumes a saved mid-episode position", sample(2), 1200, {}, 1200],
    ["no sample yet", null, 1200, {}, null],
    ["unknown duration", { currentTime: 0, duration: 0 }, 1200, {}, null],
    ["too early to bother", sample(0), RESUME.minS - 1, {}, null],
    ["inside the credits tail", sample(0), 2400 - RESUME.tailS + 1, {}, null],
    [
      "watched threshold widens the tail",
      sample(0),
      2300,
      { watchedThreshold: 120 },
      null,
    ],
    ["embed already resumed itself", sample(1195), 1200, {}, null],
    ["user is already past it", sample(1500), 1200, {}, null],
    ["non-numeric target", sample(0), "x", {}, null],
  ])("%s", (_, result, target, opts, expected) => {
    expect(resumeTarget(result, target, opts)).toBe(expected);
  });
});

describe("after the auto-mark (credits vs. a new pass)", () => {
  it("samples after marking watched are flagged finished, not saved as a rewatch", () => {
    const s = initialProgressState();
    const mark = evaluateProgressSample(sample(985), s, opts());
    expect(mark).toMatchObject({ markWatched: true, finished: false });
    expect(evaluateProgressSample(sample(995), s, opts())).toMatchObject({
      finished: true,
    });
  });

  it("going back well before the tail starts a new pass", () => {
    const s = initialProgressState();
    evaluateProgressSample(sample(985), s, opts());
    const back = evaluateProgressSample(
      sample(100, 1000, { recentUserSeek: true, lastUserSeekTo: 100 }),
      s,
      opts(),
    );
    expect(back).toMatchObject({
      kind: "save",
      finished: false,
      markWatched: false,
    });
    // …and reaching the tail again marks it again.
    expect(evaluateProgressSample(sample(990), s, opts())).toMatchObject({
      markWatched: true,
    });
  });

  it("a small step back inside the credits stays finished", () => {
    const s = initialProgressState();
    evaluateProgressSample(sample(985), s, opts());
    expect(evaluateProgressSample(sample(950), s, opts())).toMatchObject({
      finished: true,
    });
  });
});
