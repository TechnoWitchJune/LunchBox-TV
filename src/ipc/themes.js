// ── IPC: user themes + background images (§10.3) ─────────────────────────────
// Themes are JSON files in userData/themes; the renderer parses and validates
// them (utils/themeSchema.js, never eval'd). Background images live in
// userData/backgrounds and are only ever read from there: a name with a path
// in it, or one that resolves outside the folder, is refused. The renderer
// gets the bytes and makes a blob: URL, so a theme can't point at a remote
// URL (a tracking pixel) or at any other file on disk.
//
// Both folders are watched; any change sends "themes:changed" (hot reload).

const { app, ipcMain, dialog, shell } = require("electron");
const path = require("path");
const fs = require("fs");

const MAX_THEME_BYTES = 64 * 1024;
const MAX_THEMES = 100;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const IMAGE_RE = /^[A-Za-z0-9_][A-Za-z0-9 _.-]{0,99}\.(jpe?g|png|webp|avif)$/i;
const MIME = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
};

const themesDir = () => path.join(app.getPath("userData"), "themes");
const backgroundsDir = () => path.join(app.getPath("userData"), "backgrounds");

function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* reported by the caller's read */
  }
  return dir;
}

/** A file inside `dir` named `name`, or null if the name isn't allowed. */
function inside(dir, name, re) {
  if (typeof name !== "string" || !re.test(name) || name.includes(".."))
    return null;
  const full = path.resolve(dir, name);
  return path.dirname(full) === path.resolve(dir) ? full : null;
}

function listThemes() {
  const dir = ensureDir(themesDir());
  let names = [];
  try {
    names = fs
      .readdirSync(dir)
      .filter((n) => /^[^.].*\.json$/i.test(n))
      .sort((a, b) => a.localeCompare(b))
      .slice(0, MAX_THEMES);
  } catch {
    return [];
  }
  return names.map((file) => {
    const full = path.join(dir, file);
    try {
      const st = fs.statSync(full);
      if (!st.isFile()) return { file, text: null, error: "Not a file" };
      if (st.size > MAX_THEME_BYTES)
        return { file, text: null, error: "File is too large (64 KB)" };
      return { file, text: fs.readFileSync(full, "utf8") };
    } catch (e) {
      return { file, text: null, error: e.message };
    }
  });
}

/** Copy a picked image into the backgrounds folder under a safe name. */
function importBackground(src) {
  const ext = path.extname(src).slice(1).toLowerCase();
  if (!MIME[ext]) throw new Error("Not a supported image");
  if (fs.statSync(src).size > MAX_IMAGE_BYTES)
    throw new Error("Image is too large (25 MB)");
  const dir = ensureDir(backgroundsDir());
  const base =
    path
      .basename(src, path.extname(src))
      .replace(/[^A-Za-z0-9 _.-]/g, "")
      .replace(/^[^A-Za-z0-9_]+/, "")
      .replace(/\.+/g, ".")
      .slice(0, 80) || "background";
  let name = `${base}.${ext}`;
  for (let i = 2; fs.existsSync(path.join(dir, name)); i++)
    name = `${base}-${i}.${ext}`;
  fs.copyFileSync(src, path.join(dir, name));
  return name;
}

// The window's background colour before the renderer paints: the theme's
// --bg, remembered from the last run (userData/window-bg.json).
const DEFAULT_WINDOW_BG = "#0a0a0a";
const windowBgFile = () => path.join(app.getPath("userData"), "window-bg.json");
const HEX_RE = /^#[0-9a-f]{6}$/i;

function windowBackground() {
  try {
    const { bg } = JSON.parse(fs.readFileSync(windowBgFile(), "utf8"));
    return HEX_RE.test(bg) ? bg : DEFAULT_WINDOW_BG;
  } catch {
    return DEFAULT_WINDOW_BG;
  }
}

let watchers = [];
let timer = null;
function watch(getMainWindow) {
  const fire = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const win = getMainWindow();
      if (win && !win.isDestroyed()) win.webContents.send("themes:changed");
    }, 250);
  };
  for (const dir of [themesDir(), backgroundsDir()]) {
    try {
      watchers.push(fs.watch(ensureDir(dir), fire));
    } catch {
      /* no watching on this filesystem; Settings still lists on open */
    }
  }
}

function register(getMainWindow) {
  ipcMain.handle("themes:list", () => listThemes());
  ipcMain.handle("themes:open-folder", () =>
    shell.openPath(ensureDir(themesDir())),
  );
  ipcMain.handle("backgrounds:choose", async () => {
    const win = getMainWindow();
    const r = await dialog.showOpenDialog(win, {
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: Object.keys(MIME) }],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    try {
      return { ok: true, name: importBackground(r.filePaths[0]) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });
  ipcMain.handle("backgrounds:read", (_e, name) => {
    const full = inside(backgroundsDir(), name, IMAGE_RE);
    if (!full) return { ok: false, error: "Not a background file name" };
    try {
      const st = fs.statSync(full);
      if (!st.isFile() || st.size > MAX_IMAGE_BYTES)
        return { ok: false, error: "Missing or too large" };
      const ext = path.extname(full).slice(1).toLowerCase();
      return { ok: true, mime: MIME[ext], data: fs.readFileSync(full) };
    } catch (e) {
      return {
        ok: false,
        error: e.code === "ENOENT" ? "File not found" : e.message,
      };
    }
  });
  ipcMain.handle("window:set-background", (_e, hex) => {
    if (typeof hex !== "string" || !HEX_RE.test(hex)) return false;
    const win = getMainWindow();
    if (win && !win.isDestroyed()) win.setBackgroundColor(hex);
    if (hex !== windowBackground()) {
      try {
        fs.writeFileSync(windowBgFile(), JSON.stringify({ bg: hex }));
      } catch {
        /* next launch uses the default */
      }
    }
    return true;
  });
  // Flags for the renderer, read once at startup (sync).
  ipcMain.on("app-flags", (e) => {
    e.returnValue = { noSplash: process.env.LUNCHBOX_NO_SPLASH === "1" };
  });
  app.whenReady().then(() => watch(getMainWindow));
  app.on("will-quit", () => {
    for (const w of watchers) w.close();
    watchers = [];
  });
}

module.exports = { register, windowBackground, _test: { inside, IMAGE_RE } };
