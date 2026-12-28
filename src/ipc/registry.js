// FMHY registry in the main process (Phase 3 WP2): registry.db in userData,
// synced on a schedule (src/registry/sync.js), read by the renderer through
// the handlers below. Device-local and rebuildable: never synced, never
// backed up.

"use strict";

const path = require("path");
const { app, ipcMain, net } = require("electron");
const { openRegistry } = require("../registry/schema");
const store = require("../registry/store");
const sync = require("../registry/sync");
const health = require("../registry/health");

let db = null;
let timer = null;
let running = null;
const listeners = new Set();

const fetchImpl = (url, init) => net.fetch(url, init);

function getDb() {
  if (!db) db = openRegistry(path.join(app.getPath("userData"), "registry.db"));
  return db;
}

function status() {
  const d = getDb();
  let last = null;
  try {
    last = JSON.parse(store.getMeta(d, "last_result") || "null");
  } catch {}
  return {
    entries: d.prepare("SELECT COUNT(*) AS n FROM entries").get().n,
    unsafeDomains: d.prepare("SELECT COUNT(*) AS n FROM unsafe_domains").get()
      .n,
    // Stored in seconds; the renderer gets milliseconds (Date-ready).
    lastOk: Number(store.getMeta(d, "last_ok") || 0) * 1000 || null,
    lastAttempt: Number(store.getMeta(d, "last_attempt") || 0) * 1000 || null,
    syncing: !!running,
    last,
  };
}

async function runSync() {
  if (running) return running;
  running = (async () => {
    try {
      const r = await sync.syncOnce(getDb(), fetchImpl);
      console.log("[registry] sync", JSON.stringify(r));
      for (const fn of listeners) {
        try {
          fn(r);
        } catch {}
      }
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
  const s = sync.dueIn(getDb(), { atLaunch });
  timer = setTimeout(runSync, Math.max(1, s) * 1000);
  timer.unref?.();
}

/** Called once at app ready. */
function init() {
  try {
    schedule({ atLaunch: true });
  } catch (err) {
    console.warn("[registry] unavailable:", err?.message || err);
  }
}

/** Notified after every sync (e.g. to refresh the unsafe-domain block). */
function onSynced(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// In memory: checked on every frame navigation of the player.
let unsafeMap = null;
const loadUnsafe = () => {
  unsafeMap = new Map(
    getDb()
      .prepare("SELECT domain, reason FROM unsafe_domains")
      .all()
      .map((r) => [r.domain, r.reason]),
  );
};
listeners.add(() => {
  unsafeMap = null; // reload after a sync
});

/** { domain, reason } when `url`'s host is on FMHY's unsafe list. */
function unsafeFor(url) {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  try {
    if (!unsafeMap) loadUnsafe();
  } catch {
    return null;
  }
  const labels = host.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    const domain = labels.slice(i).join(".");
    if (unsafeMap.has(domain)) return { domain, reason: unsafeMap.get(domain) };
  }
  return null;
}

function register() {
  const safe =
    (fn) =>
    (_e, ...args) => {
      try {
        return fn(...args);
      } catch (err) {
        console.warn("[registry]", err?.message || err);
        return null;
      }
    };
  ipcMain.handle("registry-status", safe(status));
  ipcMain.handle("registry-sync-now", () => runSync());
  ipcMain.handle(
    "registry-headings",
    safe((sectionId = "video") => store.listHeadings(getDb(), sectionId)),
  );
  ipcMain.handle(
    "registry-entries",
    safe((headingId, opts) => store.listEntries(getDb(), headingId, opts)),
  );
  ipcMain.handle(
    "registry-search",
    safe((q, opts) => store.search(getDb(), q, opts)),
  );
  ipcMain.handle(
    "registry-changes",
    safe((opts) => store.recentChanges(getDb(), opts)),
  );
  ipcMain.handle("registry-unsafe", safe(unsafeFor));
  // Quick liveness of the sites about to be offered (Tier 5), cached 6 h.
  ipcMain.handle("registry-health", async (_e, ids) => {
    try {
      if (!Array.isArray(ids)) return {};
      return await health.healthFor(getDb(), ids.map(String), fetchImpl, {
        unsafeFor,
      });
    } catch (err) {
      console.warn("[registry] health", err?.message || err);
      return {};
    }
  });
}

module.exports = { init, register, runSync, onSynced, unsafeFor, status };
