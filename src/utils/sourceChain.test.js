import { describe, it, expect } from "vitest";
import { CHAIN, chainOrder, newAttempt, judge } from "./sourceChain";

const SOURCES = [
  { id: "vidsrc" },
  { id: "vidfast" },
  { id: "aether" },
  { id: "vidrift" },
  { id: "vidnest", supportsAnime: true },
  { id: "hianime", tag: "Anime", async: true },
];

describe("chainOrder", () => {
  it("starts with the given source, then the rest in order", () => {
    expect(chainOrder(SOURCES, { start: "vidrift" })).toEqual([
      "vidrift",
      "vidsrc",
      "vidfast",
      "aether",
      "vidnest",
    ]);
  });
  it("leaves anime-only sources out for other titles (they match by name)", () => {
    expect(chainOrder(SOURCES)).not.toContain("hianime");
  });
  it("anime titles try anime-capable sources only", () => {
    expect(chainOrder(SOURCES, { isAnime: true, start: "hianime" })).toEqual([
      "hianime",
      "vidnest",
    ]);
  });
  it("ignores a start that isn't in the list", () => {
    expect(chainOrder(SOURCES, { start: "gone" })[0]).toBe("vidsrc");
  });
});

describe("judge", () => {
  const T = 1_000_000;
  const run = (samples) => {
    let a = newAttempt(T);
    const out = [];
    for (const [dt, sample] of samples) {
      const r = judge(a, sample, T + dt);
      a = r.attempt;
      out.push(r.verdict);
    }
    return out;
  };
  const vid = (currentTime, paused = false, duration = 2567) => ({
    video: { duration, currentTime, paused },
  });

  it("plays once the video advances, not merely when it's found", () => {
    expect(
      run([
        [1000, vid(0)],
        [2000, vid(1)],
        [3000, vid(2.5)],
      ]),
    ).toEqual(["wait", "wait", "playing"]);
  });
  it("a resumed position counts from where it was first seen", () => {
    expect(
      run([
        [1000, vid(600)],
        [3000, vid(602.1)],
      ]),
    ).toEqual(["wait", "playing"]);
  });
  it("found but paused (Aether): presses play once, then gives up at the deadline", () => {
    const v = run([
      [1000, vid(0, true)],
      [CHAIN.nudgeAfterMs, vid(0, true)],
      [CHAIN.nudgeAfterMs + 1000, vid(0, true)],
      [CHAIN.findMs, vid(0, true)], // found at 1 s: max(findMs, 1 s + extendMs)
    ]);
    expect(v).toEqual(["wait", "nudge", "wait", "failed"]);
  });
  it("nothing found by findMs: failed", () => {
    expect(
      run([
        [1000, {}],
        [CHAIN.findMs, {}],
      ]),
    ).toEqual(["wait", "failed"]);
  });
  it("a captured stream extends the time allowed", () => {
    // Found at findMs - 1 s, so allowed until findMs - 1 s + extendMs.
    const late = CHAIN.findMs + CHAIN.extendMs - 3000;
    expect(
      run([
        [CHAIN.findMs - 1000, { stream: true }],
        [CHAIN.findMs + 1000, {}],
        [late, vid(0)],
        [late + 500, vid(3)],
      ]),
    ).toEqual(["wait", "wait", "wait", "playing"]);
  });
  it("a live stream (Infinity duration) doesn't count as a known video", () => {
    expect(
      run([
        [1000, vid(5, false, Infinity)],
        [CHAIN.findMs, vid(9, false, Infinity)],
      ]),
    ).toEqual(["wait", "failed"]);
  });
  it("a page that failed to load fails at once", () => {
    expect(run([[1000, { loadFailed: true }]])).toEqual(["failed"]);
  });
});
