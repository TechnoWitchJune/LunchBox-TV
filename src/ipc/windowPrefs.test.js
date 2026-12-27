import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lbtv-winprefs-"));
const handlers = {};
const prefs = await import("./windowPrefs.js");
prefs._test.useElectron({
  app: { getPath: () => dir },
  ipcMain: { handle: (name, fn) => (handlers[name] = fn) },
});
const file = path.join(dir, "window-prefs.json");

describe("fullscreen preference", () => {
  beforeEach(() => fs.rmSync(file, { force: true }));
  afterEach(() => delete process.env.LUNCHBOX_WINDOWED);

  it("is on by default (no file, bad file)", () => {
    expect(prefs.startFullscreen()).toBe(true);
    fs.writeFileSync(file, "{ nope");
    expect(prefs.startFullscreen()).toBe(true);
    fs.writeFileSync(file, JSON.stringify({ fullscreen: "yes" }));
    expect(prefs.startFullscreen()).toBe(true);
  });

  it("remembers off", () => {
    fs.writeFileSync(file, JSON.stringify({ fullscreen: false }));
    expect(prefs.startFullscreen()).toBe(false);
  });

  it("LUNCHBOX_WINDOWED=1 forces a window without changing the choice", () => {
    process.env.LUNCHBOX_WINDOWED = "1";
    expect(prefs.startFullscreen()).toBe(false);
    expect(prefs._test.readPrefs().fullscreen).toBe(true);
  });

  it("the IPC saves the choice and applies it to the window", async () => {
    const win = {
      isDestroyed: () => false,
      isFullScreen: vi.fn(() => false),
      setFullScreen: vi.fn(),
    };
    prefs.register(() => win);
    const r = await handlers["window:set-fullscreen"]({}, false);
    expect(win.setFullScreen).toHaveBeenCalledWith(false);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({
      fullscreen: false,
    });
    expect(r).toMatchObject({ pref: false, active: false });
    // Anything but a boolean is ignored
    await handlers["window:set-fullscreen"]({}, "true");
    expect(win.setFullScreen).toHaveBeenCalledTimes(1);
    expect(await handlers["window:get-fullscreen"]()).toMatchObject({
      pref: false,
    });
  });
});
