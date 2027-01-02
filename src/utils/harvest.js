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

/**
 * Whether the frame that asked for a stream is playing something else: a
 * different movie or show, or another episode of this one. Pages can carry a
 * second player (VidSrc loads a "featured" Avengers: Doomsday frame beside
 * The Matrix's) or show a default episode (youshows embedded S1E1 for an
 * S27E6 page), and the length check can't tell those apart. Only URLs that
 * name a TMDB id in the usual embed shapes are judged
 * (/movie/<id>, /tv/<id>/<s>/<e>, /tv/<id>?season=&episode=); anything
 * else passes. Callers set `want` only for TMDB-keyed pages.
 * @param frameUrl  the requesting frame's URL (media-found's frameUrl)
 * @param want      { type: "movie" | "tv", tmdbId, season?, episode? }
 * @returns why ("another title (movie 1003596)", "another episode (S1E1)")
 *          or null
 */
export function wrongTitle(frameUrl, want) {
  if (!frameUrl || !want?.tmdbId) return null;
  let u;
  try {
    u = new URL(frameUrl);
  } catch {
    return null;
  }
  const id = String(want.tmdbId);
  const path = u.pathname;
  if (want.type === "movie") {
    const m = path.match(/\/movie\/(\d+)(?:\/|$)/i);
    return m && m[1] !== id ? `another title (movie ${m[1]})` : null;
  }
  // /tv/<id>/<s>/<e> (or series / show). Not Aether's tmdb-tv-<id>/…: those
  // are TMDB season / episode ids, not numbers.
  const m = path.match(
    /\/(?:tv|series|show)\/(\d+)(?:\/(\d+)\/(\d+))?(?:\/|$)/i,
  );
  if (!m) return null;
  if (m[1] !== id) return `another title (tv ${m[1]})`;
  if (want.season == null || want.episode == null) return null;
  let s = m[2] ?? null;
  let e = m[3] ?? null;
  if (s == null) {
    const q = u.searchParams;
    s = q.get("season") ?? q.get("s");
    e = q.get("episode") ?? q.get("e") ?? q.get("ep");
  }
  if (s == null || e == null || !/^\d+$/.test(s) || !/^\d+$/.test(e))
    return null;
  return Number(s) === Number(want.season) && Number(e) === Number(want.episode)
    ? null
    : `another episode (S${Number(s)}E${Number(e)})`;
}
