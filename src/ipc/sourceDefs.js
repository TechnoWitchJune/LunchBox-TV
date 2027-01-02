// ── Source definitions in the main process (Phase 4 WP1) ──────────────────────
// Wires sourceDefsStore.js to Electron: userData/source-defs, net.fetch, the
// 12 h schedule, IPC for the renderer and Settings, and the host lists the
// main process itself needs (popup stubs, site tweaks).

"use strict";

const path = require("path");
const { app, ipcMain, net, BrowserWindow } = require("electron");
const brand = require("../brand.json");
const builtIn = require("../../sources/sources.json");
const { createSourceDefs, remoteUrls } = require("./sourceDefsStore");

// Keys that may sign the bundle; none = remote updates off.
const PUBLIC_KEYS = require("./sourceKeys");

let defs = null;
let timer = null;
let running = null;
const listeners = new Set();

function get() {
  if (!defs) {
    defs = createSourceDefs({
      dir: path.join(app.getPath("userData"), "source-defs"),
      builtIn,
      publicKeys: PUBLIC_KEYS,
      urls: remoteUrls(brand.repo),
      fetchImpl: (url, init) => net.fetch(url, init),
    });
  }
  return defs;
}

let cached = null;
const effective = () => (cached ??= get().effective());

function changed() {
  cached = null;
  const bundle = effective();
  for (const w of BrowserWindow.getAllWindows()) {
    try {
      w.webContents.send("source-defs-changed", bundle);
    } catch {}
  }
  for (const fn of listeners) {
    try {
      fn(bundle);
    } catch {}
  }
}

async function runSync() {
  if (running) return running;
  running = (async () => {
    try {
      const r = await get().syncOnce();
      if (r.status !== "disabled")
        console.log("[source-defs] sync", JSON.stringify(r));
      if (r.status === "updated") changed();
      return r;
    } finally {
      running = null;
      schedule();
    }
  })();
  return running;
}

function schedule({ atLaunch = false } = {}) {
  clearTimeout(timer);
  if (!PUBLIC_KEYS.length) return;
  const s = get().dueIn({ atLaunch });
  timer = setTimeout(runSync, Math.max(1, s) * 1000);
  timer.unref?.();
}

const hostOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

/** Hosts whose pages get a hidden stub window for window.open(). */
function popupStubHosts() {
  const out = new Set();
  for (const s of effective().sources) {
    const hosts = s.embed.popup_stub_hosts;
    if (!hosts.length) continue;
    hosts.forEach((h) => out.add(h));
    const own = hostOf(s.base_url); // follows a rotated / hand-set domain
    if (own) out.add(own);
  }
  return [...out];
}

/** The host a source currently lives on (site tweaks follow it). */
function hostFor(sourceId) {
  const s = effective().sources.find((x) => x.id === sourceId);
  return s ? hostOf(s.base_url) : null;
}

function status() {
  return { ...get().status(), syncing: !!running };
}

/** Called once at app ready. */
function init() {
  try {
    schedule({ atLaunch: true });
  } catch (err) {
    console.warn("[source-defs] unavailable:", err?.message || err);
  }
}

function register() {
  // Read synchronously by preload so the first render already has it.
  ipcMain.on("source-defs-initial", (event) => {
    try {
      event.returnValue = effective();
    } catch (err) {
      console.warn("[source-defs]", err?.message || err);
      event.returnValue = null;
    }
  });
  ipcMain.handle("source-defs-status", () => status());
  ipcMain.handle("source-defs-update-now", async () => {
    await runSync();
    return status();
  });
  ipcMain.handle("source-defs-set-domain", (_e, id, url) => {
    try {
      get().setDomain(String(id), url ? String(url) : null);
    } catch (err) {
      return { ...status(), error: String(err?.message || err) };
    }
    changed();
    return status();
  });
}

const onChanged = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

module.exports = {
  init,
  register,
  runSync,
  onChanged,
  popupStubHosts,
  hostFor,
  PUBLIC_KEYS,
};
