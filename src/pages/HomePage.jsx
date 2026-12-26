import { recommendationInputs } from "../utils/recommendations";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import MediaCard from "../components/MediaCard";
import TrendingCarousel from "../components/TrendingCarousel";
import { PlayIcon, StarIcon } from "../components/Icons";
import { imgUrl, tmdbFetch } from "../utils/api";
import { useRatings, getRatingForItem } from "../utils/useRatings";
import { isRestricted } from "../utils/ageRating";
import { storage } from "../utils/storage";
import { loadHomeLayout, loadHomeViewMode } from "../utils/homeLayout";
import { usePagedFeed } from "../utils/usePagedFeed";

const TRENDING_MOVIES = [
  { media_type: "movie", paths: ["/trending/movie/week"] },
];
const TRENDING_TV = [{ media_type: "tv", paths: ["/trending/tv/week"] }];
const TOP_RATED = [
  { media_type: "movie", paths: ["/movie/top_rated"] },
  { media_type: "tv", paths: ["/tv/top_rated"] },
];

// List view: rows stack vertically, so an endless row in the middle would
// bury every row below it. Only the bottom row loads on scroll; the others
// get a button.
function LoadMoreSentinel({ onVisible }) {
  const ref = useRef(null);
  const cb = useRef(onVisible);
  cb.current = onVisible;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([e]) => e.isIntersecting && cb.current(),
      { root: document.querySelector(".main"), rootMargin: "600px 0px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return <div ref={ref} className="load-more-sentinel" aria-hidden="true" />;
}

export default function HomePage({
  trending,
  trendingTV,
  loading,
  onSelect,
  progress,
  inProgress,
  offline,
  onRetry,
  watched,
  onMarkWatched,
  onMarkUnwatched,
  history,
  watchedTitles,
  apiKey,
}) {
  const { t } = useTranslation();
  const hero = trending[0];

  // Load layout config (order + visibility) once on mount
  const [layout] = useState(() => loadHomeLayout());
  const { order: rowOrder, visible: rowVisible } = layout;

  const [viewMode] = useState(() => loadHomeViewMode());

  const fetchJson = useCallback((path) => tmdbFetch(path, apiKey), [apiKey]);
  const live = !!apiKey && !offline;

  // Recommended: each seed's /recommendations, then its /similar once those
  // run out, interleaved; nothing this profile already played or watched.
  const recInputs = useMemo(
    () => recommendationInputs(history, watchedTitles),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [history?.length, watchedTitles?.length],
  );
  const recSources = useMemo(
    () =>
      recInputs.seeds.map((s) => {
        const type = s.media_type === "tv" ? "tv" : "movie";
        return {
          media_type: type,
          paths: [
            `/${type}/${s.id}/recommendations`,
            `/${type}/${s.id}/similar`,
          ],
        };
      }),
    [recInputs],
  );
  const recommended = usePagedFeed({
    feedKey: `${apiKey}|${recSources.map((s) => s.paths[0]).join(",")}|${recInputs.exclude.size}`,
    enabled: live && recSources.length > 0,
    sources: recSources,
    exclude: recInputs.exclude,
    fetchJson,
  });

  // Trending: page 1 comes from App (it also feeds the hero and is cached).
  const trendingMovies = usePagedFeed({
    feedKey: trending, // a new array whenever App refetches (e.g. language)
    enabled: live && trending.length > 0,
    sources: TRENDING_MOVIES,
    initial: trending,
    fetchJson,
  });
  const trendingShows = usePagedFeed({
    feedKey: trendingTV,
    enabled: live && trendingTV.length > 0,
    sources: TRENDING_TV,
    initial: trendingTV,
    fetchJson,
  });
  const topRated = usePagedFeed({
    feedKey: apiKey,
    enabled: live,
    sources: TOP_RATED,
    fetchJson,
  });

  const recommendedItems = recommended.items;
  const topRatedItems = topRated.items;
  // Before the feeds' first batch lands, show App's page 1 directly.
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

  // All items for batch ratings fetch
  const allItems = useMemo(
    () => [
      ...inProgress,
      ...trendingMovieItems,
      ...trendingTVItems,
      ...recommendedItems,
      ...topRatedItems,
    ],
    [
      inProgress,
      trendingMovieItems,
      trendingTVItems,
      recommendedItems,
      topRatedItems,
    ],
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

  // Enrich ratingsMap with restricted flag for carousels
  const enrichedRatingsMap = useMemo(() => {
    const out = {};
    for (const [k, v] of Object.entries(ratingsMap)) {
      out[k] = { ...v, restricted: isRestricted(v.minAge, ageLimitSetting) };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ratingsMap, ageLimitSetting]);

  // Filter recommended items that exceed age limit setting
  const filteredRecommendedItems = useMemo(() => {
    return recommendedItems.filter((item) => !itemRestricted(item));
  }, [recommendedItems, itemRestricted]);

  const pagedRows = {
    recommended: { items: filteredRecommendedItems, feed: recommended },
    trendingMovies: { items: trendingMovieItems, feed: trendingMovies },
    trendingTV: { items: trendingTVItems, feed: trendingShows },
    topRated: { items: topRatedItems, feed: topRated },
  };
  // The bottom-most row on screen may load on scroll (see LoadMoreSentinel).
  const lastRowId = [...rowOrder].reverse().find((id) => {
    if (!rowVisible[id]) return false;
    if (id === "continue") return inProgress.length > 0;
    return pagedRows[id]?.items.length > 0;
  });

  return (
    <div className="fade-in">
      {/* ── Offline ── */}
      {offline && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            minHeight: "60vh",
            gap: 16,
            color: "var(--text2)",
          }}
        >
          <div style={{ fontSize: 48 }}>📡</div>
          <div style={{ fontSize: 20, fontWeight: 600, color: "var(--text)" }}>
            {t("home.offline.title")}
          </div>
          <div style={{ fontSize: 14, color: "var(--text3)" }}>
            {t("home.offline.text")}
          </div>
          <button
            className="btn btn-primary"
            style={{ marginTop: 8 }}
            onClick={onRetry}
          >
            {t("home.offline.retry")}
          </button>
        </div>
      )}

      {!offline && loading && (
        <div className="loader">
          <div className="spinner" />
        </div>
      )}

      {/* ── Hero (always first) ── */}
      {!loading && hero && (
        <div className="hero">
          <div
            className="hero-bg"
            style={{
              backgroundImage: hero.backdrop_path
                ? `url(${imgUrl(hero.backdrop_path, "original")})`
                : undefined,
            }}
          />
          <div className="hero-gradient" />
          <div className="hero-content">
            <div className="hero-type">{t("home.heroType")}</div>
            <div className="hero-title">{hero.title || hero.name}</div>
            <div className="hero-meta">
              <span className="hero-rating">
                <StarIcon /> {hero.vote_average?.toFixed(1)}
              </span>
              <span>{hero.release_date?.slice(0, 4)}</span>
            </div>
            <div className="hero-overview">{hero.overview}</div>
            <div className="hero-actions">
              <button
                className="btn btn-primary"
                onClick={() => onSelect(hero)}
              >
                <PlayIcon /> {t("home.watchNow")}
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => onSelect(hero)}
              >
                {t("home.moreInfo")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Rows in user-configured order ── */}
      {rowOrder.map((id) => {
        if (!rowVisible[id]) return null;

        if (id === "continue") {
          if (inProgress.length === 0) return null;
          return (
            <div key="continue" className="section">
              <div className="section-title">{t("home.rows.continue")}</div>
              <div className="cards-grid">
                {inProgress.map((item) => {
                  const pk =
                    item.media_type === "movie"
                      ? `movie_${item.id}`
                      : `tv_${item.id}_s${item.season}e${item.episode}`;
                  const r = getRating(item);
                  const restr = itemRestricted(item);
                  return (
                    <MediaCard
                      key={`${item.media_type}_${item.id}`}
                      item={item}
                      onClick={() => onSelect(item)}
                      progress={progress[pk] || 0}
                      watched={watched}
                      onMarkWatched={onMarkWatched}
                      onMarkUnwatched={onMarkUnwatched}
                      ageRating={r.cert}
                      restricted={restr}
                    />
                  );
                })}
              </div>
            </div>
          );
        }

        const row = pagedRows[id];
        if (!row || row.items.length === 0) return null;
        const { items, feed } = row;
        const title = t(`home.rows.${id}`);

        if (viewMode !== "list") {
          return (
            <TrendingCarousel
              key={id}
              items={items}
              title={title}
              onSelect={onSelect}
              ratingsMap={enrichedRatingsMap}
              hasMore={feed.hasMore}
              onNearEnd={feed.loadMore}
            />
          );
        }

        // List view: a flat cards-grid
        return (
          <div key={id} className="section" data-row={id}>
            <div className="section-title">{title}</div>
            <div className="cards-grid">
              {items.map((item) => {
                const type = item.media_type === "tv" ? "tv" : "movie";
                const rk = `${type}_${item.id}`;
                const rd = enrichedRatingsMap[rk] || {};
                return (
                  <MediaCard
                    key={`${item.media_type}_${item.id}`}
                    item={item}
                    onClick={() => onSelect(item)}
                    progress={0}
                    watched={watched}
                    onMarkWatched={onMarkWatched}
                    onMarkUnwatched={onMarkUnwatched}
                    ageRating={rd.cert}
                    restricted={rd.restricted}
                  />
                );
              })}
            </div>
            {feed.hasMore &&
              (id === lastRowId ? (
                <LoadMoreSentinel onVisible={feed.loadMore} />
              ) : (
                <div className="load-more-row">
                  <button
                    className="btn btn-secondary load-more-btn"
                    onClick={feed.loadMore}
                    disabled={feed.loading}
                  >
                    {feed.loading ? t("home.loadingMore") : t("home.showMore")}
                  </button>
                </div>
              ))}
          </div>
        );
      })}
    </div>
  );
}
