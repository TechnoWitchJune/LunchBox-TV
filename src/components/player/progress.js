// ── Embed-backend progress logic ──────────────────────────────────────────────
// Extracted unchanged from the progress loops that MoviePage and TVPage each
// carried a copy of. Pure, so the guard heuristics are testable.

/** Probes the top-level <video> of a guest page (same-origin players). */
export const PROBE_VIDEO_JS = `
  (() => {
    const v = document.querySelector('video')
    if (!v || !v.duration || v.duration === Infinity || v.paused) return null
    // Re-attach seek tracker if video element was recreated (e.g. quality change)
    if (!v._seekTracked) {
      v._seekTracked = true
      v.addEventListener('seeked', () => {
        v._lastUserSeek = Date.now()
        v._lastUserSeekTo = v.currentTime
      })
    }
    return {
      currentTime: v.currentTime,
      duration: v.duration,
      recentUserSeek: v._lastUserSeek ? (Date.now() - v._lastUserSeek < 6000) : false,
      lastUserSeekTo: v._lastUserSeekTo ?? null,
    }
  })()
`;

/** JS that seeks the guest's top-level <video> to `seconds`. */
export const seekToJs = (seconds) =>
  `(() => { const v = document.querySelector('video'); if (v) v.currentTime = ${Number(seconds)}; })()`;

/** JS that seeks the guest's top-level <video> by a relative offset. */
export const seekByJs = (seconds) =>
  `(() => { const v = document.querySelector('video'); if (v) v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + ${Number(seconds)})); })()`;

export const RESET_GUARD = {
  minWatchedS: 30, // only guard once we were this far in
  resetAtOrBelowS: 5, // a jump back to <= this counts as a reset
  cooldownMs: 8000, // after one seek-back, ignore resets this long
};

// After the auto-mark, going back further than this before the tail starts a
// new pass (a rewatch from within the same playback).
export const REWATCH_MARGIN_S = 60;

export const initialProgressState = () => ({
  lastKnownTime: 0,
  seekBackCooldownUntil: 0,
  autoMarked: false,
});

/**
 * Decide what to do with one progress sample.
 *
 * Some players (e.g. Videasy) jump to 0 on a quality change. If we were well
 * into the video, the jump wasn't a user seek and we haven't just corrected
 * one, seek back to where we were and don't record the bogus position.
 *
 * @returns one of
 *   { kind: "none" }                              no usable sample
 *   { kind: "seekBack", seekTo }                  correct a reset, don't save
 *   { kind: "ignore" }                            reset during cooldown
 *   { kind: "save", pct, seconds, remaining, markWatched, finished }
 *     finished: already marked watched in this pass — the credits are
 *     rolling; callers shouldn't record the position (it isn't a rewatch).
 * `state` is mutated in place (it lives in a ref).
 */
export function evaluateProgressSample(
  result,
  state,
  { now, skipResetGuard, watchedThreshold },
) {
  if (!result || !(result.duration > 0)) return { kind: "none" };
  const ct = result.currentTime;

  if (
    !skipResetGuard &&
    state.lastKnownTime > RESET_GUARD.minWatchedS &&
    ct <= RESET_GUARD.resetAtOrBelowS &&
    !result.recentUserSeek
  ) {
    if (now > state.seekBackCooldownUntil) {
      state.seekBackCooldownUntil = now + RESET_GUARD.cooldownMs;
      return { kind: "seekBack", seekTo: state.lastKnownTime };
    }
    return { kind: "ignore" };
  }

  // A user seek moves our reference point to where they chose.
  state.lastKnownTime =
    result.recentUserSeek && result.lastUserSeekTo !== null
      ? result.lastUserSeekTo
      : ct;

  const remaining = result.duration - ct;
  if (state.autoMarked && remaining > watchedThreshold + REWATCH_MARGIN_S) {
    state.autoMarked = false; // went back: a new pass
  }
  let markWatched = false;
  if (!state.autoMarked && remaining <= watchedThreshold && remaining >= 0) {
    state.autoMarked = true;
    markWatched = true;
  }
  return {
    kind: "save",
    pct: Math.min(Math.floor((ct / result.duration) * 100), 100),
    seconds: Math.floor(ct),
    remaining,
    markWatched,
    finished: state.autoMarked && !markWatched,
  };
}

// ── Resume ──────────────────────────────────────────────────────────────────

export const RESUME = {
  minS: 15, // don't bother resuming the first few seconds
  tailS: 30, // never resume into the last stretch (credits)
  aheadToleranceS: 10, // embed already resumed itself if it's this close
};

/**
 * Where to seek on the first usable sample, or null to leave playback alone.
 * @param result    probe sample { currentTime, duration }
 * @param target    saved position in seconds
 */
export function resumeTarget(result, target, { watchedThreshold = 0 } = {}) {
  if (!result || !(result.duration > 0)) return null;
  const t = Number(target);
  if (!Number.isFinite(t) || t < RESUME.minS) return null;
  const tail = Math.max(RESUME.tailS, Number(watchedThreshold) || 0);
  if (t > result.duration - tail) return null;
  if (result.currentTime >= t - RESUME.aheadToleranceS) return null;
  return t;
}
