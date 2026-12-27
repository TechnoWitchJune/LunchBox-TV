// Sync merge semantics (design §16.1.1–16.1.3).
//
// Transport-independent and storage-independent on purpose: this module only
// decides what a replayed log record does to the current state of one row.
// The SQLite repository (Phase 1) and the log transport (Phase 5) call into
// it; neither should re-implement any of these rules.
//
// Rules, in the order they are applied to an incoming record:
//   1. Records with a newer format version than we understand are skipped,
//      never fatal — a newer device must not brick an older one.
//   2. Malformed records and records dated > FUTURE_TOLERANCE_MS ahead of
//      local time are rejected (callers quarantine them to `sync_rejects`).
//   3. Ordering is (ts, dev): later ts wins, exact ts ties break on dev so the
//      result is deterministic regardless of replay order.
//   4. A tombstone beats any upsert that is not strictly newer than it.
//   5. watch_state merges per field (§16.1.3; per-device positions, see
//      watchPositions.js) so offline viewing on one device can't rewind
//      another, and a rewatch can resume. Everything else is plain LWW.
//
// Replaying the same set of records in any order must converge to the same
// state; merge.test.js checks that property over permutations.

"use strict";

const {
  positionsOf,
  unionPositions,
  prunePositions,
  derivePosition,
  serializePositions,
} = require("./watchPositions");

const LOG_FORMAT_VERSION = 1;
const FUTURE_TOLERANCE_MS = 24 * 60 * 60 * 1000;

/** Total order on record versions: by ts, then by device id. */
function compareVersion(a, b) {
  if (a.ts !== b.ts) return a.ts < b.ts ? -1 : 1;
  const ad = a.dev ?? "";
  const bd = b.dev ?? "";
  if (ad === bd) return 0;
  return ad < bd ? -1 : 1;
}

function isFiniteNumber(x) {
  return typeof x === "number" && Number.isFinite(x);
}

/**
 * Validate the envelope of a parsed log record.
 * Returns null when valid, otherwise a short reason string.
 */
function validateRecord(rec) {
  if (rec === null || typeof rec !== "object" || Array.isArray(rec)) {
    return "not-an-object";
  }
  if (!Number.isInteger(rec.v) || rec.v < 1) return "bad-version";
  if (rec.op !== "upsert" && rec.op !== "delete") return "bad-op";
  if (typeof rec.entity !== "string" || !rec.entity) return "bad-entity";
  if (typeof rec.id !== "string" || !rec.id) return "bad-id";
  if (!isFiniteNumber(rec.ts)) return "bad-ts";
  if (typeof rec.dev !== "string" || !rec.dev) return "bad-dev";
  if (!Number.isInteger(rec.seq) || rec.seq < 0) return "bad-seq";
  if (rec.op === "upsert") {
    if (
      rec.data === null ||
      typeof rec.data !== "object" ||
      Array.isArray(rec.data)
    ) {
      return "bad-data";
    }
  }
  return null;
}

/**
 * Per-field merge for watch_state (§16.1.3, revised for rewatching — see
 * watchPositions.js and notes/phase-1.md). `a` and `b` are versioned rows
 * ({ data, ts, dev }). Returns the merged versioned row.
 *
 * - Every field comes from the (ts, dev) winner, except:
 * - completed + completed_at  move together, from the greater completed_at
 *                             (it stamps the last set OR clear, so "mark
 *                             unwatched" syncs). Equal stamps: completed OR.
 * - play_count  = max, last_played = max
 * - positions   = per-device union (watchPositions.js); position_s,
 *                 progress and position_at are derived from it. A finish is
 *                 a position entry too, so a rewatch started after it (on
 *                 any device) resumes, and one that didn't know about it
 *                 doesn't undo it.
 *
 * Commutative, associative and idempotent, so replay order doesn't matter.
 */
function mergeWatchState(a, b) {
  const [older, newer] = compareVersion(a, b) <= 0 ? [a, b] : [b, a];
  const A = older.data;
  const B = newer.data;

  const cA = completionOf(A);
  const cB = completionOf(B);
  const completion =
    cA.at !== cB.at
      ? cA.at > cB.at
        ? cA
        : cB
      : { at: cA.at, completed: cA.completed || cB.completed };

  const positions = prunePositions(
    unionPositions(positionsOf(A, older.dev), positionsOf(B, newer.dev)),
  );

  const data = {
    ...B,
    completed: completion.completed ? 1 : 0,
    completed_at: completion.at,
    play_count: Math.max(num(A.play_count), num(B.play_count)),
    last_played: Math.max(num(A.last_played), num(B.last_played)),
    dismissed_at: Math.max(num(A.dismissed_at), num(B.dismissed_at)),
    ...derivePosition(positions),
    positions: serializePositions(positions),
  };
  return { data, ts: newer.ts, dev: newer.dev };
}

/** completed + its stamp; rows from before completed_at use last_played. */
function completionOf(d) {
  const completed = truthy(d.completed);
  const at = isFiniteNumber(d.completed_at)
    ? d.completed_at
    : completed
      ? num(d.last_played)
      : 0;
  return { completed, at };
}

function truthy(x) {
  return x === true || x === 1 || x === "1";
}

function num(x) {
  return isFiniteNumber(x) ? x : 0;
}

const FIELD_MERGERS = {
  watch_state: mergeWatchState,
};

/**
 * Decide what an incoming record does to one row.
 *
 * @param {object} rec       parsed log record
 * @param {object} current   { row, tombstone } for (rec.entity, rec.id), where
 *                           row = { data, ts, dev } | null and
 *                           tombstone = { ts, dev } | null
 * @param {object} [opts]    { now } — local wall-clock ms, for the future check
 * @returns one of
 *   { action: "skip", reason }            — nothing changes (incl. newer v)
 *   { action: "reject", reason }          — quarantine to sync_rejects
 *   { action: "upsert", row }
 *   { action: "delete", tombstone }       — remove the row, write tombstone
 *   { action: "tombstone", tombstone }    — row survives (it's newer), but
 *                                           record the tombstone so older
 *                                           upserts stay suppressed
 *
 * Tombstones are never cleared by a newer upsert, only superseded by a newer
 * delete (and expired by compaction, §16.1.5). Clearing them would make the
 * final tombstone depend on replay order.
 */
function mergeRecord(rec, current = {}, opts = {}) {
  // Version first: a future format may legitimately change the envelope, so
  // don't call its records malformed.
  if (rec && Number.isInteger(rec.v) && rec.v > LOG_FORMAT_VERSION) {
    return { action: "skip", reason: "newer-format" };
  }
  const invalid = validateRecord(rec);
  if (invalid) return { action: "reject", reason: invalid };

  const now = opts.now ?? Date.now();
  if (rec.ts > now + FUTURE_TOLERANCE_MS) {
    return { action: "reject", reason: "future-dated" };
  }

  const row = current.row ?? null;
  const tomb = current.tombstone ?? null;
  const incoming = { ts: rec.ts, dev: rec.dev };

  if (rec.op === "delete") {
    // Keep the newest tombstone only.
    const newTomb =
      tomb && compareVersion(tomb, incoming) >= 0 ? tomb : incoming;
    if (newTomb === tomb) {
      // An equal-or-newer delete was already applied.
      return { action: "skip", reason: "stale-delete" };
    }
    if (row && compareVersion(row, newTomb) > 0) {
      return { action: "tombstone", tombstone: newTomb };
    }
    return { action: "delete", tombstone: newTomb };
  }

  // upsert
  const versioned = { data: rec.data, ts: rec.ts, dev: rec.dev };

  if (tomb && compareVersion(versioned, tomb) <= 0) {
    return { action: "skip", reason: "tombstoned" };
  }

  if (!row) {
    return { action: "upsert", row: versioned };
  }

  const merger = FIELD_MERGERS[rec.entity];
  if (merger) {
    const merged = merger(row, versioned);
    if (sameRow(merged, row)) return { action: "skip", reason: "no-change" };
    return { action: "upsert", row: merged };
  }

  if (compareVersion(versioned, row) <= 0) {
    return { action: "skip", reason: "stale" };
  }
  return { action: "upsert", row: versioned };
}

function sameRow(a, b) {
  return (
    a.ts === b.ts &&
    a.dev === b.dev &&
    stableJson(a.data) === stableJson(b.data)
  );
}

function stableJson(obj) {
  return JSON.stringify(obj, Object.keys(obj).sort());
}

/**
 * In-memory reference store: applies records with mergeRecord. Used by tests
 * and as the executable spec for the SQLite repository, which must produce
 * identical results.
 */
function createMemoryState() {
  const rows = new Map();
  const tombstones = new Map();
  const rejects = [];
  const key = (entity, id) => `${entity}\u0000${id}`;

  function apply(rec, opts) {
    const k = rec && typeof rec === "object" ? key(rec.entity, rec.id) : "";
    const result = mergeRecord(
      rec,
      { row: rows.get(k) ?? null, tombstone: tombstones.get(k) ?? null },
      opts,
    );
    switch (result.action) {
      case "upsert":
        rows.set(k, result.row);
        break;
      case "delete":
        rows.delete(k);
        tombstones.set(k, result.tombstone);
        break;
      case "tombstone":
        tombstones.set(k, result.tombstone);
        break;
      case "reject":
        rejects.push({ record: rec, reason: result.reason });
        break;
    }
    return result;
  }

  return {
    apply,
    get: (entity, id) => rows.get(key(entity, id)) ?? null,
    tombstone: (entity, id) => tombstones.get(key(entity, id)) ?? null,
    rejects,
    snapshot() {
      const out = { rows: {}, tombstones: {} };
      for (const [k, v] of [...rows].sort()) out.rows[k] = v;
      for (const [k, v] of [...tombstones].sort()) out.tombstones[k] = v;
      return out;
    },
  };
}

module.exports = {
  LOG_FORMAT_VERSION,
  FUTURE_TOLERANCE_MS,
  compareVersion,
  validateRecord,
  mergeWatchState,
  mergeRecord,
  createMemoryState,
};
