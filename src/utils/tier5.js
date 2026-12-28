// Tier 5 (design §7.4): when no built-in source plays a title, offer FMHY
// streaming sites from the registry. Pure: ranking and URLs only.
//
// Ranked by heading (the kind of site; deep-linkable first), then FMHY's own tier (🌟 > ⭐ >
// plain), then page order. Navigational entries (🌐 index, ↪ section link)
// are not sites. P-Stream forks share one TMDB route, so those open the
// title itself; every other site opens on its home page.

// P-Stream forks first: they open the episode itself, the rest a home page.
const MOVIE_TV = [
  "video/p-stream-forks",
  "video/stream-aggregators",
  "video/multi-server",
  "video/dedicated-server",
  "video/free-w-ads",
];
const ANIME = ["video/anime-streaming", ...MOVIE_TV];
const P_STREAM = "video/p-stream-forks";

/** Heading ids to read, best first. */
export const tier5Headings = ({ isAnime = false } = {}) =>
  isAnime ? ANIME : MOVIE_TV;

const isWeb = (u) => /^https?:\/\//i.test(u || "");

/**
 * @param byHeading  { [headingId]: entries[] } from the registry
 * @param opts.health { [entryId]: status } (WP6); "ok"/"slow"/unknown pass
 * @returns entries, best first, one per host
 */
export function rankSites(
  byHeading,
  { isAnime = false, health = {}, limit = 8 } = {},
) {
  const out = [];
  const hosts = new Set();
  const order = tier5Headings({ isAnime });
  const bad = new Set(["dns_fail", "http_error", "unsafe"]);
  const scored = [];
  order.forEach((h, hi) => {
    for (const e of byHeading[h] || []) {
      if (e.kind !== 0 || !isWeb(e.url) || bad.has(health[e.id])) continue;
      scored.push({ e, hi });
    }
  });
  // Known slow sites after the rest of their heading.
  const slow = (e) => (health[e.id] === "slow" ? 1 : 0);
  scored.sort(
    (a, b) =>
      a.hi - b.hi ||
      slow(a.e) - slow(b.e) ||
      b.e.tier - a.e.tier ||
      a.e.ord - b.e.ord,
  );
  for (const { e } of scored) {
    let host;
    try {
      host = new URL(e.url).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    if (hosts.has(host)) continue;
    hosts.add(host);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Where to open a site for a title.
 * @param media { type: "movie"|"tv", tmdbId, seasonId?, episodeId? }
 */
export function siteUrl(entry, media) {
  if (entry.heading_id === P_STREAM && media?.tmdbId) {
    try {
      const origin = new URL(entry.url).origin;
      if (media.type === "movie")
        return `${origin}/media/tmdb-movie-${media.tmdbId}`;
      if (media.seasonId && media.episodeId)
        return `${origin}/media/tmdb-tv-${media.tmdbId}/${media.seasonId}/${media.episodeId}`;
      return `${origin}/media/tmdb-tv-${media.tmdbId}`;
    } catch {}
  }
  return entry.url;
}

export const siteHost = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
