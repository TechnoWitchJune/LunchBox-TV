// Source chain (Phase 3 WP1, design §7.4 Tier 1): when the chosen source
// doesn't play a title, try the next one by itself. Pure; the player's
// useSourceChain hook samples the webview and feeds `judge`.
//
// Probing 1000-lb Sisters S9E1 (notes/phase-3.md) showed what "works" must
// mean: a stream request or a <video> that knows its duration isn't enough
// (Aether found the episode and sat paused); the same source can take 3 s
// one run and 29 s the next, or fail outright. So a source has *played*
// only once its video is advancing; a found-but-paused video gets one press
// of play; and the time allowed is generous, longer once something is found.

export const CHAIN = {
  findMs: 30000, // nothing found by then: next source
  extendMs: 20000, // extra time once a stream / video is found
  nudgeAfterMs: 5000, // found but paused this long: press play once
  advanceS: 2, // seconds of playback that prove it plays
};

/**
 * The order to try sources in for a title.
 * @param sources  the source list for this title type (Player's `sources`)
 * @param opts.start     source to start with (the remembered winner, or the
 *                       user's own choice)
 * @param opts.isAnime   anime titles try anime-capable sources only; other
 *                       titles skip anime-only ones (they'd match by name)
 * @returns ids, `start` first, then the rest in list order
 */
export function chainOrder(sources, { start, isAnime = false } = {}) {
  const fits = (s) =>
    isAnime ? !!(s.tag || s.supportsAnime) : !s.tag && !s.async;
  const ids = sources.filter(fits).map((s) => s.id);
  if (start && sources.some((s) => s.id === start)) {
    return [start, ...ids.filter((id) => id !== start)];
  }
  return ids;
}

/** A fresh attempt at one source, started at `now`. */
export const newAttempt = (now) => ({
  start: now,
  deadline: now + CHAIN.findMs,
  extended: false,
  nudged: false,
  baseT: null, // currentTime when first seen running
});

/**
 * One sample → what to do.
 * @param a       the attempt (from newAttempt / a previous judge)
 * @param sample  { stream: bool (a stream URL was captured),
 *                  video: { duration, currentTime, paused } | null }
 * @returns { attempt, verdict: "wait" | "nudge" | "playing" | "failed" }
 */
export function judge(a, sample, now) {
  const v = sample?.video;
  const known = !!v && v.duration > 0 && Number.isFinite(v.duration);
  const found = known || !!sample?.stream;
  let next = { ...a };

  if (found && !next.extended) {
    next.extended = true;
    next.deadline = Math.max(next.deadline, now + CHAIN.extendMs);
  }
  if (known && !v.paused) {
    if (next.baseT == null || v.currentTime < next.baseT)
      next.baseT = v.currentTime;
    else if (v.currentTime - next.baseT >= CHAIN.advanceS)
      return { attempt: next, verdict: "playing" };
  }
  // The page itself didn't load (dead domain, no network): no point waiting.
  if (sample?.loadFailed && !found) return { attempt: next, verdict: "failed" };
  if (now >= next.deadline) return { attempt: next, verdict: "failed" };
  if (
    known &&
    v.paused &&
    !next.nudged &&
    now - a.start >= CHAIN.nudgeAfterMs
  ) {
    next.nudged = true;
    return { attempt: next, verdict: "nudge" };
  }
  return { attempt: next, verdict: "wait" };
}
