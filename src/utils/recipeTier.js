// ── The recipe tier (Phase 4 F3, design §7.6) ─────────────────────────────────
// FMHY sites with no reusable embed host, searched by URL pattern ("recipe")
// in our player once the sources have given up. They come from the bundle's
// `recipes` (RECIPE_SITES), run under their own time limit, and go on the
// remembered-sources board as `fmhy:<site>` so the ones that play a show
// move up. A title none of them plays is remembered for a few hours, so
// opening it again doesn't wait a second time.

import { RECIPE_SITES } from "./api";

export const RECIPE_PREFIX = "fmhy:";
/** The whole recipe search's time limit. */
export const RECIPE_MS = 45000;
/** How long "found nowhere" is remembered for a title / episode: short
 *  after one miss (sites have bad moments, and some give nothing on a
 *  session's first visit), long once it has missed twice. */
export const NOWHERE_FIRST_MS = 30 * 60 * 1000;
export const NOWHERE_MS = 6 * 60 * 60 * 1000;
/** Misses this far apart still count together. */
const NOWHERE_MEMORY_MS = 24 * 60 * 60 * 1000;
const NOWHERE_KEY = "lbxRecipeNowhere";
const NOWHERE_MAX = 200;

export const isRecipeId = (id) =>
  typeof id === "string" && id.startsWith(RECIPE_PREFIX);

/** A recipe target's label ("fmhy:movienerds" → "MovieNerds"), or null. */
export function recipeLabel(id, sites = RECIPE_SITES) {
  if (!isRecipeId(id)) return null;
  const site = id.slice(RECIPE_PREFIX.length);
  return sites.find((s) => s.id === site)?.label ?? site;
}

/**
 * The recipe sites' pages for one title / episode.
 * @param o.type "movie" | "tv"; o.tmdbId; o.season / o.episode (TMDB numbers)
 * @returns [{ id: "fmhy:<site>", url, cleanUa }]
 */
export function buildRecipeTargets(o, sites = RECIPE_SITES) {
  if (!o?.tmdbId) return [];
  const out = [];
  for (const s of sites) {
    if (s.idType) continue; // recipes are TMDB-keyed
    let url = null;
    try {
      if (o.type === "movie") url = s.movieUrl(o.tmdbId);
      else if (s.tvUrl && o.season != null && o.episode != null)
        url = s.tvUrl(o.tmdbId, o.season, o.episode);
    } catch {}
    if (url)
      out.push({
        id: RECIPE_PREFIX + s.id,
        url,
        cleanUa: !!s.cleanUserAgent,
        // What the page is for (harvest.js wrongTitle checks streams).
        expect: {
          type: o.type,
          tmdbId: o.tmdbId,
          ...(o.type === "tv" ? { season: o.season, episode: o.episode } : {}),
        },
      });
  }
  return out;
}

// ── "Found nowhere" ───────────────────────────────────────────────────────
const store = () => {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
};
const read = (ls) => {
  try {
    return JSON.parse(ls?.getItem(NOWHERE_KEY) || "{}") || {};
  } catch {
    return {};
  }
};

// An entry is { at, misses } (older builds stored just the time: 2 misses).
const entryOf = (v) =>
  Number.isFinite(v)
    ? { at: v, misses: 2 }
    : v && Number.isFinite(v.at)
      ? v
      : null;
const holdFor = (e) => (e.misses >= 2 ? NOWHERE_MS : NOWHERE_FIRST_MS);

/** Did the recipe sites find nothing for `key` recently enough to skip them? */
export function isNowhere(key, now = Date.now(), ls = store()) {
  const e = entryOf(read(ls)[key]);
  return !!e && now - e.at < holdFor(e);
}

/** Remember that no recipe site played `key` (a second miss holds longer). */
export function markNowhere(key, now = Date.now(), ls = store()) {
  if (!ls || !key) return;
  const all = read(ls);
  const prev = entryOf(all[key]);
  const misses =
    prev && now - prev.at < NOWHERE_MEMORY_MS ? prev.misses + 1 : 1;
  all[key] = { at: now, misses };
  const keep = Object.entries(all)
    .map(([k, v]) => [k, entryOf(v)])
    .filter(([, e]) => e && now - e.at < NOWHERE_MEMORY_MS)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, NOWHERE_MAX);
  try {
    ls.setItem(NOWHERE_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {}
}
