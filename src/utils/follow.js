// Follows: new-episode and release news (design §16.3). Pure logic; the
// TMDB checks live in store/follow.js and the UI reads both.
//
// Followed = liked series + "Notify me" titles (unreleased when added),
// minus muted ones. A follow's `since` is when it was added to its list:
// only an episode that airs (or a movie released) after that is news. News
// clears once it's 75% watched, or when it's dismissed (✕).

export const SEEN_PCT = 75;
export const FOLLOW_STATE_KEY = "followState";

const DAY = 24 * 60 * 60 * 1000;

/** "2026-12-27" → that day's local midnight (ms); null for no date. */
export function dayOf(date) {
  if (!date || typeof date !== "string") return null;
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d).getTime();
}

const startOfDay = (ms) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Calendar days from date ("YYYY-MM-DD") to `now`'s day: 0 today, 1 yesterday. */
export const daysSince = (date, now = Date.now()) =>
  Math.round((startOfDay(now) - dayOf(date)) / 86400000);

/**
 * Not out yet: a movie before its release date, a series before its first
 * episode airs. With TMDB details, their status counts too (a movie that
 * isn't "Released"; a series with no aired episode).
 */
export function isUnreleased(item, details = null, now = Date.now()) {
  if (!item) return false;
  const tv = (item.media_type || details?.media_type) === "tv";
  const today = startOfDay(now);
  const date = tv
    ? details?.first_air_date || item.first_air_date
    : details?.release_date || item.release_date;
  const day = dayOf(date);
  if (day != null && day > today) return true;
  if (details) {
    if (tv) return !details.last_episode_to_air && !details.first_air_date;
    return !!details.status && details.status !== "Released" && day == null;
  }
  return false;
}

const keyOf = (i) => i.media_key;

/**
 * The titles being followed, from the profile's lists:
 *   liked:  Liked playlist items (only series are followed)
 *   notify: the "Notify me" list (series or movies)
 *   mute:   series muted for news (they stay liked)
 * → [{ media_key, tmdb_id, media_type, since, via: "liked" | "notify" }]
 */
export function followedTitles({ liked = [], notify = [], mute = [] }) {
  const muted = new Set(mute.map(keyOf));
  const out = new Map();
  const add = (i, via) => {
    if (!i?.media_key || muted.has(i.media_key)) return;
    const prev = out.get(i.media_key);
    const since = i.added || 0;
    if (prev && prev.since <= since) return;
    out.set(i.media_key, {
      media_key: i.media_key,
      tmdb_id: i.tmdb_id,
      media_type: i.media_type,
      since,
      via: prev?.via === "notify" ? "notify" : via,
    });
  };
  for (const i of notify) add(i, "notify");
  for (const i of liked) if (i.media_type === "tv") add(i, "liked");
  return [...out.values()];
}

export const episodeKey = (tmdbId, season, episode) =>
  `tv:${tmdbId}:s${season}e${episode}`;

/** Watched far enough to count as seen (or marked watched). */
export function isSeen(watch, key) {
  const w = watch?.[key];
  return !!w && (!!w.completed || (w.progress || 0) >= SEEN_PCT);
}

/**
 * What's new and what's coming for the followed titles.
 *   info:  { [media_key]: TMDB summary } (store/follow.js `summarize`)
 *   watch: library watch rows by media_key
 *   state: { dismissed: { key: ms } }
 * → { fresh: [...], upcoming: [...] }
 *   fresh:    { media_key, tmdb_id, media_type, title, poster_path,
 *               episodes: [{ season, episode, name, airDate, key }] (tv,
 *               oldest first) | releaseDate (movie), key, latest }
 *   upcoming: { media_key, tmdb_id, media_type, title, poster_path, airDate,
 *               season?, episode? } soonest first
 */
export function followNews(
  followed,
  info,
  watch,
  state = {},
  now = Date.now(),
) {
  const today = startOfDay(now);
  const dismissed = state.dismissed || {};
  const fresh = [];
  const upcoming = [];
  for (const f of followed) {
    const d = info?.[f.media_key];
    if (!d) continue;
    const sinceDay = startOfDay(f.since || 0);
    const base = {
      media_key: f.media_key,
      tmdb_id: f.tmdb_id,
      media_type: f.media_type,
      title: d.title,
      poster_path: d.poster_path || null,
    };
    if (f.media_type === "tv") {
      const episodes = (d.episodes || [])
        .map((e) => ({
          ...e,
          key: episodeKey(f.tmdb_id, e.season, e.episode),
        }))
        .filter((e) => {
          const day = dayOf(e.airDate);
          return (
            day != null &&
            day <= today &&
            day > sinceDay &&
            !isSeen(watch, e.key) &&
            !dismissed[e.key]
          );
        })
        .sort((a, b) => a.season - b.season || a.episode - b.episode);
      if (episodes.length) {
        fresh.push({
          ...base,
          episodes,
          key: episodes[0].key,
          latest: Math.max(...episodes.map((e) => dayOf(e.airDate))),
        });
      }
      const next = d.next;
      if (next && dayOf(next.airDate) > today) {
        upcoming.push({
          ...base,
          season: next.season,
          episode: next.episode,
          airDate: next.airDate,
        });
      }
    } else {
      const day = dayOf(d.releaseDate);
      const released =
        day != null && day <= today && (!d.status || d.status === "Released");
      if (
        released &&
        day > sinceDay &&
        !isSeen(watch, f.media_key) &&
        !dismissed[f.media_key]
      ) {
        fresh.push({
          ...base,
          releaseDate: d.releaseDate,
          key: f.media_key,
          latest: day,
        });
      } else if (!released) {
        upcoming.push({ ...base, airDate: d.releaseDate || null });
      }
    }
  }
  fresh.sort((a, b) => b.latest - a.latest);
  upcoming.sort(
    (a, b) => (dayOf(a.airDate) ?? Infinity) - (dayOf(b.airDate) ?? Infinity),
  );
  return { fresh, upcoming };
}

/** Every news key (each new episode, each released movie). */
export const newsKeys = (fresh) =>
  fresh.flatMap((f) => (f.episodes ? f.episodes.map((e) => e.key) : [f.key]));

/** News not yet announced in a startup toast (`state.notified`). */
export function unannounced(fresh, state = {}) {
  const seen = state.notified || {};
  return fresh.filter((f) =>
    (f.episodes ? f.episodes.map((e) => e.key) : [f.key]).some((k) => !seen[k]),
  );
}

/** `state` with every key of `fresh` marked as announced (and old marks
 *  pruned, so the setting doesn't grow forever). */
export function markAnnounced(state = {}, fresh, now = Date.now()) {
  const notified = prune({ ...(state.notified || {}) }, now);
  for (const k of newsKeys(fresh)) notified[k] = now;
  return { ...state, notified };
}

/** `state` with `keys` dismissed (or restored, `on` false). */
export function setDismissed(state = {}, keys, on = true, now = Date.now()) {
  const dismissed = prune({ ...(state.dismissed || {}) }, now);
  for (const k of keys) {
    if (on) dismissed[k] = now;
    else delete dismissed[k];
  }
  return { ...state, dismissed };
}

/** Marks older than this are dropped: the news is long gone by then. */
const KEEP_MS = 365 * DAY;
function prune(map, now) {
  for (const [k, at] of Object.entries(map))
    if (now - at > KEEP_MS) delete map[k];
  return map;
}

/** Whether the "Like this show to get new episodes?" prompt was shown. */
export const wasAsked = (state = {}, mediaKey) => !!state.asked?.[mediaKey];
export const markAsked = (state = {}, mediaKey, now = Date.now()) => ({
  ...state,
  asked: { ...(state.asked || {}), [mediaKey]: now },
});

/** The startup toast's text for news `fresh` (newest first). */
export function newsToastText(fresh, t) {
  const n = newsKeys(fresh).length;
  const first = fresh[0];
  const ep = first.episodes?.[0];
  if (n > 1)
    return t("library.news.toastMany", { count: n, title: first.title });
  return ep
    ? t("library.news.toastOne", {
        title: first.title,
        code: t("actions.episodeCode", { s: ep.season, e: ep.episode }),
      })
    : t("library.news.toastMovie", { title: first.title });
}
