// A home row as a full page (§17.5 WP6): opened from a row's "See all" link
// or a row result in search, never by browsing. Same tiles, same quick
// actions, endless where the row is. Rows hidden on Home still open here.
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import MediaCard from "../components/MediaCard";
import { useHomeRows, LOCAL_ROWS } from "../utils/useHomeRows";
import { HOME_ROWS } from "../utils/homeLayout";

export default function RowPage({
  id,
  apiKey,
  offline,
  trending,
  trendingTV,
  history,
  watchedTitles,
  inProgress,
  saved,
  progress,
  episodeCache,
  watched,
  onSelect,
  onRetry,
}) {
  const { t } = useTranslation();
  const known = HOME_ROWS.some((r) => r.id === id);
  const { rows, enrichedRatingsMap, getRating, itemRestricted } = useHomeRows({
    apiKey,
    offline,
    trending,
    trendingTV,
    history,
    watchedTitles,
    inProgress,
    saved,
    progress,
    episodeCache,
    onSelect,
    only: id,
  });
  const row = known ? rows[id] : null;
  const feed = row?.feed;
  const needsNet = known && !LOCAL_ROWS.has(id);

  // Endless: load the next batch when the sentinel nears the viewport.
  const sentinel = useRef(null);
  const loadMore = feed?.loadMore;
  const hasMore = !!feed?.hasMore;
  const busy = !!feed?.loading;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || !loadMore) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !busy) loadMore();
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore, busy, row?.items.length]);

  if (!row) {
    return (
      <div className="fade-in library-header" data-row-page="missing">
        <div className="library-title">{t("rowPage.notFound")}</div>
      </div>
    );
  }

  const items = row.items;
  let state = null;
  if (needsNet && (offline || !apiKey)) {
    state = (
      <div className="home-state-card" role="status" data-state="offline">
        <div className="home-state-text">
          {offline ? t("home.offline.text") : t("home.noToken.text")}
        </div>
        {offline && onRetry && (
          <button className="btn btn-primary" onClick={onRetry}>
            {t("home.offline.retry")}
          </button>
        )}
      </div>
    );
  } else if (!items.length && feed?.error) {
    state = (
      <div className="home-error-card" role="alert">
        <span>{t("home.rowError")}</span>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={feed.retry}
        >
          {t("home.offline.retry")}
        </button>
      </div>
    );
  } else if (!items.length && !busy) {
    state = <div className="library-sub">{t("rowPage.empty")}</div>;
  }

  return (
    <div className="fade-in row-page" data-row-page={id}>
      <div className="library-header">
        <div className="library-title">{row.title}</div>
        {items.length > 0 && (
          <div className="library-sub">
            {t("rowPage.count", { count: items.length })}
            {hasMore ? "+" : ""}
          </div>
        )}
      </div>
      {state}
      {items.length > 0 && (
        <div className="cards-grid row-page-grid">
          {items.map((item) => {
            const type = item.media_type === "tv" ? "tv" : "movie";
            const rd = enrichedRatingsMap[`${type}_${item.id}`] || {};
            return (
              <MediaCard
                key={`${item.media_type}_${item.id}_${item.season ?? ""}_${item.episode ?? ""}`}
                item={item}
                onClick={() => row.onPick(item)}
                progress={item._progress || 0}
                caption={item._caption}
                watched={watched}
                ageRating={rd.cert ?? getRating(item).cert}
                restricted={rd.restricted ?? itemRestricted(item)}
                surface={row.surface}
              />
            );
          })}
        </div>
      )}
      {items.length > 0 && feed?.error && (
        <div className="home-error-card" role="alert">
          <span>{t("home.rowError")}</span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={feed.retry}
          >
            {t("home.offline.retry")}
          </button>
        </div>
      )}
      {(busy || hasMore) && (
        <div ref={sentinel} className="loader row-page-more">
          <div className="spinner" />
        </div>
      )}
    </div>
  );
}
