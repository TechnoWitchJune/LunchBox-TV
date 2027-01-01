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
/** How long "found nowhere" is remembered for a title / episode. */
export const NOWHERE_MS = 6 * 60 * 60 * 1000;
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
      out.push({ id: RECIPE_PREFIX + s.id, url, cleanUa: !!s.cleanUserAgent });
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

/** Did the recipe sites find nothing for `key` in the last NOWHERE_MS? */
export function isNowhere(key, now = Date.now(), ls = store()) {
  const at = read(ls)[key];
  return Number.isFinite(at) && now - at < NOWHERE_MS;
}

/** Remember that no recipe site played `key`. */
export function markNowhere(key, now = Date.now(), ls = store()) {
  if (!ls || !key) return;
  const all = read(ls);
  all[key] = now;
  const keep = Object.entries(all)
    .filter(([, at]) => now - at < NOWHERE_MS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, NOWHERE_MAX);
  try {
    ls.setItem(NOWHERE_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {}
}
