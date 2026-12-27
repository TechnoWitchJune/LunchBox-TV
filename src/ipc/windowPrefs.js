// ── Window preferences: fullscreen (Settings → Appearance) ──────────────────
// The app runs fullscreen by default (a TV / mini PC is the main target).
// The choice is per device and lives in userData/window-prefs.json, so the
// main process can open the window fullscreen straight away, before any
// renderer code runs (no windowed flash).
//
// LUNCHBOX_WINDOWED=1 forces a normal window for one run (development, the
// UI test driver) without changing the saved choice.

// Electron is looked up lazily so unit tests can hand in a stand-in
// (vi.mock doesn't reach a CommonJS require).
let electron = null;
const E = () => electron || require("electron");
const fs = require("fs");
const path = require("path");

const DEFAULTS = { fullscreen: true };
const prefsFile = () =>
  path.join(E().app.getPath("userData"), "window-prefs.json");

function readPrefs() {
  try {
    const raw = JSON.parse(fs.readFileSync(prefsFile(), "utf8"));
    return {
      ...DEFAULTS,
      ...(typeof raw?.fullscreen === "boolean"
        ? { fullscreen: raw.fullscreen }
        : {}),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function writePrefs(prefs) {
  try {
    fs.writeFileSync(prefsFile(), JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

const forcedWindowed = () => process.env.LUNCHBOX_WINDOWED === "1";

/** Should the window open fullscreen? (saved choice, unless forced off) */
function startFullscreen() {
  return !forcedWindowed() && readPrefs().fullscreen;
}

function register(getMainWindow) {
  const win = () => {
    const w = getMainWindow();
    return w && !w.isDestroyed() ? w : null;
  };
  const state = () => ({
    pref: readPrefs().fullscreen,
    active: !!win()?.isFullScreen(),
    forcedWindowed: forcedWindowed(),
  });

  const { ipcMain } = E();
  ipcMain.handle("window:get-fullscreen", () => state());

  // Save the choice and apply it now.
  ipcMain.handle("window:set-fullscreen", (_e, on) => {
    if (typeof on !== "boolean") return state();
    writePrefs({ ...readPrefs(), fullscreen: on });
    win()?.setFullScreen(on);
    return { ...state(), active: on };
  });
}

/** Tell the renderer when the window enters / leaves fullscreen (any way:
 *  the setting, F11, the OS's own controls). Call once per window. */
function attachWindow(w) {
  const push = () => {
    if (w.isDestroyed()) return;
    w.webContents.send("window:fullscreen-changed", {
      pref: readPrefs().fullscreen,
      active: w.isFullScreen(),
      forcedWindowed: forcedWindowed(),
    });
  };
  w.on("enter-full-screen", push);
  w.on("leave-full-screen", push);
}

/**
 * A video in a player webview left its own (HTML) fullscreen. Chromium may
 * take the window out of fullscreen with it; if the app is meant to be
 * fullscreen, put it back.
 */
function restoreAfterHtmlFullscreen(getMainWindow) {
  setTimeout(() => {
    const w = getMainWindow();
    if (!w || w.isDestroyed() || !startFullscreen()) return;
    if (!w.isFullScreen()) w.setFullScreen(true);
  }, 300);
}

module.exports = {
  register,
  attachWindow,
  startFullscreen,
  restoreAfterHtmlFullscreen,
  _test: {
    readPrefs,
    writePrefs,
    prefsFile,
    useElectron: (e) => (electron = e),
  },
};
