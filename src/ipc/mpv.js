// ── mpv: the player (Phase 4) ─────────────────────────────────────────────────
// Every direct stream plays in mpv with the uosc interface. The app stays the
// brain: it starts mpv with our config directory (resources/mpv/config), talks
// to it over mpv's JSON IPC socket, forwards the controller, builds the menus
// (episodes, audio & subtitles, quality) as uosc menus, and gets the playback
// state back as events for progress, watched and Up Next.
//
// The renderer can only run the commands listed in COMMANDS, and only play
// URLs from the stream relay.

"use strict";

const { ipcMain, app } = require("electron");
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

// ── Finding mpv ───────────────────────────────────────────────────────────

const CANDIDATES = {
  darwin: [
    "/opt/homebrew/bin/mpv",
    "/usr/local/bin/mpv",
    "/Applications/mpv.app/Contents/MacOS/mpv",
  ],
  linux: ["/usr/bin/mpv", "/usr/local/bin/mpv", "/snap/bin/mpv"],
  win32: [
    "C:\\Program Files\\mpv\\mpv.exe",
    path.join(os.homedir(), "scoop", "apps", "mpv", "current", "mpv.exe"),
  ],
};

function resourcesDir() {
  // Packaged: extraResources lands next to app.asar. Dev: the repo.
  const packaged = process.resourcesPath
    ? path.join(process.resourcesPath, "mpv")
    : null;
  if (packaged && fs.existsSync(packaged)) return packaged;
  return path.join(__dirname, "..", "..", "resources", "mpv");
}

const configDir = () => path.join(resourcesDir(), "config");

function which(bin) {
  try {
    const r = spawnSync(
      process.platform === "win32" ? "where" : "which",
      [bin],
      {
        encoding: "utf8",
        timeout: 3000,
      },
    );
    if (r.status === 0) return r.stdout.trim().split(/\r?\n/)[0].trim() || null;
  } catch {}
  return null;
}

let found = null; // { path, version } | null, cached per custom path
let foundFor = undefined;

/** mpv to use: the path from Settings, a bundled copy, then PATH. */
function findMpv(customPath = "") {
  if (foundFor === customPath && found) return found;
  const list = [];
  if (customPath) list.push(customPath);
  const bundled = path.join(
    resourcesDir(),
    process.platform === "win32" ? "mpv.exe" : "bin/mpv",
  );
  list.push(bundled);
  const onPath = which("mpv");
  if (onPath) list.push(onPath);
  list.push(...(CANDIDATES[process.platform] || []));
  for (const p of list) {
    if (!p || !path.isAbsolute(p) || !fs.existsSync(p)) continue;
    try {
      const r = spawnSync(p, ["--version"], {
        encoding: "utf8",
        timeout: 5000,
      });
      const m = /mpv\s+v?([\w.-]+)/i.exec(r.stdout || "");
      if (r.status === 0 && m) {
        found = {
          path: p,
          version: m[1],
          gamepad: /input-gamepad|sdl2-gamepad/i.test(
            spawnSync(p, ["--list-options"], {
              encoding: "utf8",
              timeout: 5000,
            }).stdout || "",
          ),
        };
        foundFor = customPath;
        return found;
      }
    } catch {}
  }
  found = null;
  foundFor = customPath;
  return null;
}

// ── Pure helpers (unit-tested) ────────────────────────────────────────────

/** mpv's %len% escape: option values may contain commas (user agents). */
const optValue = (v) => {
  const s = String(v);
  return `%${Buffer.byteLength(s)}%${s}`;
};

/**
 * ffmetadata for the chapters-file option. `chapters`: [{ title, start, end? }]
 * in seconds; gaps between them become "Episode".
 */
function chaptersFile(chapters, durationS = null) {
  const list = (Array.isArray(chapters) ? chapters : [])
    .map((c) => ({
      title: String(c.title || "").replace(/[\r\n=;#\\]/g, " "),
      start: Number(c.start),
      end: Number(c.end),
    }))
    .filter((c) => Number.isFinite(c.start) && c.start >= 0)
    .sort((a, b) => a.start - b.start);
  if (!list.length) return null;
  const out = [];
  let at = 0;
  const push = (title, s, e) => {
    if (e != null && e <= s) return;
    out.push({ title, s, e });
  };
  for (const c of list) {
    if (c.start > at + 1) push("Episode", at, c.start);
    const end = Number.isFinite(c.end) && c.end > c.start ? c.end : null;
    push(c.title, c.start, end);
    at = end ?? c.start;
  }
  if (durationS == null || at < durationS - 1) push("Episode", at, durationS);
  const ms = (s) => Math.round(s * 1000);
  const lines = [";FFMETADATA1"];
  out.forEach((c, i) => {
    const next = out[i + 1];
    const end = c.e ?? next?.s ?? (durationS != null ? durationS : c.s + 1);
    lines.push(
      "[CHAPTER]",
      "TIMEBASE=1/1000",
      `START=${ms(c.s)}`,
      `END=${ms(end)}`,
      `title=${c.title}`,
    );
  });
  return lines.join("\n") + "\n";
}

const PROPS_SET = new Set([
  "pause",
  "volume",
  "mute",
  "aid",
  "sid",
  "secondary-sid",
  "sub-delay",
  "sub-scale",
  "sub-visibility",
  "fullscreen",
  "speed",
]);
const PROPS_ADD = new Set(["volume", "sub-delay", "sub-scale", "speed"]);
const CYCLE = new Set(["pause", "mute", "fullscreen", "sub-visibility"]);
const KEYS = new Set(["UP", "DOWN", "LEFT", "RIGHT", "ENTER", "ESC", "BS"]);
const UOSC_MSG = new Set([
  "open-menu",
  "update-menu",
  "close-menu",
  "flash-elements",
  "toggle-elements",
  "set",
]);
const UOSC_BIND = new Set([
  "toggle-ui",
  "flash-ui",
  "flash-timeline",
  "flash-top-bar",
  "flash-volume",
  "subtitles",
  "audio",
  "chapters",
  "menu-prev",
  "menu-next",
  "menu-activate",
  "menu-back",
]);
const SEEK_MODES = new Set([
  "relative",
  "absolute",
  "relative+exact",
  "absolute+exact",
]);
const str = (v, max = 20000) => typeof v === "string" && v.length <= max;
const num = (v) => typeof v === "number" && Number.isFinite(v);
const isWebUrl = (u) => {
  try {
    const p = new URL(u).protocol;
    return p === "https:" || p === "http:";
  } catch {
    return false;
  }
};

/** file:// URL of a subtitle subtitles.js saved in the temp folder → path. */
function tempSubtitlePath(u) {
  if (typeof u !== "string" || !u.startsWith("file://")) return null;
  try {
    const p = path.resolve(decodeURIComponent(new URL(u).pathname));
    const dir = fs.realpathSync(os.tmpdir());
    const real = fs.realpathSync(p);
    if (path.dirname(real) !== dir) return null;
    if (
      !/^lunchbox-tv_sub_[\w.\- ]+\.(srt|vtt|ass|ssa|sub)$/i.test(
        path.basename(real),
      )
    )
      return null;
    return real;
  } catch {
    return null;
  }
}

/** Is this command (an mpv argument list) one the renderer may run? */
function allowed(args, { isRelayUrl = () => false } = {}) {
  if (!Array.isArray(args) || !args.length || args.length > 6) return false;
  const [name, ...a] = args;
  switch (name) {
    case "seek":
      return (
        num(a[0]) && (a[1] == null || SEEK_MODES.has(a[1])) && a.length <= 2
      );
    case "set_property":
      return (
        a.length === 2 &&
        PROPS_SET.has(a[0]) &&
        (num(a[1]) ||
          typeof a[1] === "boolean" ||
          (str(a[1], 16) && /^(no|auto|yes|\d+)$/.test(a[1])))
      );
    case "add":
      return a.length === 2 && PROPS_ADD.has(a[0]) && num(a[1]);
    case "cycle":
      return a.length === 1 && CYCLE.has(a[0]);
    case "keypress":
      return a.length === 1 && KEYS.has(a[0]);
    case "script-message-to":
      return (
        a[0] === "uosc" && UOSC_MSG.has(a[1]) && a.slice(2).every((x) => str(x))
      );
    case "script-binding":
      return (
        a.length === 1 && /^uosc\//.test(a[0]) && UOSC_BIND.has(a[0].slice(5))
      );
    case "show-text":
      return str(a[0], 500) && (a[1] == null || num(a[1])) && a.length <= 2;
    case "sub-add":
      return (
        str(a[0], 4096) &&
        (isRelayUrl(a[0]) || isWebUrl(a[0])) &&
        (a[1] == null || ["select", "auto", "cached"].includes(a[1])) &&
        a.slice(2).every((x) => str(x, 200))
      );
    case "stop":
      return a.length === 0;
    default:
      return false;
  }
}

/** Command-line arguments for a new mpv. */
function spawnArgs({
  socket,
  config,
  fullscreen = true,
  bounds = null,
  hwdec = "auto-safe",
  gamepad = false,
  accent = "",
  scale = 0,
}) {
  const args = [
    `--input-ipc-server=${socket}`,
    `--config-dir=${config}`,
    "--config=yes",
    "--no-terminal",
    "--idle=yes",
    "--force-window=yes",
    "--keep-open=yes",
    "--ytdl=no",
    "--title=LunchBox TV",
    `--hwdec=${/^[a-z0-9-]+$/.test(hwdec) ? hwdec : "auto-safe"}`,
    // Segments named .jpg / .js / .html (disguised MPEG-TS) are fine.
    "--demuxer-lavf-o=extension_picky=0",
  ];
  // Only builds with SDL know this option (an unknown one stops mpv).
  if (gamepad) args.push("--input-gamepad=yes");
  if (fullscreen) args.push("--fullscreen=yes");
  else if (
    bounds &&
    [bounds.width, bounds.height, bounds.x, bounds.y].every(num)
  )
    args.push(
      `--geometry=${Math.round(bounds.width)}x${Math.round(bounds.height)}+${Math.round(bounds.x)}+${Math.round(bounds.y)}`,
    );
  const opts = [];
  if (/^#?[0-9a-f]{6}$/i.test(accent || ""))
    opts.push(`uosc-color=foreground=${accent.replace("#", "")}`);
  if (num(scale) && scale > 0) opts.push(`uosc-scale_fullscreen=${scale}`);
  if (opts.length) args.push(`--script-opts=${opts.join(",")}`);
  return args;
}

// ── JSON IPC client ───────────────────────────────────────────────────────

class MpvClient {
  constructor(sock) {
    this.sock = sock;
    this.rid = 0;
    this.pending = new Map();
    this.onEvent = () => {};
    let buf = "";
    sock.setEncoding("utf8");
    sock.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.request_id != null && this.pending.has(msg.request_id)) {
          const { resolve } = this.pending.get(msg.request_id);
          this.pending.delete(msg.request_id);
          resolve(msg);
        } else if (msg.event) {
          this.onEvent(msg);
        }
      }
    });
    const fail = () => {
      for (const { resolve } of this.pending.values())
        resolve({ error: "closed" });
      this.pending.clear();
    };
    sock.on("close", fail);
    sock.on("error", fail);
  }

  command(...args) {
    const request_id = ++this.rid;
    return new Promise((resolve) => {
      this.pending.set(request_id, { resolve });
      try {
        this.sock.write(JSON.stringify({ command: args, request_id }) + "\n");
      } catch {
        this.pending.delete(request_id);
        resolve({ error: "closed" });
      }
      setTimeout(() => {
        if (this.pending.delete(request_id)) resolve({ error: "timeout" });
      }, 5000);
    });
  }

  close() {
    try {
      this.sock.destroy();
    } catch {}
  }
}

// ── The running mpv ───────────────────────────────────────────────────────

const OBSERVED = [
  "time-pos",
  "duration",
  "pause",
  "eof-reached",
  "idle-active",
  "track-list",
  "volume",
  "mute",
  "chapter",
  "fullscreen",
  "paused-for-cache",
  "user-data/uosc/menu/type",
];
const TIME_EVENT_MS = 250;

let proc = null;
let client = null;
let starting = null;
let socketPath = null;
let send = () => {};
let getWin = () => null;
let relayBase = () => "";
let lastTimeSent = 0;
let chaptersPath = null;
let mpvReadsPad = false; // mpv reads the controller itself (SDL builds)

function newSocketPath() {
  const id = `${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  return process.platform === "win32"
    ? `\\\\.\\pipe\\lbx-mpv-${id}`
    : path.join("/tmp", `lbx-mpv-${id}.sock`);
}

function connect(p, tries = 60) {
  return new Promise((resolve, reject) => {
    const attempt = (n) => {
      const s = net.createConnection(p);
      s.once("connect", () => resolve(s));
      s.once("error", () => {
        s.destroy();
        if (n <= 0 || !proc) return reject(new Error("mpv IPC not reachable"));
        setTimeout(() => attempt(n - 1), 100);
      });
    };
    attempt(tries);
  });
}

function onMpvEvent(msg) {
  if (msg.event === "property-change") {
    if (msg.name === "time-pos") {
      const now = Date.now();
      if (now - lastTimeSent < TIME_EVENT_MS) return;
      lastTimeSent = now;
    }
    send({ type: "property", name: msg.name, value: msg.data ?? null });
  } else if (msg.event === "client-message") {
    const args = (msg.args || []).filter((a) => typeof a === "string");
    if (args[0]?.startsWith("lbx-")) send({ type: "message", args });
  } else if (msg.event === "end-file") {
    send({
      type: "end-file",
      reason: msg.reason || "",
      error: msg.file_error || null,
    });
  } else if (msg.event === "file-loaded") {
    send({ type: "file-loaded" });
  }
}

function setThrottling(on) {
  // While mpv is in front the app window is covered: keep its page
  // "visible" and its timers running, so the controller keeps working.
  const w = getWin();
  if (w && !w.isDestroyed()) {
    try {
      w.webContents.setBackgroundThrottling(on);
    } catch {}
  }
}

async function ensureMpv(opts) {
  if (client && proc) return client;
  if (starting) return starting;
  starting = (async () => {
    const mpv = findMpv(opts.mpvPath || "");
    if (!mpv) throw new Error("mpv not found");
    mpvReadsPad = !!opts.mpvGamepad && mpv.gamepad;
    socketPath = newSocketPath();
    const win = getWin();
    const fullscreen = win
      ? win.isFullScreen() || win.isSimpleFullScreen?.()
      : true;
    const args = spawnArgs({
      socket: socketPath,
      config: configDir(),
      fullscreen,
      bounds: win ? win.getBounds() : null,
      hwdec: opts.hwdec,
      gamepad: mpvReadsPad,
      accent: opts.accent,
      scale: opts.scale,
    });
    // UI test runs (tools/drive.mjs) keep mpv quiet.
    if (process.env.LBX_MPV_TEST_MUTE === "1") args.push("--mute=yes");
    const child = spawn(mpv.path, args, { stdio: "ignore", detached: false });
    proc = child;
    child.once("exit", (code) => {
      if (proc !== child) return;
      proc = null;
      client?.close();
      client = null;
      setThrottling(true);
      cleanup();
      send({ type: "exit", code });
      const w = getWin();
      if (w && !w.isDestroyed()) {
        if (process.platform === "darwin") app.focus({ steal: true });
        w.focus();
      }
    });
    child.once("error", () => {});
    const sock = await connect(socketPath);
    const c = new MpvClient(sock);
    c.onEvent = onMpvEvent;
    OBSERVED.forEach((name, i) => c.command("observe_property", i + 1, name));
    client = c;
    setThrottling(false);
    return c;
  })();
  try {
    return await starting;
  } catch (e) {
    try {
      proc?.kill();
    } catch {}
    proc = null;
    throw e;
  } finally {
    starting = null;
  }
}

function cleanup() {
  if (socketPath && process.platform !== "win32") {
    try {
      fs.rmSync(socketPath, { force: true });
    } catch {}
  }
  if (chaptersPath) {
    try {
      fs.rmSync(chaptersPath, { force: true });
    } catch {}
    chaptersPath = null;
  }
}

/**
 * Play a relayed stream.
 * @param o.url        relay URL (streamRelay.open)
 * @param o.start      seconds
 * @param o.title      shown in uosc's top bar
 * @param o.chapters   [{ title, start, end? }] (AniSkip intro / credits)
 * @param o.subtitles  [{ url, lang, title }] added after load
 */
async function play(o = {}) {
  const base = relayBase();
  if (typeof o.url !== "string" || !base || !o.url.startsWith(base))
    throw new Error("not a relay URL");
  const c = await ensureMpv(o);
  const file = [];
  const start = Number(o.start);
  if (Number.isFinite(start) && start > 0)
    file.push(`start=${start.toFixed(1)}`);
  if (typeof o.title === "string" && o.title)
    file.push(`force-media-title=${optValue(o.title.slice(0, 200))}`);
  const meta = chaptersFile(o.chapters, Number(o.durationS) || null);
  if (meta) {
    if (chaptersPath) fs.rmSync(chaptersPath, { force: true });
    chaptersPath = path.join(
      os.tmpdir(),
      `lbx-chapters-${crypto.randomBytes(4).toString("hex")}.txt`,
    );
    fs.writeFileSync(chaptersPath, meta);
    file.push(`chapters-file=${optValue(chaptersPath)}`);
  }
  const r = await c.command("loadfile", o.url, "replace", -1, file.join(","));
  if (r.error !== "success") throw new Error(`loadfile: ${r.error}`);
  await c.command("set_property", "pause", false);
  for (const s of (o.subtitles || []).slice(0, 12)) {
    if (!s || !(isWebUrl(s.url) || s.url?.startsWith(base))) continue;
    c.command(
      "sub-add",
      s.url,
      "auto",
      String(s.title || s.lang || "").slice(0, 80),
      String(s.lang || "").slice(0, 16),
    );
  }
  return { ok: true, mpvPad: mpvReadsPad };
}

async function stop() {
  const c = client;
  const p = proc;
  if (!p) return;
  if (c) await c.command("quit");
  setTimeout(() => {
    if (proc === p) p.kill();
  }, 2000);
}

function register(getMainWindow, { relayUrlBase }) {
  getWin = getMainWindow;
  relayBase = relayUrlBase;
  send = (ev) => {
    const w = getMainWindow();
    if (w && !w.isDestroyed()) w.webContents.send("mpv-event", ev);
  };

  ipcMain.handle("mpv-available", (_, customPath) => {
    const f = findMpv(typeof customPath === "string" ? customPath : "");
    return f ? { ok: true, ...f } : { ok: false };
  });
  ipcMain.handle("mpv-play", async (_, o) => {
    try {
      return await play(o || {});
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });
  ipcMain.handle("mpv-command", async (_, args) => {
    if (!client) return { ok: false, error: "not running" };
    // A subtitle the app downloaded (subtitles.js, SubDL): a temp file.
    if (Array.isArray(args) && args[0] === "sub-add") {
      const local = tempSubtitlePath(args[1]);
      if (local) {
        const r = await client.command(
          "sub-add",
          local,
          ...args
            .slice(2)
            .filter((x) => typeof x === "string")
            .slice(0, 3),
        );
        return { ok: r.error === "success", error: r.error };
      }
    }
    if (!allowed(args, { isRelayUrl: (u) => u.startsWith(relayBase()) }))
      return { ok: false, error: "not allowed" };
    const r = await client.command(...args);
    return { ok: r.error === "success", error: r.error, data: r.data };
  });
  ipcMain.handle("mpv-get", async (_, name) => {
    if (!client || !OBSERVED.includes(name)) return null;
    const r = await client.command("get_property", name);
    return r.error === "success" ? r.data : null;
  });
  ipcMain.handle("mpv-stop", () => stop());
  ipcMain.handle("mpv-running", () => !!proc);

  // Controller diagnostics while mpv is in front: what the pad really sends
  // (raw layout, ids) goes to <tmp>/lunchbox-tv-pad.log, fresh per mpv run.
  ipcMain.on("mpv-pad-log", (_, line, fresh) => {
    try {
      const f = path.join(os.tmpdir(), "lunchbox-tv-pad.log");
      const text = `${new Date().toISOString()} ${String(line).slice(0, 600)}\n`;
      if (fresh) fs.writeFileSync(f, text);
      else if (!fs.existsSync(f) || fs.statSync(f).size < 2_000_000)
        fs.appendFileSync(f, text);
    } catch {}
  });

  app.on("before-quit", () => {
    try {
      proc?.kill();
    } catch {}
    cleanup();
  });
}

module.exports = {
  register,
  findMpv,
  // tests
  _chaptersFile: chaptersFile,
  _allowed: allowed,
  _spawnArgs: spawnArgs,
  _optValue: optValue,
  MpvClient,
};
