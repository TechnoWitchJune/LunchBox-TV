// The endless TMDB-backed home rows, shared by Home and the row pages
// ("See all", §17.5 WP6) so both page through the same feeds.
import { useMemo, useCallback } from "react";
import { tmdbFetch } from "./api";
import { usePagedFeed } from "./usePagedFeed";
import { weightedMerge, itemKey } from "./pagedFeed";
import { recommendationInputs } from "./recommendations";
import { useLibrary } from "../store/library";
import { ratingsFor } from "./ratings";

const TRENDING_MOVIES = [
  { media_type: "movie", paths: ["/trending/movie/week"] },
];
const TRENDING_TV = [{ media_type: "tv", paths: ["/trending/tv/week"] }];
const TOP_RATED = [
  { media_type: "movie", paths: ["/movie/top_rated"] },
  { media_type: "tv", paths: ["/tv/top_rated"] },
];

export const FEED_ROWS = [
  "recommended",
  "trendingMovies",
  "trendingTV",
  "topRated",
];

/**
 * @param only  optional row id: start just that feed (row pages)
 * @returns { seeds, rows: { [id]: { items, feed } } }
 */
export function useHomeFeeds({
  apiKey,
  offline,
  trending = [],
  trendingTV = [],
  only,
}) {
  const fetchJson = useCallback((path) => tmdbFetch(path, apiKey), [apiKey]);
  const live = !!apiKey && !offline;
  const want = (id) => live && (!only || only === id);

  // Recommended: tailored to the whole watch record (recommendations.js
  // weighs every title). The heaviest titles seed it: each one's
  // /recommendations, then /similar once those run out, merged by score so
  // what several favourites point at comes first. Nothing already played or
  // watched.
  const watch = useLibrary((s) => s.watch);
  // Cheap to recompute; the feed only restarts when its seeds change.
  // Liked titles boost (and, unwatched, seed) recommendations; disliked
  // ones will drop out once that rating exists (utils/ratings.js).
  const likedItems = useLibrary((s) => s.items[s.likedId()]);
  const recInputs = useMemo(
    () => recommendationInputs(watch, { ratings: ratingsFor(likedItems) }),
    [watch, likedItems],
  );
  const recSources = useMemo(
    () =>
      recInputs.seeds.map((s) => {
        const type = s.media_type === "tv" ? "tv" : "movie";
        return {
          media_type: type,
          weight: s.weight,
          paths: [
            `/${type}/${s.id}/recommendations`,
            `/${type}/${s.id}/similar`,
          ],
        };
      }),
    [recInputs],
  );
  const recommended = usePagedFeed({
    // Restarts when the seeds change (watched / unwatched / removed from
    // history / liked); newly excluded titles are filtered below instead.
    feedKey: `${apiKey}|${recSources.map((s) => s.paths[0]).join(",")}`,
    enabled: want("recommended") && recSources.length > 0,
    sources: recSources,
    exclude: recInputs.exclude,
    merge: weightedMerge,
    fetchJson,
  });
  // Trending page 1 comes from App (it also feeds the spotlight, cached).
  const trendingMovies = usePagedFeed({
    feedKey: trending,
    enabled: want("trendingMovies") && trending.length > 0,
    sources: TRENDING_MOVIES,
    initial: trending,
    fetchJson,
  });
  const trendingShows = usePagedFeed({
    feedKey: trendingTV,
    enabled: want("trendingTV") && trendingTV.length > 0,
    sources: TRENDING_TV,
    initial: trendingTV,
    fetchJson,
  });
  const topRated = usePagedFeed({
    feedKey: apiKey,
    enabled: want("topRated"),
    sources: TOP_RATED,
    fetchJson,
  });

  // What you've just watched leaves the row at once, without a refetch.
  const recommendedItems = useMemo(
    () =>
      recSources.length
        ? recommended.items.filter((i) => !recInputs.exclude.has(itemKey(i)))
        : [],
    [recommended.items, recInputs, recSources.length],
  );

  // Before a trending feed's first batch lands, show App's page 1.
  const trendingMovieItems = useMemo(
    () =>
      trendingMovies.items.length
        ? trendingMovies.items
        : trending.map((i) => ({ ...i, media_type: "movie" })),
    [trendingMovies.items, trending],
  );
  const trendingTVItems = useMemo(
    () =>
      trendingShows.items.length
        ? trendingShows.items
        : trendingTV.map((i) => ({ ...i, media_type: "tv" })),
    [trendingShows.items, trendingTV],
  );

  return {
    seeds: recInputs.seeds,
    hasSeeds: recSources.length > 0,
    rows: {
      recommended: { items: recommendedItems, feed: recommended },
      trendingMovies: { items: trendingMovieItems, feed: trendingMovies },
      trendingTV: { items: trendingTVItems, feed: trendingShows },
      topRated: { items: topRated.items, feed: topRated },
    },
  };
}
