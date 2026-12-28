// Follows (design §16.3): what TMDB says about the followed titles, checked
// at startup and every few hours, and the hook the UI reads news through.
// The rules (what's followed, what's new) are in utils/follow.js.

import { useMemo, useSyncExternalStore } from "react";
import { tmdbFetch } from "../utils/api";
import { storage } from "../utils/storage";
import { useLibrary } from "./library";
import { FOLLOW_STATE_KEY, followNews, followedTitles } from "../utils/follow";

const INFO_KEY = "followInfo"; // device cache: TMDB summaries by media_key
export const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const EMPTY = [];

let info = storage.get(INFO_KEY) || {};
let version = 0;
let snapshot = { info, version };
const subs = new Set();
const emit = () => {
  version += 1;
  snapshot = { info, version };
  subs.forEach((f) => f());
};
const subscribe = (f) => {
  subs.add(f);
  return () => subs.delete(f);
};

/** A series' or movie's TMDB details, cut down to what news needs.
 *  `seasons`: season details ({ episodes }) for the latest season(s). */
export function summarize(type, d, seasons = []) {
  if (type === "tv") {
    const episodes = seasons.flatMap((s) =>
      (s?.episodes || []).map((e) => ({
        season: e.season_number,
        episode: e.episode_number,
        name: e.name || "",
        airDate: e.air_date || null,
      })),
    );
    const n = d.next_episode_to_air;
    return {
      title: d.name || d.original_name || "",
      poster_path: d.poster_path || null,
      firstAirDate: d.first_air_date || null,
      episodes,
      next: n
        ? {
            season: n.season_number,
            episode: n.episode_number,
            airDate: n.air_date || null,
          }
        : null,
    };
  }
  return {
    title: d.title || d.original_title || "",
    poster_path: d.poster_path || null,
    releaseDate: d.release_date || null,
    status: d.status || null,
  };
}

async function fetchSummary(f, apiKey) {
  const type = f.media_type === "tv" ? "tv" : "movie";
  const d = await tmdbFetch(`/${type}/${f.tmdb_id}`, apiKey);
  if (type !== "tv") return summarize(type, d);
  // The latest aired season, and the one before it when the follow is
  // older than that season (episodes since the follow may span both).
  const last = d.last_episode_to_air?.season_number;
  const wanted = [];
  if (last != null) wanted.push(last);
  const lastSeason = (d.seasons || []).find((s) => s.season_number === last);
  const seasonStart = lastSeason?.air_date
    ? new Date(lastSeason.air_date).getTime()
    : 0;
  if (last > 1 && seasonStart > (f.since || 0)) wanted.unshift(last - 1);
  const seasons = await Promise.all(
    wanted.map((n) =>
      tmdbFetch(`/tv/${f.tmdb_id}/season/${n}`, apiKey).catch(() => null),
    ),
  );
  return summarize(type, d, seasons);
}

let running = null;

/**
 * Looks up every followed title whose summary is missing or older than
 * `maxAge`. Resolves once done (a second call meanwhile shares the run).
 */
export function refreshFollows(
  followed,
  apiKey,
  { maxAge = CHECK_EVERY_MS } = {},
) {
  if (!apiKey || !followed.length) return Promise.resolve();
  if (running) return running;
  const now = Date.now();
  const due = followed.filter(
    (f) => !info[f.media_key] || now - (info[f.media_key].at || 0) > maxAge,
  );
  if (!due.length) return Promise.resolve();
  running = (async () => {
    const BATCH = 3;
    for (let i = 0; i < due.length; i += BATCH) {
      const got = await Promise.all(
        due.slice(i, i + BATCH).map((f) =>
          fetchSummary(f, apiKey)
            .then((s) => [f.media_key, { ...s, at: Date.now() }])
            .catch(() => null),
        ),
      );
      const next = { ...info };
      for (const g of got) if (g) next[g[0]] = g[1];
      info = next;
      storage.set(INFO_KEY, info);
      emit();
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

/** The profile's follow state (dismissed / announced / asked), read fresh. */
export const getFollowState = () => storage.get(FOLLOW_STATE_KEY) || {};

/** Updates the follow state: `fn(state) → state`. */
export function updateFollowState(fn) {
  storage.set(FOLLOW_STATE_KEY, fn(getFollowState()));
  emit();
}

/** Test hook: forget the cache. */
export function _resetFollowStore(next = {}) {
  info = next;
  emit();
}

/** The followed titles, from the library lists. */
export function useFollowed() {
  const liked = useLibrary((s) => s.items[s.likedId()] || EMPTY);
  const notify = useLibrary((s) => s.items[s.followId()] || EMPTY);
  const mute = useLibrary((s) => s.items[s.muteId()] || EMPTY);
  return useMemo(
    () => followedTitles({ liked, notify, mute }),
    [liked, notify, mute],
  );
}

/**
 * { followed, fresh, upcoming, info, muted } for the active profile.
 * Re-renders when the lists, watch progress or TMDB summaries change.
 */
export function useFollowNews() {
  const followed = useFollowed();
  const watch = useLibrary((s) => s.watch);
  const profileId = useLibrary((s) => s.profileId);
  const snap = useSyncExternalStore(subscribe, () => snapshot);
  return useMemo(() => {
    const state = getFollowState();
    return {
      followed,
      info: snap.info,
      ...followNews(followed, snap.info, watch, state),
    };
    // profileId: another profile's follow state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followed, watch, snap, profileId]);
}

/** The TMDB summaries as last fetched (for checks outside React). */
export const getFollowInfo = () => info;
