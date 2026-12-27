// media_key ↔ upstream localStorage key conversion.
//
//   upstream ("legacy")        library.db media_key
//   movie_603            ↔     movie:603
//   tv_1396              ↔     tv:1396            (a show, e.g. in the watchlist)
//   tv_1396_s2e5         ↔     tv:1396:s2e5       (an episode)
//
// Pages still speak legacy keys (progress/watched maps, MediaCard, Player's
// progressKey); the store translates at its boundary.

const LEGACY_RE = /^(movie|tv)_(\d+)(?:_s(\d+)e(\d+))?$/;
const MEDIA_RE = /^(movie|tv):(\d+)(?::s(\d+)e(\d+))?$/;

function build(type, id, season, episode) {
  if (type === "movie" && season != null) return null;
  const info = {
    media_type: type,
    tmdb_id: Number(id),
    season: season != null ? Number(season) : null,
    episode: episode != null ? Number(episode) : null,
  };
  info.media_key =
    info.season != null
      ? `${type}:${info.tmdb_id}:s${info.season}e${info.episode}`
      : `${type}:${info.tmdb_id}`;
  info.legacy_key =
    info.season != null
      ? `${type}_${info.tmdb_id}_s${info.season}e${info.episode}`
      : `${type}_${info.tmdb_id}`;
  return info;
}

/** Parse a legacy key. Returns media info or null if unrecognised. */
export function parseLegacyKey(key) {
  const m = LEGACY_RE.exec(String(key));
  return m ? build(m[1], m[2], m[3], m[4]) : null;
}

/** Parse a media_key. Returns media info or null if unrecognised. */
export function parseMediaKey(key) {
  const m = MEDIA_RE.exec(String(key));
  return m ? build(m[1], m[2], m[3], m[4]) : null;
}

export const legacyToMediaKey = (key) => parseLegacyKey(key)?.media_key ?? null;
export const mediaToLegacyKey = (key) => parseMediaKey(key)?.legacy_key ?? null;

/** Show-level media_key for an episode key ('tv:1396:s1e2' → 'tv:1396'). */
export const showKeyOf = (mediaKey) => {
  const info = parseMediaKey(mediaKey);
  return info ? `${info.media_type}:${info.tmdb_id}` : null;
};
