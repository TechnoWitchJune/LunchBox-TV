// ── Finding a stream for our player: the rules (Phase 4) ──────────────────────
// Pure parts of the harvest (useHarvest.js runs it): which sources to try
// first, whether a captured stream is the title (not an ad or a trailer), and
// how each attempt teaches the order for next time.

import { compareBoard } from "./sourceCache";

/** Hidden pages open at once… */
export const PARALLEL = 3;
/** …and one more at each of these run ages while nothing has turned up. */
export const EXTRA_AT = [10000, 18000];
/** One source's page gets this long to give up a stream. */
export const SOURCE_MS = 25000;
/** Give up after this and play the best page in the embed player. */
export const TOTAL_MS = 60000;
/** Nudges (play / centre click) at these ages of a page, ms. */
export const NUDGE_AT = [6000, 12000, 18000];

const prior = (s) => ((s?.ok || 0) + 1) / ((s?.ok || 0) + (s?.fail || 0) + 2);

/**
 * Order the sources to try: by how each did for this show (the remembered
 * sources, utils/sourceCache.js: the best one first), then by how often each
 * gives a stream overall (Laplace-smoothed), faster ones first on a tie,
 * then the base order.
 * @param {string[]} base    chainOrder()'s order
 * @param {object} stats     overall: { [id]: { ok, fail, ms } }
 * @param {object} show      this show's board: { [id]: { ok, fail, ms } }
 */
export function harvestOrder(base, stats = {}, show = {}) {
  const idx = new Map(base.map((id, i) => [id, i]));
  return [...base].sort((a, b) => {
    const byShow = compareBoard(show?.[a], show?.[b]);
    if (byShow) return byShow;
    const d = prior(stats[b]) - prior(stats[a]);
    if (Math.abs(d) > 0.05) return d;
    const ta = stats[a]?.ms ?? SOURCE_MS;
    const tb = stats[b]?.ms ?? SOURCE_MS;
    if (Math.abs(ta - tb) > 3000) return ta - tb;
    return idx.get(a) - idx.get(b);
  });
}

/** Record one attempt: ok (with ms to a stream) or failed. */
export function recordAttempt(stats = {}, id, ok, ms = null) {
  const s = { ok: 0, fail: 0, ms: null, ...(stats[id] || {}) };
  if (ok) {
    s.ok++;
    if (Number.isFinite(ms))
      s.ms = s.ms == null ? Math.round(ms) : Math.round(s.ms * 0.7 + ms * 0.3);
  } else s.fail++;
  // Old results count for less: halve both once there are many.
  if (s.ok + s.fail > 40) {
    s.ok = Math.round(s.ok / 2);
    s.fail = Math.round(s.fail / 2);
  }
  return { ...stats, [id]: s };
}

/**
 * Is this captured stream the title? `info` is relay.info()'s answer.
 * @param {number|null} runtimeS  TMDB runtime
 * @returns {{ ok: boolean, why?: string }}
 */
export function acceptStream(info, runtimeS = null) {
  if (!info?.ok) return { ok: false, why: info?.why || "doesn't load" };
  if (info.file) {
    if (info.bytes != null && info.bytes < 50 * 1024 * 1024)
      return { ok: false, why: "small file (an ad?)" };
    return { ok: true };
  }
  if (info.live) return { ok: false, why: "live stream" };
  const d = info.durationS;
  if (!Number.isFinite(d) || d <= 0) return { ok: false, why: "no duration" };
  if (d < 120) return { ok: false, why: "too short (an ad or trailer)" };
  if (runtimeS > 0) {
    if (d < runtimeS * 0.6) return { ok: false, why: "shorter than the title" };
    if (d > runtimeS * 2 + 600)
      return { ok: false, why: "longer than the title" };
  } else if (d < 600) {
    return { ok: false, why: "too short" };
  }
  return { ok: true };
}

/** Is a captured URL worth checking (not the app's own local servers)? */
export const isCandidateUrl = (url) =>
  typeof url === "string" &&
  /^https?:\/\//i.test(url) &&
  !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/i.test(url);
