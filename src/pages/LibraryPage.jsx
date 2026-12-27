// Library (§17.5 WP7): tabs Watch Later · Continue Watching · History ·
// Playlists · Downloaded, switched with LB/RB (Ctrl+Tab). Each tab has its
// own sort and filter, remembered per profile. Removing from a tab can be
// undone from the toast. Watch Later has a Reorder mode (Move up/down for
// the pad, drag for the mouse).
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import MediaCard from "../components/MediaCard";
import ReorderButtons, { moveItem } from "../components/ReorderButtons";
import { withIntent } from "../utils/intent";
import { qaProps } from "../components/quickActions/triggers";
import { imgUrl } from "../utils/api";
import { EyeIcon, WatchedIcon } from "../components/Icons";
import { useRatings, getRatingForItem } from "../utils/useRatings";
import { isRestricted } from "../utils/ageRating";
import PlaylistsSection from "../components/playlists/PlaylistsSection";
import { libraryStore } from "../store/library";
import { useTabStep } from "../utils/tabStep";
import { useDragReorder } from "../utils/useDragReorder";
import { toast } from "../utils/toast";
import {
  LIBRARY_TABS,
  TAB_SORTS,
  FILTERS,
  FILTERABLE,
  loadTab,
  saveTab,
  loadView,
  saveView,
  applyView,
} from "../utils/libraryView";

const progressKey = (item) =>
  item.media_type === "movie"
    ? `movie_${item.id}`
    : `tv_${item.id}_s${item.season}e${item.episode}`;
const watchKey = (item) =>
  item.media_type === "movie"
    ? `movie:${item.id}`
    : `tv:${item.id}:s${item.season}e${item.episode}`;
const savedKey = (item) =>
  `${item.media_type === "tv" ? "tv" : "movie"}_${item.id}`;

/** A completed download as a title tile. */
const downloadItem = (dl) => ({
  id: dl.tmdbId || dl.id,
  media_type: dl.mediaType === "tv" ? "tv" : "movie",
  mediaType: dl.mediaType,
  title: dl.name,
  name: dl.name,
  poster_path: dl.posterPath || null,
  season: dl.season ?? undefined,
  episode: dl.episode ?? undefined,
  completedAt: dl.completedAt,
  _dl: dl,
});

export default function LibraryPage({
  history,
  inProgress,
  saved,
  progress,
  onSelect,
  watched,
  onOpenPlaylist,
  toggleSave,
  downloads = [],
  onGoToDownloads,
}) {
  const { t, i18n } = useTranslation();
  const [tab, setTabState] = useState(loadTab);
  const [views, setViews] = useState(() =>
    Object.fromEntries(LIBRARY_TABS.map((id) => [id, loadView(id)])),
  );
  const [reorder, setReorder] = useState(false);
  const view = views[tab];

  const setTab = useCallback((id) => {
    setTabState(id);
    saveTab(id);
    setReorder(false);
  }, []);
  useTabStep((dir) =>
    setTabState((cur) => {
      const i = LIBRARY_TABS.indexOf(cur);
      const next =
        LIBRARY_TABS[(i + dir + LIBRARY_TABS.length) % LIBRARY_TABS.length];
      saveTab(next);
      setReorder(false);
      return next;
    }),
  );
  const setView = (patch) => {
    const next = { ...view, ...patch };
    setViews((v) => ({ ...v, [tab]: next }));
    saveView(tab, next);
    if (patch.sort && patch.sort !== "manual") setReorder(false);
  };

  const allItems = useMemo(
    () => [...inProgress, ...saved],
    [inProgress, saved],
  );
  const { ratingsMap, ageLimitSetting } = useRatings(allItems);
  const getRating = useCallback(
    (item) => getRatingForItem(item, ratingsMap),
    [ratingsMap],
  );
  const itemRestricted = useCallback(
    (item) => isRestricted(getRating(item).minAge, ageLimitSetting),
    [getRating, ageLimitSetting],
  );

  const completed = useMemo(
    () => downloads.filter((d) => d.status === "completed").map(downloadItem),
    [downloads],
  );
  const lists = {
    watchLater: saved,
    continue: inProgress,
    history,
    downloaded: completed,
  };
  const counts = {
    watchLater: saved.length,
    continue: inProgress.length,
    history: history.length,
    downloaded: completed.length,
  };
  const shown = lists[tab] ? applyView(lists[tab], tab, view) : [];

  // ── Removal, always with Undo ─────────────────────────────────────────────
  const removeSaved = (item) => toggleSave?.(item); // App's toast has Undo
  const dismissContinue = (item) => {
    const keys = [watchKey(item)];
    libraryStore.getState().dismissFromContinue(keys);
    toast(t("actions.dismissedContinue"), {
      label: t("actions.undo"),
      run: () => libraryStore.getState().dismissFromContinue(keys, true),
    });
  };
  const removeHistory = (item) => {
    libraryStore.getState().removeHistory(item);
    toast(t("actions.removedHistory"), {
      label: t("actions.undo"),
      run: () => libraryStore.getState().restoreHistory(item),
    });
  };

  // ── Watch Later reorder ───────────────────────────────────────────────────
  const canReorder =
    tab === "watchLater" && view.sort === "manual" && view.filter === "all";
  const wlKeys = useMemo(() => saved.map(savedKey), [saved]);
  const commitOrder = useCallback(
    (keys) => libraryStore.getState().reorderSaved(keys),
    [],
  );
  const dragProps = useDragReorder(wlKeys, commitOrder, reorder && canReorder);

  const tile = (item, i, { surface, onPick, onRemove, removeLabel, pk }) => {
    const r = getRating(item);
    const key = pk || savedKey(item);
    return (
      <div
        key={key}
        className={`library-tile${reorder && canReorder ? " library-tile--reorder" : ""}`}
        {...(tab === "watchLater" ? dragProps(key, i) : {})}
      >
        <MediaCard
          item={item}
          surface={surface}
          onClick={() => onPick(item)}
          progress={progress[progressKey(item)] || 0}
          watched={watched}
          ageRating={r.cert}
          restricted={itemRestricted(item)}
        />
        {onRemove && !reorder && (
          <button
            type="button"
            className="library-remove"
            aria-label={`${removeLabel}: ${item.title || item.name || ""}`}
            title={removeLabel}
            onClick={(e) => {
              e.stopPropagation();
              onRemove(item);
            }}
          >
            ✕
          </button>
        )}
        {reorder && canReorder && (
          <ReorderButtons
            index={i}
            count={shown.length}
            label={item.title || item.name || ""}
            onMove={(from, to) => commitOrder(moveItem(wlKeys, from, to))}
          />
        )}
      </div>
    );
  };

  const empty = (text) => (
    <div className="empty-state library-empty">
      <EyeIcon />
      <h3>{t("library.emptyTitle")}</h3>
      <p>{text}</p>
    </div>
  );

  let body;
  if (tab === "watchLater") {
    body = shown.length ? (
      <div className="cards-grid">
        {shown.map((item, i) =>
          tile(item, i, {
            surface: "watchLater",
            onPick: onSelect,
            onRemove: removeSaved,
            removeLabel: t("library.removeSaved"),
          }),
        )}
      </div>
    ) : (
      empty(t("library.emptyWatchLater"))
    );
  } else if (tab === "continue") {
    body = shown.length ? (
      <div className="cards-grid">
        {shown.map((item, i) =>
          tile(item, i, {
            surface: "continue",
            pk: progressKey(item),
            onPick: (it) =>
              onSelect(
                withIntent(it, {
                  action: "play",
                  season: it.season,
                  episode: it.episode,
                }),
              ),
            onRemove: dismissContinue,
            removeLabel: t("library.removeContinue"),
          }),
        )}
      </div>
    ) : (
      empty(t("library.emptyContinue"))
    );
  } else if (tab === "history") {
    body = shown.length ? (
      <HistoryRows
        items={shown}
        watched={watched}
        onSelect={onSelect}
        onRemove={removeHistory}
        t={t}
        lang={i18n.language}
      />
    ) : (
      empty(t("library.emptyText"))
    );
  } else if (tab === "playlists") {
    body = (
      <PlaylistsSection
        onOpen={onOpenPlaylist}
        sort={view.sort}
        showTitle={false}
      />
    );
  } else {
    body = shown.length ? (
      <div className="cards-grid">
        {shown.map((item) => (
          <div key={item._dl.id} className="library-tile">
            <MediaCard
              item={item}
              surface="downloads"
              qaExtra={{
                downloadId: item._dl.isLocalOnly ? undefined : item._dl.id,
              }}
              onClick={() => onGoToDownloads?.(item._dl.id)}
              watched={watched}
              caption={
                item.media_type === "tv" && item.season != null
                  ? t("actions.episodeCode", {
                      s: item.season,
                      e: item.episode,
                    })
                  : undefined
              }
            />
          </div>
        ))}
      </div>
    ) : (
      empty(t("library.emptyDownloaded"))
    );
  }

  return (
    <div className="fade-in library-page">
      <div className="library-header">
        <div className="library-title">{t("library.title")}</div>
      </div>

      <div
        className="library-tabs"
        role="tablist"
        aria-label={t("library.title")}
      >
        {LIBRARY_TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`library-tab${tab === id ? " active" : ""}`}
            data-tab={id}
            onClick={() => setTab(id)}
          >
            {t(`library.tabs.${id}`)}
            {counts[id] > 0 && (
              <span className="library-tab-count">{counts[id]}</span>
            )}
          </button>
        ))}
        <span className="library-tabs-hint">{t("library.tabsHint")}</span>
      </div>

      <div className="library-toolbar">
        <div
          className="library-chips"
          role="group"
          aria-label={t("library.sortLabel")}
        >
          <span className="library-chips-label">{t("library.sortLabel")}</span>
          {TAB_SORTS[tab].map((s) => (
            <button
              key={s}
              type="button"
              className={`library-chip${view.sort === s ? " active" : ""}`}
              aria-pressed={view.sort === s}
              data-sort={s}
              onClick={() => setView({ sort: s })}
            >
              {t(`library.sorts.${s}`)}
            </button>
          ))}
        </div>
        {FILTERABLE.has(tab) && (
          <div
            className="library-chips"
            role="group"
            aria-label={t("library.filterLabel")}
          >
            <span className="library-chips-label">
              {t("library.filterLabel")}
            </span>
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                className={`library-chip${view.filter === f ? " active" : ""}`}
                aria-pressed={view.filter === f}
                data-filter={f}
                onClick={() => setView({ filter: f })}
              >
                {t(`library.filters.${f}`)}
              </button>
            ))}
          </div>
        )}
        {tab === "watchLater" && saved.length > 1 && (
          <button
            type="button"
            className={`btn ${reorder ? "btn-primary" : "btn-secondary"} library-reorder-toggle`}
            aria-pressed={reorder}
            disabled={!canReorder}
            title={canReorder ? undefined : t("library.reorderNeedsManual")}
            onClick={() => setReorder((r) => !r)}
          >
            {reorder ? t("library.reorderDone") : t("library.reorder")}
          </button>
        )}
      </div>
      {tab === "watchLater" && !canReorder && saved.length > 1 && (
        <div className="library-note">{t("library.reorderNeedsManual")}</div>
      )}

      <div className="library-panel" role="tabpanel" data-panel={tab}>
        {body}
      </div>
    </div>
  );
}

function HistoryRows({ items, watched, onSelect, onRemove, t, lang }) {
  return (
    <div className="history-rows">
      {items.map((item) => {
        const pk = progressKey(item);
        const isWatched = !!watched?.[pk];
        return (
          <div
            key={`${pk}_${item.watchedAt}`}
            className="history-row"
            role="button"
            tabIndex={0}
            onClick={() => onSelect(item)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.target === e.currentTarget)
                onSelect(item);
            }}
            {...qaProps(item, "history")}
          >
            <div className="history-thumb">
              {item.poster_path && (
                <img src={imgUrl(item.poster_path, "w92")} alt="" />
              )}
            </div>
            <div style={{ flex: 1 }}>
              <div className="history-row-title">
                {item.title}
                {isWatched && <WatchedIcon size={16} />}
              </div>
              <div className="history-row-meta">
                {item.media_type === "tv" &&
                  item.season != null &&
                  item.episode != null && (
                    <>
                      {`S${item.season}E${item.episode}`}
                      {item.episodeName ? ` · ${item.episodeName}` : ""}
                      {" · "}
                    </>
                  )}
                {new Date(item.watchedAt).toLocaleDateString(lang, {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              </div>
            </div>
            <span
              className={`search-result-type ${item.media_type === "tv" ? "type-tv" : "type-movie"}`}
            >
              {item.media_type === "tv"
                ? t("common.series")
                : t("common.movie")}
            </span>
            <button
              className="history-remove-btn"
              title={t("library.removeFromHistory")}
              aria-label={t("library.removeFromHistory")}
              onClick={(e) => {
                e.stopPropagation();
                onRemove(item);
              }}
            >
              ✕
            </button>
          </div>
        );
      })}
    </div>
  );
}
