// Every home row as data: id → { title, items, feed?, surface, onPick }.
// Shared by Home and the full-page row view (§17.5 WP6), so a row page shows
// exactly the tiles, captions, badges and quick actions the Home row does.
import { useMemo, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useHomeFeeds, FEED_ROWS } from "./useHomeFeeds";
import { newEpisodeItems, continueLabel } from "./homeRows";
import { useRatings, getRatingForItem } from "./useRatings";
import { isRestricted } from "./ageRating";
import { useLibrary } from "../store/library";
import { withIntent } from "./intent";

export const LOCAL_ROWS = new Set(["continue", "newEpisodes", "watchLater"]);

const mediaKeyOf = (item) =>
  item.media_type === "tv"
    ? item.season != null && item.episode != null
      ? `tv:${item.id}:s${item.season}e${item.episode}`
      : `tv:${item.id}`
    : `movie:${item.id}`;

/** Row titles for search (matchRows) and headers, without the feeds. */
export function rowNames(t) {
  return {
    continue: t("home.rows.continue"),
    newEpisodes: t("home.rows.newEpisodes"),
    watchLater: t("home.rows.watchLater"),
    recommended: t("home.rows.recommended"),
    trendingMovies: t("home.rows.trendingMovies"),
    trendingTV: t("home.rows.trendingTV"),
    topRated: t("home.rows.topRated"),
  };
}

/**
 * @param only  optional row id: only that row's TMDB feed is started
 */
export function useHomeRows({
  apiKey,
  offline,
  trending = [],
  trendingTV = [],
  history = [],
  watchedTitles,
  inProgress = [],
  saved = [],
  progress = {},
  episodeCache = {},
  onSelect,
  only,
}) {
  const { t } = useTranslation();
  const watch = useLibrary((s) => s.watch);

  const {
    seeds,
    hasSeeds,
    rows: feedRows,
  } = useHomeFeeds({
    apiKey,
    offline,
    trending,
    trendingTV,
    history,
    watchedTitles,
    only,
  });

  // New Episodes: shows in Watch Later or watched here, latest episode new.
  const newEpisodes = useMemo(() => {
    const series = [...saved, ...history].filter((i) => i?.media_type === "tv");
    return newEpisodeItems(series, episodeCache, watch);
  }, [saved, history, episodeCache, watch]);

  // ── Ratings (age badges / restrictions) ──────────────────────────────────
  const allItems = useMemo(
    () => [
      ...inProgress,
      ...newEpisodes,
      ...saved,
      ...FEED_ROWS.flatMap((id) => feedRows[id].items),
    ],
    [inProgress, newEpisodes, saved, feedRows],
  );
  const { ratingsMap, ageLimitSetting } = useRatings(allItems);
  const getRating = useCallback(
    (item) => getRatingForItem(item, ratingsMap),
    [ratingsMap],
  );
  const itemRestricted = useCallback(
    (item) =>
      isRestricted(getRatingForItem(item, ratingsMap).minAge, ageLimitSetting),
    [ratingsMap, ageLimitSetting],
  );
  const enrichedRatingsMap = useMemo(() => {
    const out = {};
    for (const [k, v] of Object.entries(ratingsMap)) {
      out[k] = { ...v, restricted: isRestricted(v.minAge, ageLimitSetting) };
    }
    return out;
  }, [ratingsMap, ageLimitSetting]);

  const recommendedItems = useMemo(
    () => feedRows.recommended.items.filter((i) => !itemRestricted(i)),
    [feedRows.recommended.items, itemRestricted],
  );

  const resume = useCallback(
    (item) =>
      onSelect(
        withIntent(item, {
          action: "play",
          season: item.season,
          episode: item.episode,
        }),
      ),
    [onSelect],
  );
  const playNewEpisode = useCallback(
    (item) =>
      onSelect(
        withIntent(item, {
          action: "play",
          season: item.newEpisode.season,
          episode: item.newEpisode.episode,
        }),
      ),
    [onSelect],
  );

  const continueItems = useMemo(
    () =>
      inProgress.map((item) => {
        const pk =
          item.media_type === "movie"
            ? `movie_${item.id}`
            : `tv_${item.id}_s${item.season}e${item.episode}`;
        return {
          ...item,
          _caption: continueLabel(item, watch[mediaKeyOf(item)], t),
          _progress: progress[pk] || 0,
        };
      }),
    [inProgress, watch, progress, t],
  );
  const newEpisodeTiles = useMemo(
    () =>
      newEpisodes.map((item) => ({
        ...item,
        _caption: t("home.newEpisodeCaption", {
          code: t("actions.episodeCode", {
            s: item.newEpisode.season,
            e: item.newEpisode.episode,
          }),
        }),
      })),
    [newEpisodes, t],
  );

  const rows = {
    continue: {
      title: t("home.rows.continue"),
      items: continueItems,
      surface: "continue",
      onPick: resume,
    },
    newEpisodes: {
      title: t("home.rows.newEpisodes"),
      items: newEpisodeTiles,
      surface: "home",
      onPick: playNewEpisode,
    },
    watchLater: {
      title: t("home.rows.watchLater"),
      items: saved,
      surface: "watchLater",
      onPick: onSelect,
    },
    recommended: {
      title: t("home.rows.recommended"),
      items: recommendedItems,
      feed: feedRows.recommended.feed,
      surface: "home",
      onPick: onSelect,
      hidden: !hasSeeds,
    },
    trendingMovies: {
      title: t("home.rows.trendingMovies"),
      ...feedRows.trendingMovies,
      surface: "home",
      onPick: onSelect,
    },
    trendingTV: {
      title: t("home.rows.trendingTV"),
      ...feedRows.trendingTV,
      surface: "home",
      onPick: onSelect,
    },
    topRated: {
      title: t("home.rows.topRated"),
      ...feedRows.topRated,
      surface: "home",
      onPick: onSelect,
    },
  };

  return {
    rows,
    seeds,
    watch,
    recommendedItems,
    enrichedRatingsMap,
    getRating,
    itemRestricted,
  };
}
