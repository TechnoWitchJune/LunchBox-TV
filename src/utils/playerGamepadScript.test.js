import { it, expect } from "vitest";
import { GAMEPAD_PLAYER_SCRIPT, gamepadPollJs } from "./playerGamepadScript";

it("the injected player script embeds the shared input core and parses", () => {
  expect(GAMEPAD_PLAYER_SCRIPT).toContain("function createPadReader");
  expect(GAMEPAD_PLAYER_SCRIPT).not.toMatch(/DEADZONE\s*=\s*0\.45/);
  expect(() => new Function(GAMEPAD_PLAYER_SCRIPT)).not.toThrow();
});

it("drives play/pause, seek and the B exit flag through the core", () => {
  let pads = [];
  const frames = [];
  const video = {
    paused: true,
    currentTime: 50,
    duration: 100,
    volume: 0.5,
    play() {
      this.paused = false;
    },
    pause() {
      this.paused = true;
    },
  };
  const win = {};
  const doc = {
    visibilityState: "visible",
    hasFocus: () => true,
    querySelector: (s) => (s === "video" ? video : null),
    createElement: () => ({ style: {}, parentNode: null }),
    documentElement: { appendChild: () => {} },
    fullscreenElement: null,
  };
  const run = new Function(
    "window",
    "document",
    "navigator",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "performance",
    "setTimeout",
    "clearTimeout",
    GAMEPAD_PLAYER_SCRIPT,
  );
  let t = 0;
  run(
    win,
    doc,
    { getGamepads: () => pads },
    (f) => frames.push(f),
    () => {},
    { now: () => t },
    () => 0,
    () => {},
  );
  const pad = (buttons, x = 0) => [
    {
      index: 0,
      connected: true,
      axes: [x, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({
        pressed: buttons.includes(i),
        value: 0,
      })),
    },
  ];
  const frame = () => {
    t += 16;
    frames.shift()();
  };
  pads = pad([]);
  frame();
  pads = pad([0]);
  frame();
  expect(video.paused).toBe(false); // A → play
  pads = pad([]);
  frame();
  pads = pad([], 0.9);
  frame();
  expect(video.currentTime).toBe(60); // stick right → +10 s
  pads = pad([1]);
  frame();
  expect(win.__gamepadExitRequested).toBe(true); // B → leave the player
});

// A guest frame running the script: `video` null = a nested player's top
// frame; `focused` = the guest's own document.hasFocus().
function guest({ video = null, focused = true } = {}) {
  let pads = [];
  const frames = [];
  const win = {};
  const doc = {
    visibilityState: "visible",
    hasFocus: () => focused,
    querySelector: (s) => (s === "video" ? video : null),
    createElement: () => ({ style: {}, parentNode: null }),
    documentElement: { appendChild: () => {} },
    fullscreenElement: null,
  };
  let t = 0;
  new Function(
    "window",
    "document",
    "navigator",
    "requestAnimationFrame",
    "cancelAnimationFrame",
    "performance",
    "setTimeout",
    "clearTimeout",
    GAMEPAD_PLAYER_SCRIPT,
  )(
    win,
    doc,
    { getGamepads: () => pads },
    (f) => frames.push(f),
    () => {},
    { now: () => t },
    () => 0,
    () => {},
  );
  const press = (b) => {
    // An idle frame first: a button already down when focus returns (or a
    // pad first appears) counts as held, not pressed.
    for (const down of [false, true, false]) {
      pads = [
        {
          index: 0,
          connected: true,
          axes: [0, 0],
          buttons: Array.from({ length: 17 }, (_, i) => ({
            pressed: down && i === b,
            value: 0,
          })),
        },
      ];
      t += 16;
      frames.shift()();
    }
  };
  // The host's poll, run in this frame.
  const poll = (appFocused) =>
    new Function("window", `return ${gamepadPollJs(appFocused)}`)(win);
  return { win, press, poll };
}
const video = () => ({
  paused: true,
  currentTime: 50,
  duration: 100,
  volume: 0.5,
  play() {
    this.paused = false;
  },
  pause() {
    this.paused = true;
  },
});

it("works when the app page has focus, not the player (Play pressed with A)", () => {
  const v = video();
  const g = guest({ video: v, focused: false });
  g.press(0);
  expect(v.paused).toBe(true); // nobody said the app is focused yet
  g.poll(true);
  g.press(0);
  expect(v.paused).toBe(false);
  g.poll(false); // you went to another app
  g.press(0);
  expect(v.paused).toBe(false);
});

it("a nested player: actions are queued for the host, B still exits", () => {
  const g = guest({ video: null });
  g.press(0); // A
  g.press(5); // RB
  expect(g.poll(true)).toEqual({
    exit: false,
    queue: [
      { a: "toggle", v: undefined },
      { a: "seek", v: 30 },
    ],
  });
  expect(g.poll(true).queue).toEqual([]); // taken once
  g.press(1);
  expect(g.poll(true)).toEqual({ exit: true, queue: [] });
  expect(g.poll(true).exit).toBe(false); // reset after it's read
});

it("videoActionJs runs the action on the frame's video, or reports none", async () => {
  const { videoActionJs } = await import("../ipc/videoActions.js");
  const run = (js, v) => {
    const doc = {
      querySelector: () => v,
      createElement: () => ({ style: {} }),
      documentElement: { appendChild: () => {} },
    };
    return new Function(
      "window",
      "document",
      "setTimeout",
      "clearTimeout",
      `return ${js}`,
    )(
      {},
      doc,
      () => 0,
      () => {},
    );
  };
  const v = video();
  expect(run(videoActionJs("toggle"), v)).toBe(true);
  expect(v.paused).toBe(false);
  run(videoActionJs("seek", -10), v);
  expect(v.currentTime).toBe(40);
  run(videoActionJs("volume", 0.1), v);
  expect(v.volume).toBeCloseTo(0.6);
  expect(run(videoActionJs("toggle"), null)).toBe(false);
  expect(run(videoActionJs("rm -rf", 1), v)).toBe(false);
  // Guest-supplied values stay data: a string literal and a number.
  globalThis.evil = () => {
    throw new Error("ran guest code");
  };
  expect(run(videoActionJs('x"); evil(); ("', "1;evil()"), v)).toBe(false);
  delete globalThis.evil;
});
