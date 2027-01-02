// ── Which episode the sources get (Phase 4 speed-ups) ────────────────────────
// A series' seasons and episodes as the app shows them can differ from
// TMDB's, and from what the sources serve:
//   - episode groups (EPISODE_GROUP_IDS, e.g. Money Heist's Netflix order):
//     the group's order is shown, and the sources get the group's numbers;
//   - anime: AniList's seasons can split one TMDB season into several
//     (Frieren), or add seasons TMDB lumps together; anime routes take the
//     AniList season's id and the episode number inside it.
// The pure parts here are what TVPage shows and plays; loadShow() and
// resolveEpisode() fetch the same data on their own (Home's banner, the next
// season's first episode) so a search started there finds the same pages
// the player would.

import {
  tmdbFetch,
  fetchAnilistData,
  buildAnilistSeasons,
  fetchEpisodeGroup,
  isAnimeContent,
} from "./api";
import {
  EPISODE_GROUP_IDS,
  applyEpisodeMapping,
  buildEpisodeGroupMap,
} from "./episodeMappings";

/** TMDB's real seasons (no specials). */
export const realSeasons = (details) =>
  (details?.seasons || []).filter((s) => s.season_number > 0);

/** Show AniList's seasons instead of TMDB's? */
export const usesAnilistSeasons = ({ isAnime, anilistSeasons, tmdbSeasons }) =>
  !!(
    isAnime &&
    anilistSeasons?.length > 0 &&
    (tmdbSeasons.length <= 1 || anilistSeasons.length > tmdbSeasons.length)
  );

/** The TMDB season to fetch for shown season `season` (no episode group). */
export const tmdbSeasonFor = ({
  isAnime,
  anilistSeasons,
  tmdbSeasons,
  season,
}) =>
  // AniList seasons on a single-season show: always TMDB S1.
  isAnime && anilistSeasons?.length > 0 && tmdbSeasons.length <= 1 ? 1 : season;

/** An episode group's seasons, in order: [{ season_number, name, episode_count }]. */
export function groupSeasons(groupData) {
  if (!groupData?.groups) return null;
  return [...groupData.groups]
    .sort((a, b) => a.order - b.order)
    .map((g, i) => ({
      season_number: i + 1,
      name: g.name || `Season ${i + 1}`,
      episode_count: (g.episodes || []).length,
    }));
}

/** Shown season `season`'s episodes from an episode group (TMDB's numbers kept). */
export function groupEpisodes(groupData, season) {
  if (!groupData?.groups) return null;
  const sorted = [...groupData.groups].sort((a, b) => a.order - b.order);
  const group = sorted[season - 1];
  if (!group) return null;
  return [...(group.episodes || [])]
    .sort((a, b) => a.order - b.order)
    .map((ep, i) => ({
      ...ep,
      episode_number: i + 1, // shown number within this group-season
      _tmdbSeason: ep.season_number, // TMDB's, for the player
      _tmdbAbsolute: ep.episode_number,
    }));
}

/**
 * AniList seasons over one TMDB season: shown season `season`'s slice of
 * TMDB's episodes, renumbered from 1 (TMDB's number kept).
 */
export function sliceAnilistEpisodes(
  rawEpisodes,
  { useAnilist, tmdbSeasonCount, anilistSeasons, season },
) {
  if (!useAnilist || !rawEpisodes) return rawEpisodes;
  if (tmdbSeasonCount > 1) return rawEpisodes;
  let offset = 0;
  for (const s of anilistSeasons) {
    if (s.seasonNum < season) offset += s.episodes || 0;
  }
  const count =
    anilistSeasons.find((s) => s.seasonNum === season)?.episodes ||
    rawEpisodes.length;
  return rawEpisodes.slice(offset, offset + count).map((ep, i) => ({
    ...ep,
    episode_number: i + 1,
    _tmdbAbsolute: ep.episode_number,
  }));
}

/**
 * What a shown episode is to the sources.
 * @param o.ep         the shown episode (from groupEpisodes /
 *                     sliceAnilistEpisodes / TMDB), or null
 * @param o.season     the shown season
 * @param o.seasonData the TMDB season fetched for it (null with a group)
 * @returns {{ season, episode, tvIds }}  tvIds: TMDB season / episode ids,
 *   only when the episode plays under its own TMDB numbers
 */
export function sourceEpisode({ tmdbId, ep, season, groupMap, seasonData }) {
  if (!ep) return { season, episode: undefined, tvIds: null };
  const mapped = applyEpisodeMapping(
    tmdbId,
    ep._tmdbSeason ?? season,
    ep._tmdbAbsolute ?? ep.episode_number,
    groupMap,
  );
  const tvIds =
    seasonData?.id &&
    ep.id &&
    seasonData.season_number === mapped.season &&
    ep.season_number === mapped.season &&
    ep.episode_number === mapped.episode
      ? { seasonId: seasonData.id, episodeId: ep.id }
      : null;
  return { season: mapped.season, episode: mapped.episode, tvIds };
}

/** The AniList id anime routes take for shown season `season`. */
export const anilistIdFor = ({ anilistSeasons, anilistData, season }) =>
  anilistSeasons?.find((s) => s.seasonNum === season)?.id ??
  anilistData?.id ??
  null;

/**
 * The date AniList's match is picked by: TMDB's own (the details), else the
 * route item's (it can lack one: a saved item, a deep link).
 */
export const animeDate = (item, details) =>
  details?.first_air_date ||
  details?.release_date ||
  item?.first_air_date ||
  item?.release_date ||
  item?.year ||
  null;

/**
 * The title AniList is searched by: the route item's (as the page shows it),
 * else TMDB's (a saved item can lack one).
 */
export const animeTitle = (item, details) =>
  item?.name ||
  item?.title ||
  details?.name ||
  details?.title ||
  details?.original_name ||
  details?.original_title ||
  "";

// ── Fetching it all, outside TVPage ──────────────────────────────────────────

/**
 * Everything about a series the mapping needs (TMDB details, its episode
 * group, AniList), from the same caches TVPage uses.
 * @param item  the route's item (title / dates as TVPage reads them)
 */
export async function loadShow(item, apiKey) {
  const details = await tmdbFetch(`/tv/${item.id}`, apiKey);
  const isAnime = isAnimeContent(item, details);
  const groupId = EPISODE_GROUP_IDS[Number(item.id)];
  const groupData = groupId
    ? await fetchEpisodeGroup(groupId, apiKey).catch(() => null)
    : null;
  let anilistData = null;
  let anilistSeasons = null;
  if (isAnime) {
    anilistData = await fetchAnilistData(
      animeTitle(item, details),
      "ANIME",
      item.id,
      { date: animeDate(item, details), kind: "tv" },
    ).catch(() => null);
    const seasons = buildAnilistSeasons(anilistData);
    if (seasons?.length) anilistSeasons = seasons;
  }
  return {
    id: item.id,
    details,
    isAnime,
    groupData,
    groupMap: groupData ? buildEpisodeGroupMap(groupData) : null,
    anilistData,
    anilistSeasons,
    tmdbSeasons: realSeasons(details),
  };
}

/** A shown season's episodes, as TVPage lists them. */
export async function loadSeasonEpisodes(show, season, apiKey) {
  if (show.groupData)
    return {
      episodes: groupEpisodes(show.groupData, season) || [],
      seasonData: null,
    };
  const seasonData = await tmdbFetch(
    `/tv/${show.id}/season/${tmdbSeasonFor({ ...show, season })}`,
    apiKey,
  );
  const episodes =
    sliceAnilistEpisodes(seasonData?.episodes, {
      useAnilist: usesAnilistSeasons(show),
      tmdbSeasonCount: show.tmdbSeasons.length,
      anilistSeasons: show.anilistSeasons,
      season,
    }) || [];
  return { episodes, seasonData };
}

/**
 * Shown S`season` E`episode` of `show` (loadShow), for buildHarvestTargets.
 * @returns {Promise<null | { ep, season, episode, tvIds, anilistId,
 *   animeEpisode, runtimeS }>}  null: no such episode
 */
export async function resolveEpisode(show, season, episode, apiKey) {
  const { episodes, seasonData } = await loadSeasonEpisodes(
    show,
    season,
    apiKey,
  );
  const ep = episodes.find((e) => e.episode_number === episode);
  if (!ep) return null;
  const src = sourceEpisode({
    tmdbId: show.id,
    ep,
    season,
    groupMap: show.groupMap,
    seasonData,
  });
  return {
    ep,
    ...src,
    anilistId: anilistIdFor({ ...show, season }),
    animeEpisode: ep.episode_number,
    runtimeS:
      (ep.runtime || show.details?.episode_run_time?.[0] || 0) * 60 || null,
  };
}
