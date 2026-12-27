// Home screen model (§17.6), pure and tested: the spotlight choice and its
// reason, row titles, the New Episodes row, Continue Watching tile labels,
// and the row names/aliases search uses (§17.5 WP6).

const DAY = 24 * 60 * 60 * 1000;
/** How long an aired episode counts as "new". */
export const NEW_EPISODE_WINDOW_MS = 14 * DAY;

const keyOf = (x) => `${x.media_type === "tv" ? "tv" : "movie"}_${x.id}`;

/**
 * Spotlight: the most recent in-progress title, else the top
 * recommendation, else trending #1.
 * @returns { item, reason: { kind: "continue"|"recommended"|"trending" } } | null
 */
export function pickSpotlight({
  inProgress = [],
  recommended = [],
  trending = [],
}) {
  if (inProgress[0])
    return { item: inProgress[0], reason: { kind: "continue" } };
  if (recommended[0]) {
    return { item: recommended[0], reason: { kind: "recommended" } };
  }
  if (trending[0])
    return {
      item: { media_type: "movie", ...trending[0] },
      reason: { kind: "trending" },
    };
  return null;
}

/**
 * New Episodes: shows you watch or have in Watch Later whose latest aired
 * episode is recent and not watched yet.
 * @param series [{ id, name, poster_path, ... }]  candidate shows
 * @param cache  { [id]: { lastEp: { season, episode, airDate } } }
 * @param watch  library watch rows keyed by media_key
 */
export function newEpisodeItems(series, cache, watch, now = Date.now()) {
  const out = [];
  const seen = new Set();
  for (const s of series) {
    if (!s || seen.has(s.id)) continue;
    seen.add(s.id);
    const last = cache?.[s.id]?.lastEp;
    if (!last?.airDate || last.season == null || last.episode == null) continue;
    const [y, m, d] = last.airDate.split("-").map(Number);
    const aired = new Date(y, m - 1, d).getTime();
    if (!(aired <= now && now - aired <= NEW_EPISODE_WINDOW_MS)) continue;
    const row = watch?.[`tv:${s.id}:s${last.season}e${last.episode}`];
    if (row?.completed) continue;
    out.push({
      ...s,
      media_type: "tv",
      newEpisode: { season: last.season, episode: last.episode },
      _aired: aired,
    });
  }
  return out.sort((a, b) => b._aired - a._aired).map(({ _aired, ...x }) => x);
}

/** "S1:E2 · 23 min left" (episodes) / "23 min left" (movies) / null. */
export function continueLabel(item, watchRow, t) {
  const parts = [];
  if (item.media_type === "tv" && item.season != null && item.episode != null)
    parts.push(t("actions.episodeCode", { s: item.season, e: item.episode }));
  const dur = watchRow?.duration_s;
  const pos = watchRow?.position_s;
  if (dur > 0 && pos > 0 && pos < dur) {
    parts.push(
      t("actions.minutesLeft", {
        count: Math.max(1, Math.round((dur - pos) / 60)),
      }),
    );
  }
  return parts.length ? parts.join(" · ") : null;
}

// ── Row search (§17.5 WP6) ──────────────────────────────────────────────────
export const ROW_ALIASES = {
  continue: ["continue", "continue watching", "resume", "in progress"],
  newEpisodes: ["new", "new episodes", "episodes"],
  watchLater: ["watch later", "saved", "later", "watchlist"],
  recommended: ["recommended", "because", "for you", "suggestions"],
  trendingMovies: ["trend", "trending", "trending movies", "movies", "popular"],
  trendingTV: ["trend", "trending", "trending series", "series", "shows", "tv"],
  topRated: ["top", "top rated", "best", "rated"],
};

/** Row ids whose name or alias matches the query (prefix-wise). */
export function matchRows(query, names = {}) {
  const q = String(query || "")
    .trim()
    .toLowerCase();
  if (q.length < 2) return [];
  return Object.keys(ROW_ALIASES).filter((id) => {
    const words = [...ROW_ALIASES[id], String(names[id] || "").toLowerCase()];
    return words.some(
      (w) => w && (w.startsWith(q) || q.startsWith(w) || w.includes(` ${q}`)),
    );
  });
}

export { keyOf as rowItemKey };
