// Full search page (§17.5 WP6; reworked 2026-12-27). A query field, type
// tabs All / Movies / TV / Anime / People (LB/RB), a filter bar (genres,
// year, rating, language, hide watched, a person) with Sort, and an endless
// grid. Everything combines, and with nothing set the grid shows what's
// popular. The model and planner are utils/searchFilters.js.
import BackToTop from "../components/search/BackToTop";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import MediaCard from "../components/MediaCard";
import FilterBar from "../components/search/FilterBar";
import { useGenreLists } from "../components/search/useGenreLists";
import { SearchIcon, CloseIcon } from "../components/Icons";
import { tmdbFetch, imgUrl } from "../utils/api";
import { usePagedFeed } from "../utils/usePagedFeed";
import { useRatings, getRatingForItem } from "../utils/useRatings";
import { isRestricted } from "../utils/ageRating";
import { useTabStep } from "../utils/tabStep";
import { useLibrary } from "../store/library";
import {
  SEARCH_TYPES,
  SORTS,
  planSearch,
  genreOptions,
  sortResults,
  activeFilters,
} from "../utils/searchFilters";
import {
  loadHistory,
  saveHistory,
  pushHistory,
  loadLastQuery,
  saveLastQuery,
} from "../utils/searchHistory";

// Restored when you come back from a title (the route keeps only `q`).
let lastView = { type: "all", filters: {}, sort: "relevance" };
const SCAN_LIMIT = 200;

export default function SearchPage({
  apiKey,
  offline,
  initialQuery,
  trending = [],
  trendingTV = [],
  watched,
  onSelect,
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState(
    () => loadLastQuery() || initialQuery || "",
  );
  const [debounced, setDebounced] = useState(query);
  const [type, setType] = useState(lastView.type);
  const [filters, setFilters] = useState(lastView.filters);
  const [sort, setSort] = useState(lastView.sort);
  const [history, setHistory] = useState(loadHistory);
  const inputRef = useRef(null);

  useEffect(() => {
    lastView = { type, filters, sort };
  }, [type, filters, sort]);

  useEffect(() => {
    if (debounced === query) return;
    const id = setTimeout(() => {
      setDebounced(query);
      saveLastQuery(query);
    }, 350);
    return () => clearTimeout(id);
  }, [query, debounced]);

  useEffect(() => {
    const id = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(id);
  }, []);

  useTabStep((dir) =>
    setType((cur) => {
      const i = SEARCH_TYPES.indexOf(cur);
      return SEARCH_TYPES[
        (i + dir + SEARCH_TYPES.length) % SEARCH_TYPES.length
      ];
    }),
  );

  const remember = useCallback((term) => {
    setHistory((prev) => {
      const next = pushHistory(prev, term);
      saveHistory(next);
      return next;
    });
  }, []);

  const setFilter = useCallback(
    (id, value) =>
      setFilters((f) => {
        const next = { ...f };
        if (value === undefined) delete next[id];
        else next[id] = value;
        return next;
      }),
    [],
  );

  // Credits aren't paged: one page with cast and crew, most popular first.
  const fetchJson = useCallback(
    async (path) => {
      const data = await tmdbFetch(path, apiKey);
      if (/\/person\/\d+\/(movie|tv)_credits/.test(path)) {
        const seen = new Set();
        const all = [...(data.cast || []), ...(data.crew || [])].filter(
          (i) => !seen.has(i.id) && seen.add(i.id),
        );
        all.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
        return { results: all, total_pages: 1 };
      }
      return data;
    },
    [apiKey],
  );

  const plan = useMemo(
    () => planSearch({ query: debounced, type, filters, sort }),
    [debounced, type, filters, sort],
  );
  const live = !!apiKey && !offline;
  const feed = usePagedFeed({
    feedKey: plan.key,
    enabled: live && plan.sources.length > 0,
    sources: plan.sources,
    fetchJson,
  });

  // Our-side filters and sorting run on what's loaded, so changing them
  // never refetches; the grid keeps paging until enough match.
  const watchedTitles = useLibrary((s) => s.watchedTitles);
  const watchedSet = useMemo(
    () => new Set(watchedTitles.map((w) => `${w.media_type}_${w.id}`)),
    [watchedTitles],
  );
  const showPeople = plan.mode === "people";
  const items = useMemo(() => {
    if (showPeople) return feed.items;
    const kept = feed.items.filter((i) =>
      plan.keep(i, { watched: watchedSet }),
    );
    return sortResults(kept, plan.sort);
  }, [showPeople, feed.items, plan, watchedSet]);

  // Genre lists (cached by tmdbFetch).
  const genreLists = useGenreLists(apiKey, live);
  const genres = useMemo(
    () => genreOptions(type, genreLists),
    [type, genreLists],
  );

  const { ratingsMap, ageLimitSetting } = useRatings(showPeople ? [] : items);

  // Endless grid. Re-armed on every load (not just on shown items), so a
  // strict filter keeps paging until something matches.
  const sentinel = useRef(null);
  const { loadMore, hasMore, loading } = feed;
  // …but not forever: nothing among the first SCAN_LIMIT results → stop.
  const gaveUp = !items.length && feed.items.length >= SCAN_LIMIT;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || gaveUp) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !loading) loadMore();
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore, loading, feed.items.length, gaveUp]);

  const pick = (item) => {
    if (debounced.trim()) remember(debounced);
    onSelect(item);
  };

  const pickPerson = (p) => {
    if (debounced.trim()) remember(debounced);
    setFilter("person", { id: p.id, name: p.name });
    // Everything they're in; narrow with the type tabs and filters.
    setType("all");
    setQuery("");
    setDebounced("");
    saveLastQuery("");
  };

  const trendingNames = useMemo(
    () =>
      [
        ...new Set(
          [...trending.slice(0, 5), ...trendingTV.slice(0, 5)]
            .map((i) => i.title || i.name)
            .filter(Boolean),
        ),
      ].slice(0, 8),
    [trending, trendingTV],
  );

  const hasQuery = !!debounced.trim();
  const anyFilter = activeFilters(filters).length > 0;
  const sorts = SORTS.filter(
    (s) => !s.queryOnly || (hasQuery && !filters.person?.id),
  ).map((s) => s.id);
  const tabLabel = (id) => t(`searchPage.tabs.${id}`);
  const settled = !feed.loading && !feed.hasMore;

  return (
    <div className="fade-in search-page">
      {/* The field, tabs and filters: the ring on any of them shows the page
          from the very top; B in the results comes back to the field. */}
      <div className="search-page-top" data-focus-shelf="top">
        <div className="search-page-head">
          <div className="search-input-wrap search-page-field">
            <SearchIcon />
            <input
              ref={inputRef}
              className="search-input search-page-input"
              data-focus-back-target
              placeholder={t("search.placeholder")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && query.trim()) {
                  setDebounced(query);
                  saveLastQuery(query);
                  remember(query);
                }
              }}
              aria-label={t("search.placeholder")}
            />
            {query && (
              <button
                className="btn btn-ghost btn-icon"
                aria-label={t("searchPage.clear")}
                onClick={() => {
                  setQuery("");
                  setDebounced("");
                  saveLastQuery("");
                  inputRef.current?.focus();
                }}
              >
                <CloseIcon />
              </button>
            )}
          </div>
          <div className="search-tabs" role="tablist" data-tab-bar>
            {SEARCH_TYPES.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={type === id}
                className={`search-tab${type === id ? " active" : ""}`}
                data-tab={id}
                onClick={() => setType(id)}
              >
                {tabLabel(id)}
              </button>
            ))}
          </div>
        </div>

        {live && (
          <FilterBar
            type={type}
            filters={filters}
            onChange={setFilter}
            onClearAll={() => setFilters({})}
            sort={plan.sort}
            sorts={sorts}
            onSort={setSort}
            genres={genres}
          />
        )}
      </div>

      {offline && (
        <div className="home-state-card" role="status" data-state="offline">
          <div className="home-state-text">{t("search.offline")}</div>
        </div>
      )}
      {!offline && !apiKey && (
        <div className="home-state-card" role="status" data-state="no-token">
          <div className="home-state-text">{t("home.noToken.text")}</div>
        </div>
      )}

      {live && !hasQuery && !anyFilter && type !== "person" && (
        <div className="search-page-suggest">
          {history.length > 0 && (
            <ChipGroup title={t("search.recent")}>
              {history.map((h) => (
                <button
                  key={h}
                  type="button"
                  className="search-chip"
                  onClick={() => setQuery(h)}
                >
                  {h}
                </button>
              ))}
            </ChipGroup>
          )}
          {trendingNames.length > 0 && (
            <ChipGroup title={t("searchPage.trending")}>
              {trendingNames.map((n) => (
                <button
                  key={n}
                  type="button"
                  className="search-chip"
                  onClick={() => setQuery(n)}
                >
                  {n}
                </button>
              ))}
            </ChipGroup>
          )}
        </div>
      )}

      {live && !items.length && feed.error && (
        <div className="home-error-card" role="alert" data-search-error>
          <span>{t("search.error")}</span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={feed.retry}
          >
            {t("home.offline.retry")}
          </button>
        </div>
      )}
      {live &&
        !items.length &&
        !feed.error &&
        (settled || gaveUp || plan.sources.length === 0) && (
          <div className="search-empty" data-search-none>
            <span>
              {anyFilter
                ? t("searchPage.noMatch")
                : hasQuery
                  ? t("search.noResultsIn", {
                      query: debounced.trim(),
                      tab: tabLabel(type),
                    })
                  : t("rowPage.empty")}
            </span>
            {anyFilter && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setFilters({})}
              >
                {t("searchPage.filters.clearAll")}
              </button>
            )}
          </div>
        )}

      <BackToTop />
      {items.length > 0 && (
        <div className="cards-grid search-page-grid" data-focus-back-top>
          {showPeople
            ? items.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="person-tile"
                  onClick={() => pickPerson(p)}
                >
                  <div className="person-tile-img">
                    {p.profile_path ? (
                      <img src={imgUrl(p.profile_path, "w185")} alt="" />
                    ) : (
                      <span>{(p.name || "?").slice(0, 1)}</span>
                    )}
                  </div>
                  <div className="person-tile-name">{p.name}</div>
                  {p.known_for_department && (
                    <div className="person-tile-meta">
                      {p.known_for_department}
                    </div>
                  )}
                </button>
              ))
            : items.map((item) => {
                const r = getRatingForItem(item, ratingsMap);
                return (
                  <MediaCard
                    key={`${item.media_type}_${item.id}`}
                    item={item}
                    onClick={() => pick(item)}
                    watched={watched}
                    ageRating={r.cert}
                    restricted={isRestricted(r.minAge, ageLimitSetting)}
                    surface="search"
                  />
                );
              })}
        </div>
      )}
      {items.length > 0 && feed.error && (
        <div className="home-error-card" role="alert">
          <span>{t("search.error")}</span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={feed.retry}
          >
            {t("home.offline.retry")}
          </button>
        </div>
      )}
      {live &&
        plan.sources.length > 0 &&
        !gaveUp &&
        (feed.loading || feed.hasMore) && (
          <div ref={sentinel} className="loader row-page-more">
            <div className="spinner" />
          </div>
        )}
    </div>
  );
}

function ChipGroup({ title, children }) {
  return (
    <div className="search-chip-group">
      <div className="search-chip-title">{title}</div>
      <div className="search-chips">{children}</div>
    </div>
  );
}
