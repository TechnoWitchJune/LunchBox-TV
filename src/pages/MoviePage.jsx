import { useState, useEffect, memo, useCallback, useMemo } from "react";
import {
  tmdbFetch,
  imgUrl,
  PLAYER_SOURCES,
  getSourceUrl,
  sourceSupportsAnime,
  sourceIsAnimeCapable,
  getAnimeSourceUrl,
  fetchAnilistData,
  cleanAnilistDescription,
  isAnimeContent,
  ANIME_DEFAULT_SOURCE,
  NON_ANIME_DEFAULT_SOURCE,
} from "../utils/api";
import {
  PlayIcon,
  BookmarkIcon,
  BookmarkFillIcon,
  StarIcon,
  FilmIcon,
  WatchedIcon,
  TrailerIcon,
  RatingShieldIcon,
  RatingLockIcon,
  DownloadIcon,
} from "../components/Icons";
import DownloadModal from "../components/DownloadModal";
import TrailerModal from "../components/TrailerModal";
import BlockedStatsModal from "../components/BlockedStatsModal";
import { useBlockedStats } from "../utils/useBlockedStats";
import MediaCard from "../components/MediaCard";
import { storage } from "../utils/storage";
import {
  fetchMovieRating,
  isRestricted,
  getAgeLimitSetting,
  getRatingCountry,
} from "../utils/ageRating";
import CastModal, { castReopens } from "../components/CastModal";
import { useCredits } from "../utils/useCredits";
import { useSourceId } from "../utils/useSourceId";
import Player from "../components/player/Player";
import { buildHarvestTargets } from "../utils/harvestTargets";
import { buildRecipeTargets } from "../utils/recipeTier";
import { useDetailsPreSearch } from "../components/player/useDetailsPreSearch";
import { animeDate, animeTitle } from "../utils/episodeTargets";
import { libraryStore, useLibrary } from "../store/library";
import QuickActionsMenu from "../components/quickActions/QuickActionsMenu";
import PlaylistPicker from "../components/quickActions/PlaylistPicker";
import { takeIntent } from "../utils/intent";
import { movieAction, actionLabel } from "../utils/primaryAction";
import { isElectron } from "../utils/storage";
import { usePlayerStream } from "../components/player/usePlayerStream";
import DetailsError from "../components/DetailsError";
import LibraryButton from "../components/LibraryButton";
import ExpandableText from "../components/ExpandableText";
import { useTranslation } from "react-i18next";
import i18n from "../i18n";

export default function MoviePage({
  item,
  apiKey,
  playerSettings,
  onSave,
  isSaved,
  onHistory,
  progress,
  saveProgress,
  onSettings,
  onDownloadStarted,
  watched,
  onMarkWatched,
  onMarkUnwatched,
  downloads,
  onGoToDownloads,
  onSelect,
  onOpenPerson,
}) {
  const { t } = useTranslation();
  const [details, setDetails] = useState(null);
  const [detailsError, setDetailsError] = useState(false);
  const [detailsAttempt, setDetailsAttempt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [showDownload, setShowDownload] = useState(false);
  const [trailerKey, setTrailerKey] = useState(null);
  const [showTrailer, setShowTrailer] = useState(false);
  // Open again on Back from an actor page opened from it.
  const [showCast, setShowCast] = useState(castReopens);
  const [moreMenu, setMoreMenu] = useState(null); // { x, y, el }
  // Download asked for before the stream was captured: open the dialog
  // as soon as it is (§17.5 WP2 — Download without starting it by hand).
  const [pendingDownload, setPendingDownload] = useState(false);
  const credits = useCredits("movie", item.id, apiKey);

  // Accent colour + subtitle lang come from App-level state (via props),
  // so they are always fresh after Settings save without any extra storage reads.
  const playerAccentColor = playerSettings?.accentColor ?? null;
  const playerSubLang = playerSettings?.subtitleLang ?? null;
  const [anilistData, setAnilistData] = useState(null);
  const [collection, setCollection] = useState(null); // { name, parts }

  const progressKey = `movie_${item.id}`;
  const playTitle = (details || item).title || (details || item).name;

  // Source, sub/dub, async resolution and captured stream URLs
  const stream = usePlayerStream({
    playing,
    resetKey: String(item.id),
    resolve: {
      failoverBase: `movie_${item.id}`,
      title: playTitle,
      seasonNumber: 1,
      episodeNumber: 1,
      isMovie: true,
      progressKey,
      errors: {
        localPlayerFailed: i18n.t("movie.localPlayerFailed"),
        notFound: i18n.t("movie.notFoundOnHiAnime"),
        generic: i18n.t("movie.genericError"),
      },
    },
  });
  const {
    playerSource,
    setPlayerSource,
    dubMode,
    m3u8Url,
    interceptedSubs,
    clearCaptured,
  } = stream;

  // ID the selected source expects (TMDB id, or converted IMDb id)
  const srcId = useSourceId(playerSource, "movie", item.id, apiKey);

  // Derived: detect anime before any effects so effects can use it
  const isAnime = useMemo(
    () => isAnimeContent(item, details),
    [item.id, details],
  );

  // Direct (non-async) player URL. Anime-capable sources (Vidnest) use their
  // anime route (AniList id + episode 1 + sub/dub) when AniList data exists;
  // otherwise the regular TMDB movie route is used.
  const playerDirectUrl = useMemo(() => {
    if (isAnime && sourceSupportsAnime(playerSource) && anilistData?.id) {
      const animeUrl = getAnimeSourceUrl(
        playerSource,
        anilistData.id,
        1,
        dubMode,
      );
      if (animeUrl) return animeUrl;
    }
    return getSourceUrl(
      playerSource,
      "movie",
      srcId.id,
      null,
      null,
      {},
      playerAccentColor,
      playerSubLang,
    );
  }, [
    isAnime,
    playerSource,
    anilistData,
    dubMode,
    srcId.id,
    playerAccentColor,
    playerSubLang,
  ]);
  const [downloaderFolder, setDownloaderFolder] = useState(
    () => storage.get("downloaderFolder") || "",
  );

  // Blocked request stats
  const {
    sessionTotal: blockedSession,
    alltimeTotal: blockedAlltime,
    showModal: showBlockedModal,
    setShowModal: setShowBlockedModal,
    getSessionDomains: getBlockedDomains,
  } = useBlockedStats(item.id);

  // Age rating
  const [rating, setRating] = useState({ cert: null, minAge: null });
  const ageLimitSetting = useMemo(() => getAgeLimitSetting(storage), []);
  const ratingCountry = useMemo(() => getRatingCountry(storage), []);
  const restricted = isRestricted(rating.minAge, ageLimitSetting);

  const pct = progress[progressKey] || 0;
  const isWatched = !!watched?.[progressKey];
  const hasProgress = pct > 0;
  // Watched before and playing again: progress shows the rewatch (a finished
  // title reads as 100).
  const rewatching = isWatched && pct > 0 && pct < 100;
  const playCount = useLibrary(
    (s) => s.watch[`movie:${item.id}`]?.play_count ?? 0,
  );
  const resumeSecs = useLibrary(() =>
    libraryStore.getState().resumePositionOf(progressKey),
  );

  // ── Derived display values (must be declared before any callbacks that use them) ──
  const d = details || item;
  const title = d.title || d.name;
  const year = (d.release_date || "").slice(0, 4);
  const mediaName = `${title}${year ? " (" + year + ")" : ""}`;

  const { watchedSecs, totalSecs, displayPct, progressLabel } = useMemo(() => {
    const watchedSecs = storage.get("dlTime_" + progressKey) || 0;
    const totalSecs = d?.runtime ? d.runtime * 60 : 0;
    const derivedPct =
      watchedSecs > 0 && totalSecs > 0
        ? Math.floor((watchedSecs / totalSecs) * 100)
        : 0;
    const displayPct = pct > 0 ? pct : derivedPct;
    const fmt = (s) => {
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const sec = Math.floor(s % 60);
      return h > 0
        ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
        : `${m}:${String(sec).padStart(2, "0")}`;
    };
    const progressLabel =
      watchedSecs > 0 && totalSecs > 0
        ? `${fmt(watchedSecs)} / ${fmt(totalSecs)}`
        : watchedSecs > 0
          ? fmt(watchedSecs)
          : displayPct > 0
            ? `${displayPct}%`
            : null;
    return { watchedSecs, totalSecs, displayPct, progressLabel };
  }, [progressKey, pct, d?.runtime]);

  // Read threshold from settings (default 20s), stable across renders
  const [watchedThreshold] = useState(
    () => storage.get("watchedThreshold") ?? 20,
  );

  useEffect(() => {
    let mounted = true;
    setDetailsError(false);
    tmdbFetch(`/movie/${item.id}`, apiKey)
      .then((d) => {
        if (mounted) setDetails(d);
      })
      .catch(() => {
        if (!mounted) return;
        setDetails(item);
        setDetailsError(true);
      });
    return () => {
      mounted = false;
    };
  }, [item.id, apiKey, detailsAttempt]);

  useEffect(() => {
    let mounted = true;
    fetchMovieRating(item.id, apiKey, ratingCountry).then((r) => {
      if (mounted) setRating(r);
    });
    return () => {
      mounted = false;
    };
  }, [item.id, apiKey, ratingCountry]);

  useEffect(() => {
    let mounted = true;
    tmdbFetch(`/movie/${item.id}/videos`, apiKey)
      .then((data) => {
        if (!mounted) return;
        const videos = data.results || [];
        const trailer =
          videos.find((v) => v.type === "Trailer" && v.site === "YouTube") ||
          videos.find((v) => v.site === "YouTube");
        if (trailer) setTrailerKey(trailer.key);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [item.id, apiKey]);

  // Fetch movie collection (sequels/prequels)
  useEffect(() => {
    setCollection(null);
    if (!details?.belongs_to_collection?.id) return;
    let mounted = true;
    tmdbFetch(`/collection/${details.belongs_to_collection.id}`, apiKey)
      .then((data) => {
        if (!mounted) return;
        const parts = (data.parts || [])
          .map((p) => ({ ...p, media_type: "movie" }))
          .sort((a, b) =>
            (a.release_date || "").localeCompare(b.release_date || ""),
          );
        if (parts.length > 1) {
          setCollection({ name: data.name, parts });
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [details?.belongs_to_collection?.id, apiKey]);

  // Upstream clears AniList data on every movie/source/dub switch (the
  // stream itself is reset inside usePlayerStream / <Player>).
  useEffect(() => {
    setAnilistData(null);
  }, [item.id, playerSource, dubMode]);

  // Fetch AniList data + auto-set source for anime/non-anime. The match is
  // picked by TMDB's release date: it waits for the details.
  const detailsSettled = !!details || detailsError;
  useEffect(() => {
    let mounted = true;
    if (isAnime) {
      if (detailsSettled)
        fetchAnilistData(animeTitle(item, details), "ANIME", item.id, {
          date: animeDate(item, details),
          kind: "movie",
        }).then((data) => {
          if (mounted && data) setAnilistData(data);
        });
      // Switch to anime source if current source is not an anime source
      // (anime-only tagged sources and anime-capable ones like Vidnest are fine)
      if (!sourceIsAnimeCapable(playerSource)) {
        const saved = storage.get("playerSource");
        setPlayerSource(
          sourceIsAnimeCapable(saved) ? saved : ANIME_DEFAULT_SOURCE,
        );
      }
    } else {
      // Switch back to non-anime source if current source is anime-only
      const currentSrc = PLAYER_SOURCES.find((s) => s.id === playerSource);
      if (currentSrc?.tag) {
        const saved = storage.get("playerSource");
        const savedSrc = PLAYER_SOURCES.find((s) => s.id === saved);
        setPlayerSource(!savedSrc?.tag ? saved : NON_ANIME_DEFAULT_SOURCE);
      }
    }
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once details are in
  }, [item.id, isAnime, detailsSettled]);

  const handlePlay = useCallback(() => {
    clearCaptured();
    setPlaying(true);
    onHistory({ ...d, media_type: "movie" });
  }, [d, onHistory, clearCaptured]);

  // Smart primary action (§17.5 WP2).
  const watchRow = useLibrary((s) => s.watch[`movie:${item.id}`]);
  const primary = useMemo(() => {
    const a = movieAction(
      watchRow ? { [`movie:${item.id}`]: watchRow } : {},
      item.id,
    );
    if (a.kind === "resume" && a.minutesLeft == null && d.runtime > 0) {
      a.minutesLeft = Math.max(1, Math.ceil(d.runtime - a.seconds / 60));
    }
    return a;
  }, [watchRow, item.id, d.runtime]);

  const startDownload = useCallback(() => {
    if (playing && m3u8Url) return setShowDownload(true);
    setPendingDownload(true);
    if (!playing) handlePlay();
  }, [playing, m3u8Url, handlePlay]);

  useEffect(() => {
    if (pendingDownload && m3u8Url) {
      setPendingDownload(false);
      setShowDownload(true);
    }
  }, [pendingDownload, m3u8Url]);

  // "Open this title and play / download" from elsewhere (quick actions,
  // Continue Watching, the hero). Taken once per navigation.
  useEffect(() => {
    const intent = takeIntent(item);
    if (intent?.action === "play") handlePlay();
    else if (intent?.action === "download") startDownload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item]);

  const handleSetDownloaderFolder = useCallback((folder) => {
    setDownloaderFolder(folder);
    storage.set("downloaderFolder", folder);
  }, []);

  // Prefer AniList metadata for anime when available
  const displayOverview =
    isAnime && anilistData?.description
      ? cleanAnilistDescription(anilistData.description)
      : d.overview;
  const displayScore =
    isAnime && anilistData?.averageScore
      ? (anilistData.averageScore / 10).toFixed(1)
      : d.vote_average > 0
        ? d.vote_average.toFixed(1)
        : null;
  const displayGenres =
    isAnime && anilistData?.genres?.length
      ? anilistData.genres.map((g, i) => ({ id: i, name: g }))
      : d.genres || [];

  // Our player's source pages for this movie (the player, and the search
  // that starts while this page is open).
  const getHarvestTargets = () =>
    buildHarvestTargets({
      sources: PLAYER_SOURCES,
      type: "movie",
      tmdbId: item.id,
      isAnime,
      anilistId: anilistData?.id ?? null,
      animeEpisode: 1,
      dubMode,
      apiKey,
      titleKey: `movie:${item.id}`,
      accentColor: playerAccentColor,
      subLang: playerSubLang,
    });
  const runtimeS = details?.runtime ? details.runtime * 60 : null;

  // Unreleased detection
  const isUnreleased = useMemo(() => {
    if (!d.release_date) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return new Date(d.release_date) > today;
  }, [d.release_date]);

  // A second on this page: start finding the stream before Play.
  useDetailsPreSearch({
    runKey: `movie:${item.id}|${dubMode || ""}`,
    ready:
      !!details && !restricted && !isUnreleased && (!isAnime || !!anilistData),
    playing,
    getTargets: getHarvestTargets,
    runtimeS,
    titleKey: `movie:${item.id}`,
    anime: isAnime
      ? {
          title: playTitle,
          seasonNumber: 1,
          episodeNumber: 1,
          isMovie: true,
          translationType: dubMode,
        }
      : null,
  });

  // Check if this movie is already downloaded or currently downloading
  const movieDownload = (downloads || []).find(
    (dl) =>
      dl.mediaType === "movie" &&
      (dl.tmdbId === item.id || dl.mediaId === item.id) &&
      (dl.status === "completed" ||
        dl.status === "local" ||
        dl.status === "downloading"),
  );

  return (
    <div className="fade-in">
      {!details && (
        <div className="details-loading" role="status">
          <div className="spinner" />
        </div>
      )}
      {detailsError && (
        <DetailsError onRetry={() => setDetailsAttempt((n) => n + 1)} />
      )}
      <div className="detail-hero" data-focus-shelf="top">
        <div
          className="detail-bg"
          style={{
            backgroundImage: d.backdrop_path
              ? `url(${imgUrl(d.backdrop_path, "w1280")})`
              : undefined,
          }}
        />
        <div className="detail-gradient" />
        <div className="detail-content">
          <div className="detail-poster" style={{ position: "relative" }}>
            {d.poster_path ? (
              <img src={imgUrl(d.poster_path)} alt={title} loading="lazy" />
            ) : (
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "var(--text3)",
                }}
              >
                <FilmIcon />
              </div>
            )}
            {isWatched && (
              <div className="detail-watched-badge">
                <WatchedIcon size={36} />
              </div>
            )}
          </div>
          <div className="detail-info">
            <div className="detail-type">{t("common.movie")}</div>
            <div className="detail-title">{title}</div>
            <div className="genres">
              {displayGenres.map((g) => (
                <span key={g.id} className="genre-tag">
                  {g.name}
                </span>
              ))}
            </div>
            <div className="detail-meta">
              {displayScore && (
                <span className="detail-rating">
                  <StarIcon /> {displayScore}
                </span>
              )}
              {year && <span>{year}</span>}
              {d.runtime && (
                <span>{t("movie.runtimeMin", { runtime: d.runtime })}</span>
              )}
              {d.original_language && (
                <span>{d.original_language?.toUpperCase()}</span>
              )}
            </div>
            {rating.cert && (
              <div
                className={`age-rating-pill${restricted ? " age-rating-pill--restricted" : ""}`}
              >
                {restricted ? (
                  <RatingLockIcon size={13} />
                ) : (
                  <RatingShieldIcon size={13} />
                )}
                <span className="age-rating-pill-cert">{rating.cert}</span>
                {restricted && (
                  <span className="age-rating-pill-label">
                    {t("movie.inappropriateAge")}
                  </span>
                )}
              </div>
            )}
            <ExpandableText
              className="detail-overview"
              text={displayOverview}
            />
            {(!isWatched || rewatching) && displayPct > 0 && (
              <div
                className="progress-bar-row"
                style={{ marginBottom: "0.75rem" }}
              >
                <div className="progress-bar-outer">
                  <div
                    className="progress-bar-fill"
                    style={{ width: `${Math.min(displayPct, 100)}%` }}
                  />
                </div>
                <span style={{ fontSize: "0.75rem", color: "var(--text3)" }}>
                  {rewatching
                    ? t("movie.rewatchingLabel", { progress: progressLabel })
                    : progressLabel}
                </span>
              </div>
            )}
            <div className="detail-actions">
              {isUnreleased ? (
                <button
                  className="btn btn-primary btn-restricted"
                  disabled
                  title={t("movie.notReleasedYet")}
                >
                  {t("movie.unreleased")}
                </button>
              ) : restricted ? (
                <button
                  className="btn btn-primary btn-restricted"
                  disabled
                  title={t("movie.restrictedTitle")}
                >
                  {t("movie.restricted")}
                </button>
              ) : (
                <button
                  className="btn btn-primary"
                  data-primary-action
                  onClick={handlePlay}
                >
                  <PlayIcon />{" "}
                  {playing ? t("movie.restart") : actionLabel(primary, t)}
                </button>
              )}
              <LibraryButton item={item} mediaType="movie" details={details} />
              <button
                className="btn btn-secondary"
                onClick={onSave}
                aria-pressed={isSaved}
              >
                {isSaved ? <BookmarkFillIcon /> : <BookmarkIcon />}
                {t("actions.watchLater")}
              </button>
              {trailerKey &&
                (restricted ? (
                  <button
                    className="btn btn-secondary btn-restricted"
                    disabled
                    title={t("movie.restrictedTitle")}
                  >
                    {t("movie.trailerRestricted")}
                  </button>
                ) : (
                  <button
                    className="btn btn-secondary"
                    onClick={() => setShowTrailer(true)}
                  >
                    <TrailerIcon /> {t("movie.trailer")}
                  </button>
                ))}
              {isElectron &&
                !isUnreleased &&
                !restricted &&
                (movieDownload ? (
                  <button
                    className="btn btn-secondary"
                    onClick={() => onGoToDownloads?.(movieDownload.id)}
                  >
                    <DownloadIcon /> {t("actions.inDownloads")}
                  </button>
                ) : (
                  <button
                    className="btn btn-secondary"
                    onClick={startDownload}
                    disabled={pendingDownload}
                  >
                    <DownloadIcon /> {t("actions.download")}
                  </button>
                ))}
              <button
                className="btn btn-ghost"
                aria-haspopup="menu"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMoreMenu({
                    x: r.left,
                    y: r.bottom + 4,
                    el: e.currentTarget,
                  });
                }}
              >
                {t("actions.more")} ▾
              </button>
            </div>
            {isWatched && (
              <div className="detail-watched-line">
                <WatchedIcon size={14} />{" "}
                {playCount > 1
                  ? t("movie.watchedTimes", { count: playCount })
                  : t("movie.watched")}
              </div>
            )}
          </div>
        </div>
      </div>

      {playing && !restricted && !isUnreleased && (
        <div className="section">
          <div className="player-close-row">
            <button className="btn btn-ghost" onClick={() => setPlaying(false)}>
              ✕ {t("actions.closePlayer")}
            </button>
          </div>
          <Player
            stream={stream}
            directUrl={playerDirectUrl}
            streamKey={`${item.id}|${playerSource}|${dubMode}`}
            chainKey={`movie:${item.id}`}
            titleKey={`movie:${item.id}`}
            tier5Media={{ type: "movie", tmdbId: item.id }}
            getRecipeTargets={() =>
              buildRecipeTargets({ type: "movie", tmdbId: item.id })
            }
            isAnime={isAnime}
            srcId={srcId}
            title={item.title}
            loaderWhat="movie"
            resolveErrorTitle={t("movie.notFoundOnHiAnime")}
            showDubToggle={
              stream.isAsync || (isAnime && sourceSupportsAnime(playerSource))
            }
            blockedCount={blockedSession}
            onShowBlocked={() => setShowBlockedModal(true)}
            download={movieDownload}
            onDownload={() => setShowDownload(true)}
            onGoToDownload={onGoToDownloads}
            onExit={() => setPlaying(false)}
            progressKey={progressKey}
            progressResetKey={String(isWatched)}
            onSaveProgress={saveProgress}
            resumeAt={libraryStore.getState().resumePositionOf(progressKey)}
            onMarkWatched={onMarkWatched}
            watchedThreshold={watchedThreshold}
            getHarvestTargets={getHarvestTargets}
            runtimeS={runtimeS}
            subtitle={d.release_date ? d.release_date.slice(0, 4) : ""}
            backdrop={d.backdrop_path ? imgUrl(d.backdrop_path, "w1280") : null}
            posterUrl={d.poster_path ? imgUrl(d.poster_path) : null}
            subtitleQuery={{ tmdbId: item.id, mediaType: "movie" }}
            animeResolve={
              isAnime
                ? {
                    title: playTitle,
                    seasonNumber: 1,
                    episodeNumber: 1,
                    isMovie: true,
                  }
                : null
            }
          />

          {displayPct > 0 && (
            <div className="progress-bar-row">
              <div className="progress-bar-outer">
                <div
                  className="progress-bar-fill"
                  style={{ width: `${Math.min(displayPct, 100)}%` }}
                />
              </div>
              <span style={{ fontSize: "0.75rem", color: "var(--text3)" }}>
                {progressLabel}
              </span>
            </div>
          )}
        </div>
      )}

      {collection && onSelect && (
        <div className="section">
          <div className="section-title">{collection.name}</div>
          <div className="scroll-row">
            {collection.parts.map((part) => {
              const pk = `movie_${part.id}`;
              const isCurrent = part.id === item.id;
              return (
                <CollectionCard
                  key={part.id}
                  part={part}
                  pk={pk}
                  isCurrent={isCurrent}
                  onSelect={onSelect}
                  progress={progress[pk] || 0}
                  watched={watched}
                  onMarkWatched={onMarkWatched}
                  onMarkUnwatched={onMarkUnwatched}
                />
              );
            })}
          </div>
        </div>
      )}

      {moreMenu && (
        <QuickActionsMenu
          anchor={moreMenu}
          title={title}
          returnFocus={moreMenu.el}
          onClose={() => setMoreMenu(null)}
          groups={[
            [{ id: "cast", label: t("actions.cast") }],
            [
              {
                id: "addToPlaylist",
                label: t("actions.addToPlaylist"),
                submenu: () => (
                  <PlaylistPicker item={{ ...d, media_type: "movie" }} />
                ),
              },
            ],
            [
              ...(isUnreleased
                ? []
                : [
                    isWatched
                      ? {
                          id: "markUnwatched",
                          label: t("actions.markUnwatched"),
                        }
                      : { id: "markWatched", label: t("actions.markWatched") },
                  ]),
              ...(resumeSecs > 0 && !restricted && !isUnreleased
                ? [{ id: "startOver", label: t("actions.startOver") }]
                : []),
              ...(hasProgress && !isWatched
                ? [{ id: "clearProgress", label: t("actions.clearProgress") }]
                : []),
            ],
          ].filter((g) => g.length)}
          onSelect={(id) => {
            setMoreMenu(null);
            if (id === "cast") setShowCast(true);
            else if (id === "markWatched") onMarkWatched?.(progressKey);
            else if (id === "markUnwatched") onMarkUnwatched?.(progressKey);
            else if (id === "startOver") {
              // From the top; a watched title stays watched.
              saveProgress(progressKey, 0, { seconds: 0 });
              storage.set("dlTime_" + progressKey, null);
              handlePlay();
            } else if (id === "clearProgress") {
              saveProgress(progressKey, 0);
              storage.set("dlTime_" + progressKey, null);
            }
          }}
        />
      )}

      {showTrailer && trailerKey && (
        <TrailerModal
          trailerKey={trailerKey}
          title={title}
          onClose={() => setShowTrailer(false)}
        />
      )}

      {showCast && (
        <CastModal
          cast={credits.cast}
          crew={credits.crew}
          title={title}
          onClose={() => setShowCast(false)}
          onOpenPerson={onOpenPerson}
        />
      )}

      {showBlockedModal && (
        <BlockedStatsModal
          sessionDomains={getBlockedDomains()}
          sessionTotal={blockedSession}
          alltimeTotal={blockedAlltime}
          onClose={() => setShowBlockedModal(false)}
        />
      )}

      {showDownload && (
        <DownloadModal
          onClose={() => setShowDownload(false)}
          m3u8Url={m3u8Url}
          subtitles={interceptedSubs}
          mediaName={mediaName}
          downloaderFolder={downloaderFolder}
          setDownloaderFolder={handleSetDownloaderFolder}
          onOpenSettings={onSettings}
          onDownloadStarted={onDownloadStarted}
          mediaId={item.id}
          mediaType="movie"
          posterPath={d.poster_path}
          tmdbId={item.id}
        />
      )}
    </div>
  );
}

// ── CollectionCard ─────────────────────────────────────────────────────────
// Isolated memo'd wrapper so the onClick for each collection part is stable
// and doesn't cause MediaCard to re-render on every progress tick.
const CollectionCard = memo(function CollectionCard({
  part,
  isCurrent,
  onSelect,
  progress,
  watched,
  onMarkWatched,
  onMarkUnwatched,
}) {
  const handleClick = useCallback(() => onSelect(part), [onSelect, part]);
  return (
    <div
      style={{
        opacity: isCurrent ? 0.5 : 1,
        pointerEvents: isCurrent ? "none" : "auto",
      }}
    >
      <MediaCard
        item={part}
        onClick={handleClick}
        progress={progress}
        watched={watched}
        onMarkWatched={onMarkWatched}
        onMarkUnwatched={onMarkUnwatched}
      />
    </div>
  );
});
