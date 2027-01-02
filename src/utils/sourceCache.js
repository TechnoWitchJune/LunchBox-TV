// ── Remembered sources (Phase 4 S2a) ──────────────────────────────────────────
// Per show (and per account: every profile shares it), how each source did:
// successes, weighted failures and its time to a stream. The best source is
// tried first next time; the others follow by how they did here, then by how
// they do overall (harvest stats), then the base order.
//
// - Best = most reliable ((ok+1)/(ok+fail+2)); within 0.10 of each other, the
//   faster one.
// - No expiry. A source is only overtaken by one that does better (and old
//   results count for less once there are many).
// - Stored in library.db (source_cache, synced like the library); this module
//   keeps a copy in memory so the search can read it synchronously.
//
// Keys: "movie:<id>" / "tv:<id>", "|dub" appended for dubbed anime (the
// sources' dubbed pages are different pages).

import { storage, STORAGE_KEYS } from "./storage";

/** Ratings within this of each other count as equally reliable. */
export const RELIABLE_EPSILON = 0.1;
/** Weight of a failure that may not be the source's fault (429, timeout). */
export const TRANSIENT_WEIGHT = 0.5;
/** Once a source has this many results for a show, they're halved. */
const HALVE_AT = 20;

let board = {}; // { [key]: { [sourceId]: { ok, fail, ms } } }
let backend = null; // { list(), save(key, stats), forget() }
let readyPromise = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());

/** The board key for a show: dubbed anime is kept apart. */
export function boardKeyFor(titleKey, dubbedAnime = false) {
  if (!titleKey) return null;
  return dubbedAnime ? `${titleKey}|dub` : titleKey;
}
/** Is the player's runKey (`${chainKey}|${dubMode}`) the dub? */
export const isDubRun = (runKey) => String(runKey || "").endsWith("|dub");

export const rate = (s) =>
  ((s?.ok || 0) + 1) / ((s?.ok || 0) + (s?.fail || 0) + 2);

/** Heights above this count as this (what a 1080p screen shows). */
export const HEIGHT_CAP = 1080;
const shownHeight = (s) =>
  s?.ok > 0 && s.height > 0 ? Math.min(s.height, HEIGHT_CAP) : null;

/**
 * Compare two sources' stats for one show: negative = `a` first, 0 = no
 * preference (fall through to the next rule). Most reliable first; within
 * RELIABLE_EPSILON, the higher picture (capped at HEIGHT_CAP), then the
 * faster.
 */
export function compareBoard(a, b) {
  const d = rate(b) - rate(a);
  if (Math.abs(d) > RELIABLE_EPSILON + 1e-9) return d;
  const ha = shownHeight(a);
  const hb = shownHeight(b);
  if (ha != null && hb != null && ha !== hb) return hb - ha;
  const ta = a?.ok > 0 && a.ms != null ? a.ms : null;
  const tb = b?.ok > 0 && b.ms != null ? b.ms : null;
  if (ta != null && tb != null && ta !== tb) return ta - tb;
  if (ta != null && tb == null) return -1;
  if (tb != null && ta == null) return 1;
  return Math.abs(d) > 1e-9 ? d : 0;
}

/** Ids on `stats` ordered best first. */
export const rankBoard = (stats = {}) =>
  Object.keys(stats).sort((a, b) => compareBoard(stats[a], stats[b]));

/**
 * Fold one result into a source's stats.
 * @param r { ok: boolean, weight?: number (failures), ms?: number,
 *            height?: number (the stream's best, p) }
 */
export function foldResult(s, r) {
  const out = { ok: 0, fail: 0, ms: null, ...(s || {}) };
  if (r.ok) {
    out.ok += 1;
    if (Number.isFinite(r.ms))
      out.ms =
        out.ms == null
          ? Math.round(r.ms)
          : Math.round(out.ms * 0.7 + r.ms * 0.3);
    if (r.height > 0) out.height = Math.round(r.height);
  } else {
    out.fail += r.weight ?? 1;
  }
  if (out.ok + out.fail > HALVE_AT) {
    out.ok /= 2;
    out.fail /= 2;
  }
  out.ok = Math.round(out.ok * 100) / 100;
  out.fail = Math.round(out.fail * 100) / 100;
  return out;
}

// ── The in-memory copy ───────────────────────────────────────────────────

export const getBoard = (key) => (key && board[key] ? { ...board[key] } : {});

/** The source to try first for `key` (one that has played it), or null. */
export function bestSource(key, allowed = null) {
  const stats = getBoard(key);
  const ids = rankBoard(stats).filter(
    (id) => stats[id].ok > 0 && (!allowed || allowed.includes(id)),
  );
  return ids[0] || null;
}

/**
 * Record a search's results for `key`.
 * @param results [{ id, ok, weight?, ms? }]
 */
export function recordResults(key, results) {
  if (!key || !results?.length) return;
  const cur = { ...(board[key] || {}) };
  const changed = {};
  for (const r of results) {
    if (!r?.id) continue;
    cur[r.id] = foldResult(cur[r.id], r);
    changed[r.id] = cur[r.id];
  }
  board = { ...board, [key]: cur };
  backend?.save(key, changed);
  notify();
}

/** Forget every remembered source (Settings › Player). */
export async function forgetSourceCache() {
  board = {};
  notify();
  await backend?.forget();
}

export const onSourceCache = (fn) => (
  listeners.add(fn),
  () => listeners.delete(fn)
);
export const sourceCacheSize = () => Object.keys(board).length;

// ── Loading, and the old caches ──────────────────────────────────────────

const LEGACY_KEY = /^(movie|tv):\d+$/;

/**
 * The caches this replaces: harvestMemory ({ titleKey: sourceId }, our
 * player's last winner) and the chain's "chain:<titleKey>" entries in
 * sourceFailoverCache (the embed player's last winner). Each counts as one
 * success. Returns { [key]: { [id]: stats } } and removes them.
 */
export function takeLegacy() {
  const out = {};
  const add = (key, id) => {
    if (!LEGACY_KEY.test(key) || typeof id !== "string" || !id) return;
    out[key] ||= {};
    if (!out[key][id]) out[key][id] = foldResult(null, { ok: true });
  };
  const memory = storage.get(STORAGE_KEYS.HARVEST_MEMORY);
  if (memory && typeof memory === "object")
    for (const [k, id] of Object.entries(memory)) add(k, id);
  const failover = storage.get(STORAGE_KEYS.SOURCE_FAILOVER_CACHE);
  if (failover && typeof failover === "object") {
    let left = false;
    for (const [k, v] of Object.entries(failover)) {
      if (k.startsWith("chain:")) {
        add(k.slice(6), v?.sourceId);
        delete failover[k];
      } else left = true;
    }
    // What's left is the embed player's HiAnime skip (per episode).
    if (left) storage.set(STORAGE_KEYS.SOURCE_FAILOVER_CACHE, failover);
    else storage.remove(STORAGE_KEYS.SOURCE_FAILOVER_CACHE);
  }
  storage.remove(STORAGE_KEYS.HARVEST_MEMORY);
  return out;
}

const electronBackend = () => {
  const lib = typeof window !== "undefined" ? window.electron?.library : null;
  if (!lib?.call) return null;
  return {
    list: () => lib.call("listSourceStats"),
    save: (key, stats) =>
      lib.call("saveSourceStats", key, stats).catch(() => {}),
    forget: () => lib.call("forgetSourceStats").catch(() => {}),
  };
};

/** Load the board (once, at startup) and bring the old caches in. */
export function loadSourceCache(b = electronBackend()) {
  backend = b;
  readyPromise = (async () => {
    const rows = (await b?.list?.().catch(() => [])) || [];
    const next = {};
    for (const r of rows) {
      (next[r.title_key] ||= {})[r.source_id] = {
        ok: r.ok,
        fail: r.fail,
        ms: r.ms ?? null,
        ...(r.height > 0 ? { height: r.height } : {}),
      };
    }
    // Results recorded while loading win over what was stored.
    for (const [k, v] of Object.entries(board))
      next[k] = { ...(next[k] || {}), ...v };
    const legacy = takeLegacy();
    for (const [k, stats] of Object.entries(legacy)) {
      const fresh = Object.fromEntries(
        Object.entries(stats).filter(([id]) => !next[k]?.[id]),
      );
      if (!Object.keys(fresh).length) continue;
      next[k] = { ...(next[k] || {}), ...fresh };
      b?.save(k, fresh);
    }
    board = next;
    notify();
  })();
  return readyPromise;
}

/** Wait (up to `ms`) for the board to load. */
export function sourceCacheReady(ms = 1500) {
  if (!readyPromise) return Promise.resolve();
  return Promise.race([
    readyPromise.catch(() => {}),
    new Promise((r) => setTimeout(r, ms)),
  ]);
}

// ── Our player → the embed player ────────────────────────────────────────
// When our player gives up, the embed player's chain starts with the page
// that played a video. That isn't a success, so it's only handed over (in
// memory), never remembered.
const handoff = new Map();
export const setEmbedHandoff = (titleKey, id) =>
  titleKey && id && handoff.set(titleKey, id);
export function takeEmbedHandoff(titleKey) {
  const id = handoff.get(titleKey) || null;
  handoff.delete(titleKey);
  return id;
}

/** For tests. */
export function _resetSourceCache() {
  board = {};
  backend = null;
  readyPromise = null;
  handoff.clear();
  listeners.clear();
}
