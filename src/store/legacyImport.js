// One-time import of upstream (Streambert) localStorage data into a profile
// named "Me" (design §8.2). Pure: reads through `read(key)` and returns the
// normalised payload repo.importLegacy() expects. localStorage itself is left
// untouched, so a rollback to an older build still finds its data.

import { parseLegacyKey } from "../utils/mediaKey";
import { PROFILE_KEYS } from "../utils/settingsScope";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * @param {(key: string) => any} read  returns the parsed value or null
 * @returns {{ payload, skipped: string[] }}  skipped = unrecognised keys
 */
export function buildLegacyPayload(read) {
  const skipped = [];
  const watch = new Map(); // media_key → row
  const meta = new Map(); // media_key → entry

  const rowFor = (info) => {
    let row = watch.get(info.media_key);
    if (!row) {
      row = {
        media_key: info.media_key,
        tmdb_id: info.tmdb_id,
        media_type: info.media_type,
        season: info.season,
        episode: info.episode,
        progress: 0,
        completed: false,
        in_history: false,
        last_played: 0,
      };
      watch.set(info.media_key, row);
    }
    return row;
  };

  const addMeta = (entry) => {
    const prev = meta.get(entry.media_key) || {};
    const merged = { ...prev };
    for (const [k, v] of Object.entries(entry)) {
      if (v !== undefined && v !== null && v !== "") merged[k] = v;
    }
    meta.set(entry.media_key, merged);
  };

  // progress: { legacyKey: pct }
  const progress = read("progress");
  if (isObj(progress)) {
    for (const [k, pct] of Object.entries(progress)) {
      const info = parseLegacyKey(k);
      if (!info || (info.media_type === "tv" && info.season == null)) {
        skipped.push(`progress:${k}`);
        continue;
      }
      const n = Number(pct);
      rowFor(info).progress = Number.isFinite(n) ? n : 0;
    }
  }

  // watched: { legacyKey: true }
  const watched = read("watched");
  if (isObj(watched)) {
    for (const [k, v] of Object.entries(watched)) {
      if (!v) continue;
      const info = parseLegacyKey(k);
      if (!info || (info.media_type === "tv" && info.season == null)) {
        skipped.push(`watched:${k}`);
        continue;
      }
      rowFor(info).completed = true;
    }
  }

  // history: [{ id, title, poster_path, media_type, watchedAt, season, episode, episodeName }]
  const history = read("history");
  if (Array.isArray(history)) {
    for (const h of history) {
      if (!isObj(h) || !h.id) continue;
      const type = h.media_type === "tv" ? "tv" : "movie";
      const key =
        type === "tv"
          ? `tv_${h.id}_s${h.season}e${h.episode}`
          : `movie_${h.id}`;
      const info = parseLegacyKey(key);
      if (!info || (type === "tv" && info.season == null)) {
        skipped.push(`history:${key}`);
        continue;
      }
      const row = rowFor(info);
      row.in_history = true;
      const at = Number(h.watchedAt);
      if (Number.isFinite(at) && at > row.last_played) row.last_played = at;

      // Upstream history titles are the show's (or movie's) title.
      addMeta({
        media_key: `${type}:${info.tmdb_id}`,
        tmdb_id: info.tmdb_id,
        media_type: type,
        title: h.title,
        poster_path: h.poster_path,
      });
      if (type === "tv" && h.episodeName) {
        addMeta({
          media_key: info.media_key,
          tmdb_id: info.tmdb_id,
          media_type: "tv",
          episode_name: h.episodeName,
        });
      }
    }
  }

  // saved: { legacyKey: { id, title, poster_path, media_type, vote_average, year } }
  // savedOrder: [legacyKey] | null (null = insertion order)
  const saved = read("saved");
  const watchlist = [];
  if (isObj(saved)) {
    const order = read("savedOrder");
    const keys = Array.isArray(order)
      ? [
          ...order.filter((k) => k in saved),
          ...Object.keys(saved).filter((k) => !order.includes(k)),
        ]
      : Object.keys(saved);
    for (const k of keys) {
      const info = parseLegacyKey(k);
      if (!info || info.season != null) {
        skipped.push(`saved:${k}`);
        continue;
      }
      watchlist.push({
        media_key: info.media_key,
        tmdb_id: info.tmdb_id,
        media_type: info.media_type,
      });
      const s = saved[k] || {};
      addMeta({
        media_key: info.media_key,
        tmdb_id: info.tmdb_id,
        media_type: info.media_type,
        title: s.title,
        poster_path: s.poster_path,
        year: s.year,
        vote_average: s.vote_average,
      });
    }
  }

  const settings = {};
  for (const key of PROFILE_KEYS) {
    const v = read(key);
    if (v !== null && v !== undefined) settings[key] = v;
  }

  return {
    payload: {
      name: "Me",
      watch: [...watch.values()],
      watchlist,
      settings,
      meta: [...meta.values()],
    },
    skipped,
  };
}

/** True if there is any upstream data worth importing. */
export function hasLegacyData(read) {
  return ["progress", "watched", "history", "saved", ...PROFILE_KEYS].some(
    (k) => read(k) !== null && read(k) !== undefined,
  );
}
