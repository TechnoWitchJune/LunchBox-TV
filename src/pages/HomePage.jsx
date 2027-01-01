// Home (§17.6): spotlight, then rows in the profile's order and style.
import { useState, useMemo, useEffect, useRef } from "react";
import { useShelfFit } from "../utils/useShelfFit";
import { useTranslation } from "react-i18next";
import MediaCard from "../components/MediaCard";
import PagedGrid from "../components/PagedGrid";
import {
  PlayIcon,
  StarIcon,
  BookmarkIcon,
  BookmarkFillIcon,
} from "../components/Icons";
import {
  imgUrl,
  tmdbFetch,
  isAnimeContent,
  fetchAnilistData,
  PLAYER_SOURCES,
  TV_SOURCES,
} from "../utils/api";
import {
  loadShow,
  resolveEpisode,
  animeDate,
  animeTitle,
} from "../utils/episodeTargets";
import { buildHarvestTargets } from "../utils/harvestTargets";
import { storage, STORAGE_KEYS } from "../utils/storage";
import { useDetailsPreSearch } from "../components/player/useDetailsPreSearch";
import { loadHomeLayout } from "../utils/homeLayout";
import { useHomeRows, LOCAL_ROWS } from "../utils/useHomeRows";
import { pickSpotlight } from "../utils/homeRows";
import { movieAction, seriesAction, actionLabel } from "../utils/primaryAction";
import { withIntent } from "../utils/intent";
import { qaProps } from "../components/quickActions/triggers";
import { useInputState } from "../utils/inputDevice";
import { GLYPHS } from "../utils/hints";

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
  history,
  watchedTitles,
  apiKey,
  saved = [],
  toggleSave,
  isSaved,
  onAddToken,
  onOpenRow,
  playerSettings,
}) {
  const { t } = useTranslation();
  // Shelves sized to fill the screen height exactly (two lines a page).
  const homeRef = useRef(null);
  useShelfFit(homeRef);

  // Layout (order + visibility + style) is read on mount; Settings autosaves
  // and Home remounts when you come back, so changes show straight away.
  const [layout] = useState(() => loadHomeLayout());
  const { order: rowOrder, visible: rowVisible } = layout;

  const {
    rows,
    watch,
    recommendedItems,
    enrichedRatingsMap,
    getRating,
    itemRestricted,
  } = useHomeRows({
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
  });

  // ── Spotlight ─────────────────────────────────────────────────────────────
  const spot = useMemo(
    () =>
      pickSpotlight({
        inProgress,
        recommended: recommendedItems,
        trending,
      }),
    [inProgress, recommendedItems, trending],
  );

  // ── Rows ──────────────────────────────────────────────────────────────────
  const local = LOCAL_ROWS;
  // Offline / no token: only the rows that come from this device.
  const canFetch = !!apiKey && !offline;

  // See all (feedback.md): an accent pill beside the row's title. The D-pad
  // doesn't stop on it (up / down go card to card); X opens it from
  // anywhere in the shelf (Shift+Enter on a keyboard), and it shows that
  // button while a controller is in use.
  const { device, family } = useInputState();
  const seeAllGlyph =
    device === "pad" ? GLYPHS[family || "xbox"]?.seeAll : null;
  const seeAll = (id) =>
    onOpenRow && (
      <button
        type="button"
        className="row-see-all"
        data-see-all={id}
        data-gamepad-ignore
        onClick={() => onOpenRow(id)}
      >
        {seeAllGlyph && (
          <span className="row-see-all__key" aria-hidden="true">
            {seeAllGlyph}
          </span>
        )}
        {t("home.seeAll")} ›
      </button>
    );

  const renderRow = (id) => {
    const row = rows[id];
    if (!row || row.hidden || !rowVisible[id]) return null;
    if (!local.has(id) && !canFetch) return null;

    // An empty Watch Later row is simply hidden (no hint card).
    if (id === "watchLater" && row.items.length === 0) return null;

    const card = (item) => {
      const type = item.media_type === "tv" ? "tv" : "movie";
      const rd = enrichedRatingsMap[`${type}_${item.id}`] || {};
      return (
        <MediaCard
          key={`${item.media_type}_${item.id}`}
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
    };
    if (row.items.length === 0) {
      // A failed feed is an error, not an empty row.
      if (row.feed?.error) {
        return (
          <div
            key={id}
            className="section"
            data-row={id}
            data-focus-row={id}
            data-focus-shelf
          >
            <div className="section-title">{row.title}</div>
            <div className="home-error-card" role="alert">
              <span>{t("home.rowError")}</span>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={row.feed.retry}
              >
                {t("home.offline.retry")}
              </button>
            </div>
          </div>
        );
      }
      if (row.feed?.loading) return <RowSkeleton key={id} title={row.title} />;
      return null;
    }

    // Every shelf (your own rows too: Continue Watching, New Episodes,
    // Watch Later) is the same paged grid: the carousel view is gone
    // (feedback.md, one look everywhere).
    return (
      <div
        key={id}
        className="section"
        data-row={id}
        data-focus-row={id}
        data-focus-shelf
      >
        <div className="section-title">
          {row.title}
          {seeAll(id)}
        </div>
        <PagedGrid
          items={row.items}
          hasMore={row.feed?.hasMore}
          loading={row.feed?.loading}
          onLoadMore={row.feed?.loadMore}
          renderItem={card}
          rows={2} // a shelf page is two lines of cards (feedback)
        />
      </div>
    );
  };

  return (
    <div className="fade-in" ref={homeRef}>
      {offline && (
        <div className="home-state-card" role="status" data-state="offline">
          <div className="home-state-icon">📡</div>
          <div className="home-state-title">{t("home.offline.title")}</div>
          <div className="home-state-text">{t("home.offline.text")}</div>
          <button className="btn btn-primary" onClick={onRetry}>
            {t("home.offline.retry")}
          </button>
        </div>
      )}

      {!offline && !apiKey && (
        <div className="home-state-card" role="status" data-state="no-token">
          <div className="home-state-icon">🔑</div>
          <div className="home-state-title">{t("home.noToken.title")}</div>
          <div className="home-state-text">{t("home.noToken.text")}</div>
          {onAddToken && (
            <button className="btn btn-primary" onClick={onAddToken}>
              {t("home.noToken.add")}
            </button>
          )}
        </div>
      )}

      {canFetch && loading && !inProgress.length ? (
        <HomeSkeleton />
      ) : (
        spot && (
          <Spotlight
            spot={spot}
            apiKey={canFetch ? apiKey : null}
            watch={watch}
            onSelect={onSelect}
            toggleSave={toggleSave}
            saved={isSaved ? isSaved(spot.item) : false}
            rating={getRating(spot.item)}
            restricted={itemRestricted(spot.item)}
            playerSettings={playerSettings}
          />
        )
      )}

      {rowOrder.map(renderRow)}
    </div>
  );
}

function runtimeLabel(details, t) {
  if (!details) return null;
  if (details.number_of_seasons)
    return t("home.seasons", { count: details.number_of_seasons });
  const m = details.runtime;
  if (!m) return null;
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

function Spotlight({
  spot,
  apiKey,
  watch,
  onSelect,
  toggleSave,
  saved,
  rating,
  restricted,
  playerSettings,
}) {
  const { t } = useTranslation();
  const { item, reason } = spot;
  const type = item.media_type === "tv" ? "tv" : "movie";
  const [details, setDetails] = useState(null);

  useEffect(() => {
    setDetails(null);
    if (!apiKey) return;
    let live = true;
    tmdbFetch(`/${type}/${item.id}`, apiKey)
      .then((d) => live && setDetails(d))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [type, item.id, apiKey]);

  const d = { ...item, ...(details || {}) };
  const action =
    type === "tv"
      ? seriesAction(watch, item.id, details?.seasons ? details : null)
      : movieAction(watch, item.id);

  // A second on Home: start finding the stream the banner's Play would play,
  // with the same pages its details page would search (episodeTargets maps
  // episode groups and AniList seasons the way TVPage does).
  const season = action.season ?? item.season ?? null;
  const episode = action.episode ?? item.episode ?? null;
  const dubMode = storage.get(STORAGE_KEYS.HIANIME_DUB_MODE) || "sub";
  const [pre, setPre] = useState(null); // { runKey, runtimeS, args, anime }
  useEffect(() => {
    setPre(null);
    if (!details || restricted || !apiKey) return;
    if (type === "tv" && (season == null || episode == null)) return;
    let live = true;
    const released = (date) => !date || new Date(date) <= new Date();
    const base = {
      type,
      tmdbId: item.id,
      dubMode,
      apiKey,
      titleKey: `${type}:${item.id}`,
      accentColor: playerSettings?.accentColor ?? null,
      subLang: playerSettings?.subtitleLang ?? null,
    };
    (async () => {
      const isAnime = isAnimeContent(item, details);
      if (type === "movie") {
        if (!released(details.release_date)) return;
        // As MoviePage: an anime movie waits for its AniList match.
        const ani = isAnime
          ? await fetchAnilistData(
              animeTitle(item, details),
              "ANIME",
              item.id,
              {
                date: animeDate(item, details),
                kind: "movie",
              },
            ).catch(() => null)
          : null;
        if (!live || (isAnime && !ani)) return;
        setPre({
          runKey: `movie:${item.id}|${dubMode}`,
          runtimeS: (details.runtime || 0) * 60 || null,
          args: {
            ...base,
            sources: PLAYER_SOURCES,
            isAnime,
            anilistId: ani?.id ?? null,
            animeEpisode: 1,
          },
          anime: isAnime
            ? {
                title: details.title || details.name,
                seasonNumber: 1,
                episodeNumber: 1,
                isMovie: true,
                translationType: dubMode,
              }
            : null,
        });
        return;
      }
      const show = await loadShow(item, apiKey);
      const r = await resolveEpisode(show, season, episode, apiKey);
      if (!live || !r || !released(r.ep.air_date)) return;
      setPre({
        runKey: `tv:${item.id}:s${season}e${episode}|${dubMode}`,
        runtimeS: r.runtimeS,
        args: {
          ...base,
          sources: TV_SOURCES,
          season: r.season,
          episode: r.episode,
          tvIds: r.tvIds,
          isAnime: show.isAnime,
          anilistId: r.anilistId,
          animeEpisode: r.animeEpisode,
        },
        anime: show.isAnime
          ? {
              title: details.name || details.title,
              seasonNumber: season,
              episodeNumber: episode,
              translationType: dubMode,
            }
          : null,
      });
    })().catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per title / episode
  }, [type, item.id, details, restricted, apiKey, season, episode]);
  useDetailsPreSearch({
    runKey: pre?.runKey ?? null,
    ready: !!pre,
    playing: false,
    graceMs: 5000,
    reason: "home",
    titleKey: `${type}:${item.id}`,
    runtimeS: pre?.runtimeS ?? null,
    anime: pre?.anime ?? null,
    getTargets: () => buildHarvestTargets(pre.args),
  });

  const play = () =>
    onSelect(
      withIntent(item, {
        action: "play",
        season: action.season ?? item.season,
        episode: action.episode ?? item.episode,
      }),
    );

  const reasonText =
    reason.kind === "continue"
      ? t("home.reason.continue")
      : reason.kind === "recommended"
        ? t("home.reason.recommended")
        : t("home.reason.trending");
  const year = (d.release_date || d.first_air_date || "").slice(0, 4);
  const meta = [year, rating?.cert, runtimeLabel(details, t)].filter(Boolean);

  return (
    <div
      className="hero"
      data-focus-shelf="top"
      data-spotlight={reason.kind}
      {...qaProps({ ...item, media_type: type }, "home")}
    >
      <div
        className="hero-bg"
        style={{
          backgroundImage: d.backdrop_path
            ? `url(${imgUrl(d.backdrop_path, "original")})`
            : undefined,
        }}
      />
      <div className="hero-gradient" />
      <div className="hero-content">
        <div className="hero-type hero-reason">{reasonText}</div>
        <div className="hero-title">{d.title || d.name}</div>
        <div className="hero-meta">
          {meta.map((m, i) => (
            <span key={i}>{m}</span>
          ))}
          {d.vote_average > 0 && (
            <span className="hero-rating">
              <StarIcon /> {d.vote_average.toFixed(1)}
            </span>
          )}
        </div>
        {d.overview && <div className="hero-overview">{d.overview}</div>}
        <div className="hero-actions" data-focus-row="hero">
          <button
            className="btn btn-primary"
            data-primary-action
            onClick={play}
          >
            <PlayIcon /> {actionLabel(action, t)}
          </button>
          {toggleSave && (
            <button
              className="btn btn-secondary"
              aria-pressed={saved}
              onClick={() => toggleSave({ ...item, media_type: type })}
            >
              {saved ? <BookmarkFillIcon /> : <BookmarkIcon />}
              {t("actions.watchLater")}
            </button>
          )}
          <button className="btn btn-secondary" onClick={() => onSelect(item)}>
            {t("actions.details")}
          </button>
        </div>
      </div>
    </div>
  );
}

function RowSkeleton({ title }) {
  return (
    <div className="section" aria-busy="true">
      <div className="section-title">{title}</div>
      <div className="skeleton-row">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="skeleton skeleton-card" />
        ))}
      </div>
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div aria-busy="true" data-state="loading">
      <div className="skeleton skeleton-hero" />
      <div className="section">
        <div className="skeleton skeleton-title" />
        <div className="skeleton-row">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton skeleton-card" />
          ))}
        </div>
      </div>
    </div>
  );
}
