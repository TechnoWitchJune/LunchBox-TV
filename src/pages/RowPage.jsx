// A home row as a full page (§17.5 WP6): opened from a row's "See all" link
// or a row result in search, never by browsing. Same tiles, same quick
// actions, endless where the row is. Rows hidden on Home still open here.
// The search page's text field, type tabs, filters and sorts narrow it
// (feedback.md), all on our side: utils/searchFilters.js filterLoaded.
import BackToTop from "../components/search/BackToTop";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import MediaCard from "../components/MediaCard";
import FilterBar from "../components/search/FilterBar";
import { useGenreLists } from "../components/search/useGenreLists";
import { SearchIcon, CloseIcon } from "../components/Icons";
import { useHomeRows, LOCAL_ROWS } from "../utils/useHomeRows";
import { HOME_ROWS } from "../utils/homeLayout";
import { useTabStep } from "../utils/tabStep";
import {
  ROW_TYPES,
  ROW_SORTS,
  filterLoaded,
  genreOptions,
  activeFilters,
} from "../utils/searchFilters";

// Each row's view, kept while the app runs (back from a title restores it).
const views = new Map();
const FRESH = { query: "", type: "all", filters: {}, sort: "row" };
// A strict filter keeps the endless row loading until something matches,
// but not forever.
const SCAN_LIMIT = 200;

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
    onSelect,
    only: id,
  });
  const row = known ? rows[id] : null;
  const feed = row?.feed;
  const needsNet = known && !LOCAL_ROWS.has(id);

  const [view, setView] = useState(() => views.get(id) || FRESH);
  useEffect(() => {
    views.set(id, view);
  }, [id, view]);
  const set = (patch) => setView((v) => ({ ...v, ...patch }));
  const setFilter = (fid, value) =>
    setView((v) => {
      const filters = { ...v.filters };
      if (value === undefined) delete filters[fid];
      else filters[fid] = value;
      return { ...v, filters };
    });
  useTabStep((dir) =>
    setView((v) => {
      const i = ROW_TYPES.indexOf(v.type);
      return {
        ...v,
        type: ROW_TYPES[(i + dir + ROW_TYPES.length) % ROW_TYPES.length],
      };
    }),
  );
  const watchedSet = useMemo(
    () => new Set((watchedTitles || []).map((w) => `${w.media_type}_${w.id}`)),
    [watchedTitles],
  );
  const all = row?.items;
  const shown = useMemo(
    () => (all ? filterLoaded(all, view, { watched: watchedSet }) : []),
    [all, view, watchedSet],
  );
  const live = !!apiKey && !offline;
  const genreLists = useGenreLists(apiKey, live);
  const genres = useMemo(
    () => genreOptions(view.type, genreLists),
    [view.type, genreLists],
  );
  const narrowed =
    !!view.query.trim() ||
    view.type !== "all" ||
    activeFilters(view.filters).length > 0;

  // Endless: load the next batch when the sentinel nears the viewport.
  const sentinel = useRef(null);
  const loadMore = feed?.loadMore;
  const hasMore = !!feed?.hasMore;
  const busy = !!feed?.loading;
  const gaveUp = narrowed && !shown.length && (all?.length || 0) >= SCAN_LIMIT;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || !loadMore || gaveUp) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !busy) loadMore();
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore, busy, row?.items.length, shown.length, gaveUp]);

  if (!row) {
    return (
      <div className="fade-in library-header" data-row-page="missing">
        <div className="library-title">{t("rowPage.notFound")}</div>
      </div>
    );
  }

  const items = shown;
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
  } else if (!items.length && narrowed && (!busy || gaveUp)) {
    state = (
      <div className="search-empty" data-row-none>
        <span>{t("searchPage.noMatch")}</span>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setView({ ...FRESH, sort: view.sort })}
        >
          {t("searchPage.filters.clearAll")}
        </button>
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
        {all.length > 0 && (
          <div className="library-sub" data-row-count>
            {narrowed
              ? t("rowPage.shown", {
                  shown: items.length,
                  count: all.length,
                })
              : t("rowPage.count", { count: all.length })}
            {hasMore ? "+" : ""}
          </div>
        )}
      </div>
      {all.length > 0 && (
        <div className="search-page-top" data-focus-shelf="top">
          <div className="search-page-head row-page-head">
            <div className="search-input-wrap search-page-field">
              <SearchIcon />
              <input
                className="search-input search-page-input"
                data-row-search
                data-focus-back-target
                placeholder={t("rowPage.search")}
                aria-label={t("rowPage.search")}
                value={view.query}
                onChange={(e) => set({ query: e.target.value })}
              />
              {view.query && (
                <button
                  className="btn btn-ghost btn-icon"
                  aria-label={t("searchPage.clear")}
                  onClick={() => set({ query: "" })}
                >
                  <CloseIcon />
                </button>
              )}
            </div>
            <div className="search-tabs" role="tablist" data-tab-bar>
              {ROW_TYPES.map((tid) => (
                <button
                  key={tid}
                  type="button"
                  role="tab"
                  aria-selected={view.type === tid}
                  className={`search-tab${view.type === tid ? " active" : ""}`}
                  data-tab={tid}
                  onClick={() => set({ type: tid })}
                >
                  {t(`searchPage.tabs.${tid}`)}
                </button>
              ))}
            </div>
          </div>
          <FilterBar
            type={view.type}
            filters={view.filters}
            onChange={setFilter}
            onClearAll={() => set({ filters: {} })}
            sort={view.sort}
            sorts={ROW_SORTS}
            onSort={(sort) => set({ sort })}
            genres={genres}
          />
        </div>
      )}
      <BackToTop />
      {state}
      {items.length > 0 && (
        // The controller starts on the first title (not the search field).
        <div
          className="cards-grid row-page-grid"
          data-focus-initial
          data-focus-back-top
        >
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
      {(busy || hasMore) && !gaveUp && (
        <div ref={sentinel} className="loader row-page-more">
          <div className="spinner" />
        </div>
      )}
    </div>
  );
}
