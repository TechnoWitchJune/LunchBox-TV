import { it, expect } from "vitest";
import { GAMEPAD_PLAYER_SCRIPT } from "./playerGamepadScript";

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
