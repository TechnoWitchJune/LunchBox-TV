// Where you are in a title, per device (design §16.1.3, revised — see
// notes/phase-1.md "rewatch").
//
// A watch_state row keeps one entry per device that has written a position:
//
//   positions = { <dev>: { pos, pct, at, b, fin } }
//     pos  position_s          pct  progress (0-100)
//     at   when it was written b    newest `at` of any OTHER device's entry
//                                   this device had seen when its viewing
//                                   session began ("what it knew")
//     fin  1 if this entry is a finish (position reset at completion)
//
// Each device's slot is last-write-wins on `at`, so the map merges the same
// way in any order (it's a CRDT). The resume position is then *derived*:
//
//   1. An entry is superseded when some other entry's device had already seen
//      it (F.b >= E.at). Superseded entries are dropped.
//   2. Of what's left — viewings that didn't know about each other — the
//      furthest wins (by percentage, then seconds); a finish is furthest.
//
// This is what makes §16.1.3's headline case work: 40 min on the HTPC
// offline, then 2 min on a laptop that never saw it → neither knew the other
// → furthest → resume at 40:00. If the laptop HAD seen the 40 minutes and the
// viewer went back to 2:00 on purpose, the laptop's entry supersedes it.
// A single row-level "based_on" can't do this: it is not order-independent
// across three devices (merge.test.js has the counterexample).

"use strict";

const ENTRY_KEYS = ["pos", "pct", "at", "b", "fin"];

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : 0);

function cleanEntry(e) {
  return {
    pos: Math.max(0, num(e?.pos)),
    pct: Math.max(0, Math.min(100, num(e?.pct))),
    at: num(e?.at),
    b: num(e?.b),
    fin: e?.fin ? 1 : 0,
  };
}

/** Parse the stored form (JSON string or object). Bad input → {}. */
function parsePositions(value) {
  let obj = value;
  if (typeof value === "string") {
    try {
      obj = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
  const out = {};
  for (const dev of Object.keys(obj)) {
    if (dev && obj[dev] && typeof obj[dev] === "object") {
      out[dev] = cleanEntry(obj[dev]);
    }
  }
  return out;
}

/** Canonical JSON (sorted devices, fixed key order) so equal maps compare equal. */
function serializePositions(map) {
  const out = {};
  for (const dev of Object.keys(map).sort()) {
    const e = cleanEntry(map[dev]);
    out[dev] = Object.fromEntries(ENTRY_KEYS.map((k) => [k, e[k]]));
  }
  return JSON.stringify(out);
}

/** Deterministic total order on two entries of the SAME device. */
function newerEntry(x, y) {
  for (const k of ["at", "fin", "pos", "pct", "b"]) {
    if (x[k] !== y[k]) return x[k] > y[k] ? x : y;
  }
  return x;
}

/** Per-device last-write-wins union. */
function unionPositions(a, b) {
  const out = { ...a };
  for (const dev of Object.keys(b)) {
    out[dev] = out[dev] ? newerEntry(out[dev], b[dev]) : b[dev];
  }
  return out;
}

/**
 * Drop entries another device had already seen. Safe to apply at every merge:
 * if F supersedes E then F also supersedes everything E did (b < at), so
 * pruning never changes the result of a later merge.
 */
function prunePositions(map) {
  const devs = Object.keys(map);
  const out = {};
  for (const d of devs) {
    const e = map[d];
    const seen = devs.some((o) => o !== d && map[o].b >= e.at && e.at > 0);
    if (!seen) out[d] = e;
  }
  return out;
}

// "Furthest": by percentage first (always known, comparable across devices
// and with legacy rows that never had seconds), then seconds. A finish is
// furthest of all.
const furthest = (e) => (e.fin ? [Infinity, Infinity] : [e.pct, e.pos]);

function compareEntries(x, xDev, y, yDev) {
  const [fx, fy] = [furthest(x), furthest(y)];
  for (let i = 0; i < 2; i++) if (fx[i] !== fy[i]) return fx[i] - fy[i];
  if (x.at !== y.at) return x.at - y.at;
  return xDev < yDev ? -1 : xDev > yDev ? 1 : 0;
}

/** The entry the title resumes from, or null. */
function winningEntry(map) {
  let best = null;
  let bestDev = null;
  for (const dev of Object.keys(map)) {
    if (!best || compareEntries(map[dev], dev, best, bestDev) > 0) {
      best = map[dev];
      bestDev = dev;
    }
  }
  return best;
}

/** Row fields derived from the map. */
function derivePosition(map) {
  const w = winningEntry(map);
  if (!w) return { position_s: 0, progress: 0, position_at: 0 };
  return {
    position_s: w.fin ? 0 : w.pos,
    progress: w.fin ? 0 : w.pct,
    position_at: w.at,
  };
}

/** Newest `at` among other devices' entries — what `dev` has seen. */
function knowledgeOf(map, dev) {
  let k = 0;
  for (const d of Object.keys(map)) if (d !== dev) k = Math.max(k, map[d].at);
  return k;
}

/**
 * Positions for a row written before this scheme (no `positions`): one entry
 * for the device that wrote the version, built from the flat fields.
 */
function legacyPositions(data, dev) {
  const at = num(data.position_at) || num(data.last_played);
  if (!at && !num(data.position_s) && !num(data.progress)) return {};
  // Before rewatching existed, a completed title was never resumable, and
  // old builds left stale progress on it — so completed means finished.
  const fin = data.completed === 1 || data.completed === true;
  return {
    [dev || "?"]: cleanEntry({
      pos: data.position_s,
      pct: data.progress,
      at,
      b: 0,
      fin,
    }),
  };
}

/** The positions map of a row/record's data, upgrading legacy shapes. */
function positionsOf(data, dev) {
  const parsed = data.positions != null ? parsePositions(data.positions) : {};
  return Object.keys(parsed).length ? parsed : legacyPositions(data, dev);
}

module.exports = {
  parsePositions,
  serializePositions,
  unionPositions,
  prunePositions,
  winningEntry,
  derivePosition,
  knowledgeOf,
  positionsOf,
};
