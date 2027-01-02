// ── Finding a stream before Play (Phase 4 speed-ups) ─────────────────────────
// One search at a time, run by <PreSearchHost> (hidden pages, one at a time)
// for what Play would start: a title's details page after a second there,
// and the next episode once 75 % of this one has played. The player claims
// it when it opens on that title:
//   found    → plays at once (no search);
//   finding  → the player searches the other sources too, and whichever
//              finds a stream first plays (the pre-search opens no new
//              pages once claimed);
//   gave up  → the player searches as usual.
// A found stream nobody claims is let go after PRESEARCH_TTL_MS (stream
// links expire), when another title asks, or when its page cancels it.

import { storage, STORAGE_KEYS } from "../../utils/storage";

export const PRESEARCH_DELAY_MS = 1000; // on a details page before it starts
export const PRESEARCH_NEXT_AT = 0.75; // of the episode played
export const PRESEARCH_TTL_MS = 8 * 60 * 1000;
const OTHER_TITLE_GRACE_MS = 3000;

/** Settings › Player (device): each pre-search can be turned off. */
export const preSearchOn = (which) =>
  storage.get(
    which === "next"
      ? STORAGE_KEYS.PLAYER_PRESEARCH_NEXT
      : STORAGE_KEYS.PLAYER_PRESEARCH_DETAILS,
  ) !== false;

// { runKey, reason, titleKey, runtimeS, targets, status, found, at,
//   claimed, activeIds }  status: "targets" | "finding" | "found" | "gaveUp"
let job = null;
const subs = new Set();
// Into the harvest's debug log (window.__lbxHarvestLog).
const note = (event, runKey, extra = {}) => {
  if (typeof window === "undefined") return;
  const l = (window.__lbxHarvestLog ||= []);
  l.push({ at: Date.now(), event: `pre-${event}`, runKey, ...extra });
  if (l.length > 80) l.splice(0, l.length - 80);
};
const emit = () => subs.forEach((fn) => fn());
const patch = (j, p) => {
  if (job !== j) return null;
  job = { ...j, ...p };
  emit();
  return job;
};
const closeRelay = (found) => {
  if (found?.relayId) window.electron?.relay?.close(found.relayId);
};
const stale = (j) =>
  j.status === "found" && Date.now() - j.at > PRESEARCH_TTL_MS;

export const getPreSearch = () => job;
export function onPreSearch(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

/**
 * Start (or keep) the pre-search for `runKey`.
 * @param o.runKey      the player's runKey (`${chainKey}|${dubMode}`)
 * @param o.getTargets  async () => [{ id, url, cleanUa }]
 * @param o.runtimeS / o.titleKey   as for useHarvest
 * @param o.reason      "details" | "next" | "home" (the log)
 * @param o.anime       anime: HiAnime's resolver too, as the player runs it
 *                      ({ title, seasonNumber, episodeNumber, isMovie?,
 *                      translationType })
 */
export function requestPreSearch({
  runKey,
  getTargets,
  runtimeS,
  titleKey,
  reason,
  anime = null,
}) {
  if (!runKey || !getTargets) return;
  note("request", runKey, {
    reason,
    runtimeS,
    had: job?.runKey,
    status: job?.status,
  });
  if (job?.runKey === runKey && job.status !== "gaveUp" && !stale(job)) {
    job.wantedAt = Date.now(); // still wanted (cancelPreSearchSoon)
    return;
  }
  if (job && !job.claimed) closeRelay(job.found);
  const j = (job = {
    runKey,
    reason,
    titleKey: titleKey || null,
    runtimeS: runtimeS || null,
    targets: null,
    status: "targets",
    found: null,
    at: Date.now(),
    claimed: false,
    activeIds: [],
    wantedAt: Date.now(),
    anime,
  });
  emit();
  Promise.resolve()
    .then(getTargets)
    .then((list) => {
      const targets = (list || []).filter((x) => x?.url);
      note("targets", runKey, { n: targets.length });
      patch(
        j,
        targets.length ? { targets, status: "finding" } : { status: "gaveUp" },
      );
    })
    .catch((e) => {
      note("targets-failed", runKey, { why: String(e?.message || e) });
      patch(j, { status: "gaveUp" });
    });
}

/** Stop the pre-search (for `runKey` only, if given) unless a player has it. */
export function cancelPreSearch(runKey = null) {
  if (!job || job.claimed || (runKey && job.runKey !== runKey)) return;
  note("cancel", job.runKey);
  closeRelay(job.found);
  job = null;
  emit();
}

/**
 * Cancel after `ms` unless it's asked for again (or claimed) by then: Home
 * hands its search to the details page / player that opens next.
 */
export function cancelPreSearchSoon(runKey, ms) {
  const at = Date.now();
  setTimeout(() => {
    if (job?.runKey === runKey && !job.claimed && job.wantedAt <= at)
      cancelPreSearch(runKey);
  }, ms);
}

/**
 * The player opening on `runKey`: take the pre-search if it's for this
 * (one for another title nobody claims within a few seconds is dropped).
 * @returns {null | { found: object|null, activeIds: string[] }}
 *   found: a stream to play now (the player owns its relay from here)
 */
export function claimPreSearch(runKey) {
  if (job && job.runKey !== runKey && !job.claimed) {
    // Playing something else: that search is no use now, unless this is a
    // passing state (a season change mounts the player on the new season
    // with the old episode for a moment) and its own player follows.
    cancelPreSearchSoon(job.runKey, OTHER_TITLE_GRACE_MS);
  }
  note("claim", runKey, {
    status: job?.runKey === runKey ? job.status : "none",
  });
  if (!job || job.runKey !== runKey) return null;
  if (job.status === "gaveUp" || stale(job)) {
    if (!job.claimed) closeRelay(job.found);
    job = null;
    emit();
    return null;
  }
  if (job.status === "found") {
    const found = job.found;
    job = null; // handed over: the relay is the player's now
    emit();
    return { found, activeIds: [] };
  }
  const j = patch(job, { claimed: true });
  return { found: null, activeIds: j.activeIds };
}

/** The player found its own stream (or left): the pre-search for it stops. */
export function releasePreSearch(runKey) {
  if (!job || job.runKey !== runKey) return;
  if (job.status === "found") closeRelay(job.found);
  job = null;
  emit();
}

// ── From the host ──────────────────────────────────────────────────────────
export function preSearchFound(runKey, found) {
  // Not wanted any more, or the other half (pages / HiAnime) was first.
  if (job?.runKey !== runKey || job.status === "found") {
    closeRelay(found);
    return;
  }
  note("found", runKey, { source: found?.sourceId });
  patch(job, { status: "found", found, at: Date.now() });
  // Nobody claimed it in time: let the stream go.
  const j = job;
  setTimeout(() => {
    if (job === j) {
      closeRelay(j.found);
      job = null;
      emit();
    }
  }, PRESEARCH_TTL_MS);
}
export function preSearchGaveUp(runKey) {
  if (job?.runKey === runKey) patch(job, { status: "gaveUp" });
}
export function preSearchActive(runKey, ids) {
  if (job?.runKey !== runKey) return;
  if (job.activeIds.join() === ids.join()) return;
  patch(job, { activeIds: ids });
}

/** Tests. */
export function _resetPreSearch() {
  job = null;
  subs.clear();
}
