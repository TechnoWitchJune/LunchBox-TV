// ── The source pages to look for a stream in (Phase 4) ────────────────────────
// Every source's page URL for one title / episode, in the chain's order, for
// the stream finder (useHarvest). The same URLs the embed player would load:
// TMDB, IMDb or Kinopoisk ids as each source wants, and the anime route
// (AniList id) on sources that have one. HiAnime (async, its own resolver)
// isn't searched here; the embed player still has it.

import {
  getSourceUrl,
  getAnimeSourceUrl,
  sourceIdType,
  sourceUsesCleanUa,
  sourceSupportsAnime,
  fetchImdbId,
  fetchKinopoiskId,
} from "./api";
import { chainOrder } from "./sourceChain";
import { bestSource, sourceCacheReady } from "./sourceCache";

/**
 * @param o.sources     the title type's source list (TV_SOURCES / …)
 * @param o.type        "movie" | "tv"
 * @param o.tmdbId
 * @param o.season / o.episode   TV (after episode-group mapping)
 * @param o.tvIds       { seasonId, episodeId } | null
 * @param o.isAnime
 * @param o.anilistId   AniList id of the season / movie (anime routes)
 * @param o.animeEpisode episode number inside that AniList entry
 * @param o.dubMode     "sub" | "dub"
 * @param o.apiKey      TMDB key (IMDb id lookup)
 * @param o.titleKey    for the chain's remembered winner
 * @param o.accentColor / o.subLang   as for getSourceUrl
 * @returns {Promise<Array<{ id, url, cleanUa, expect? }>>}
 */
export async function buildHarvestTargets(o) {
  // The search orders by the show's board; wait for it to load at startup.
  await sourceCacheReady();
  const ids = chainOrder(o.sources, {
    start: o.titleKey ? bestSource(o.titleKey) : null,
    isAnime: o.isAnime,
  }).filter((id) => !o.sources.find((s) => s.id === id)?.async);
  const idFor = async (sourceId) => {
    const kind = sourceIdType(sourceId);
    if (kind === "imdb") return fetchImdbId(o.type, o.tmdbId, o.apiKey);
    if (kind === "kinopoisk")
      return fetchKinopoiskId(o.type, o.tmdbId, o.apiKey);
    return o.tmdbId;
  };
  const out = await Promise.all(
    ids.map(async (id) => {
      try {
        let url = null;
        let anime = false;
        if (o.isAnime && sourceSupportsAnime(id) && o.anilistId) {
          anime = true;
          url = getAnimeSourceUrl(
            id,
            o.anilistId,
            o.animeEpisode ?? 1,
            o.dubMode,
          );
        }
        if (!url) {
          const sid = await idFor(id);
          url = getSourceUrl(
            id,
            o.type,
            sid,
            o.season ?? null,
            o.episode ?? null,
            {},
            o.accentColor ?? null,
            o.subLang ?? null,
            o.tvIds ?? null,
          );
        }
        if (!url) return null;
        // TMDB-keyed pages say what they're for (harvest.js wrongTitle);
        // IMDb / Kinopoisk / AniList pages use other numbers.
        const tmdbKeyed = !anime && sourceIdType(id) === "tmdb";
        return {
          id,
          url,
          cleanUa: sourceUsesCleanUa(id),
          ...(tmdbKeyed
            ? {
                expect: {
                  type: o.type,
                  tmdbId: o.tmdbId,
                  ...(o.type === "tv"
                    ? { season: o.season ?? null, episode: o.episode ?? null }
                    : {}),
                },
              }
            : {}),
        };
      } catch {
        return null; // no id for this source: skip it
      }
    }),
  );
  return out.filter(Boolean);
}
