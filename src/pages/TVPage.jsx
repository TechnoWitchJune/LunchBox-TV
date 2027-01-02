import { useState, useEffect, useRef, useMemo, useCallback, memo } from "react";
import { pressable } from "../utils/pressable";
import { useDialog } from "../utils/useDialog";
import { useTabStep } from "../utils/tabStep";
import DetailsError from "../components/DetailsError";
import LibraryButton from "../components/LibraryButton";
import ExpandableText from "../components/ExpandableText";
import { useTranslation, Trans } from "react-i18next";
import i18n from "../i18n";
import {
  EPISODE_GROUP_IDS,
  buildEpisodeGroupMap,
} from "../utils/episodeMappings";
import {
  tmdbFetch,
  imgUrl,
  PLAYER_SOURCES,
  TV_SOURCES,
  getSourceUrl,
  sourceSupportsAnime,
  sourceIsAnimeCapable,
  sourceIsMovieOnly,
  getAnimeSourceUrl,
  fetchAnilistData,
  fetchEpisodeGroup,
  buildAnilistSeasons,
  cleanAnilistDescription,
  isAnimeContent,
  ANIME_DEFAULT_SOURCE,
  NON_ANIME_DEFAULT_SOURCE,
} from "../utils/api";
import {
  BookmarkIcon,
  BookmarkFillIcon,
  StarIcon,
  PlayIcon,
  TVIcon,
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
import { storage, STORAGE_KEYS, isElectron } from "../utils/storage";
import { useAutoplay } from "../utils/useAutoplay";
import { fetchAniSkipTimings } from "../utils/aniSkip";
import {
  fetchTVRating,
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
import {
  realSeasons,
  usesAnilistSeasons,
  tmdbSeasonFor,
  groupSeasons,
  groupEpisodes,
  sliceAnilistEpisodes,
  sourceEpisode,
  anilistIdFor,
  loadShow,
  resolveEpisode,
  animeDate,
  animeTitle,
} from "../utils/episodeTargets";
import { useDetailsPreSearch } from "../components/player/useDetailsPreSearch";
import { libraryStore, useLibrary } from "../store/library";
import QuickActionsMenu from "../components/quickActions/QuickActionsMenu";
import PlaylistPicker from "../components/quickActions/PlaylistPicker";
import { takeIntent } from "../utils/intent";
import { seriesAction, actionLabel } from "../utils/primaryAction";
import { usePlayerStream } from "../components/player/usePlayerStream";
import { seekToJs } from "../components/player/progress";

// ── Partial-circle progress icon (cached per pct tier) ───────────────────────
// Uses a single SVG arc. Three instances (25/50/75)
function _makePartialCircle(pct) {
  const r = 5;
  const cx = 7;
  const cy = 7;
  const angle = (pct / 100) * 2 * Math.PI - Math.PI / 2;
  const x = cx + r * Math.cos(angle);
  const y = cy + r * Math.sin(angle);
  const large = pct > 50 ? 1 : 0;
  return (
    <svg
      width="0.875rem"
      height="0.875rem"
      viewBox="0 0 14 14"
      style={{
        display: "inline-block",
        verticalAlign: "middle",
        marginRight: "0.25rem",
        flexShrink: 0,
      }}
    >
      {/* Background ring */}
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        opacity="0.25"
      />
      {/* Filled arc */}
      <path
        d={`M ${cx} ${cy - r} A ${r} ${r} 0 ${large} 1 ${x.toFixed(3)} ${y.toFixed(3)} L ${cx} ${cy} Z`}
        fill="currentColor"
        opacity="0.9"
      />
    </svg>
  );
}
const _CIRCLE_25 = _makePartialCircle(25);
const _CIRCLE_50 = _makePartialCircle(50);
const _CIRCLE_75 = _makePartialCircle(75);
const _CIRCLE_MAP = { 25: _CIRCLE_25, 50: _CIRCLE_50, 75: _CIRCLE_75 };
function PartialCircleIcon({ pct }) {
  return _CIRCLE_MAP[pct] ?? null;
}

// Expandable episode description
function EpisodeDesc({ overview, episodeName }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const dialogRef = useDialog(() => setOpen(false), { enabled: open });
  const wrapRef = useRef(null);
  // View/Select (−) or Shift+F10 on the episode card opens it (the card's
  // data-select-hint; feedback.md): More itself is mouse-only.
  useEffect(() => {
    const card = wrapRef.current?.closest(".episode-card");
    if (!card) return;
    const onSelect = () => setOpen(true);
    card.addEventListener("lbx:select", onSelect);
    return () => card.removeEventListener("lbx:select", onSelect);
  }, [overview]);
  if (!overview) return <div className="episode-desc" />;

  return (
    <>
      <div className="episode-desc-wrap" ref={wrapRef}>
        <div className="episode-desc">{overview}</div>
        <button
          className="episode-desc-toggle"
          tabIndex={-1}
          data-gamepad-ignore
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
        >
          {t("tv.episodes.more")}
        </button>
      </div>

      {open && (
        <div
          ref={dialogRef}
          className="ep-desc-overlay"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(false);
          }}
        >
          <div className="ep-desc-popup" onClick={(e) => e.stopPropagation()}>
            {episodeName && (
              <div className="ep-desc-popup-title">{episodeName}</div>
            )}
            <p className="ep-desc-popup-text">{overview}</p>
            <button
              className="ep-desc-popup-close"
              onClick={() => setOpen(false)}
            >
              {t("common.close")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// Injected into the webview DOM
const INJECT_SKIP_CONTROLS = `
(function() {
  if (window.__skipControlsInjected) return;
  var style = document.createElement('style');
  style.innerHTML =
    '*:focus, *:focus-visible {' +
    'outline: none !important;' +
    'box-shadow: none !important;' +
    '}' +
    'video:focus, video:focus-visible {' +
    'outline: none !important;' +
    'box-shadow: none !important;' +
    '}';
  document.head.appendChild(style);
  window.__skipControlsInjected = true;

  var BACK_SVG = '<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"width:26px;height:26px\"><polyline points=\"1 4 1 10 7 10\"/><path d=\"M3.51 15a9 9 0 1 0 .49-4.53\"/><text x=\"13.5\" y=\"15.5\" text-anchor=\"middle\" font-size=\"6.5\" fill=\"currentColor\" stroke=\"none\" font-weight=\"800\" font-family=\"system-ui,sans-serif\">15</text></svg>';
  var FWD_SVG  = '<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"width:26px;height:26px\"><polyline points=\"23 4 23 10 17 10\"/><path d=\"M20.49 15a9 9 0 1 1-.49-4.53\"/><text x=\"10.5\" y=\"15.5\" text-anchor=\"middle\" font-size=\"6.5\" fill=\"currentColor\" stroke=\"none\" font-weight=\"800\" font-family=\"system-ui,sans-serif\">15</text></svg>';

  var wrap = document.createElement('div');
  wrap.id = '__skip-ui';
  wrap.style.cssText = [
    'position:fixed',
    'top:0','left:0','right:0','bottom:0',
    'pointer-events:none',
    'z-index:2147483647',
    'opacity:0',
    'transition:opacity 0.25s ease',
  ].join(';');

  function makeBtn(seconds, svg, label, side) {
    var btn = document.createElement('button');
    btn.innerHTML = svg + '<span style="font-size:11px;font-family:system-ui,sans-serif">' + label + '</span>';
    btn.setAttribute('tabindex', '-1');
    btn.title = label;
    btn.style.cssText = [
      'pointer-events:auto',
      'background:rgba(0,0,0,0.72)',
      'border:1px solid rgba(255,255,255,0.18)',
      'border-radius:8px',
      'color:white',
      'cursor:pointer',
      'padding:10px 18px',
      'display:flex',
      'align-items:center',
      'gap:7px',
      'backdrop-filter:blur(6px)',
      '-webkit-backdrop-filter:blur(6px)',
      'transition:background 0.15s',
      'font-size:12px',
    ].join(';');
    btn.style.position = 'absolute';
    btn.style.top = '50%';
    btn.style.transform = 'translateY(-50%)';

    if (side === 'left') {
      btn.style.left = '24px';
    } else {
      btn.style.right = '24px';
    }
    btn.onmouseenter = function() { btn.style.background = 'color-mix(in srgb, var(--accent) 85%, transparent)'; btn.style.borderColor = '#e5091466'; };
    btn.onmouseleave = function() { btn.style.background = 'rgba(0,0,0,0.72)'; btn.style.borderColor = 'rgba(255,255,255,0.18)'; };
    btn.onclick = function(e) {
      e.stopPropagation();
      var v = document.querySelector('video');
      if (v) v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + seconds));
      show();
    };
    return btn;
  }

  wrap.appendChild(makeBtn(-15, BACK_SVG, '−15s', 'left'));
  wrap.appendChild(makeBtn(15,  FWD_SVG,  '+15s', 'right'));
  document.documentElement.appendChild(wrap);

  var idleTimer;
  function show() {
    wrap.style.opacity = '1';
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function() { wrap.style.opacity = '0'; }, 2500);
  }
  document.addEventListener('mousemove', show, true);
  document.addEventListener('keydown', function(e) {
    const active = document.activeElement;

    // Keine Shortcuts wenn User tippt
    if (
      active &&
      active.matches('input, textarea, [contenteditable="true"]')
    ) {
      return;
    }

    // Key repeat blockieren (wenn Taste gehalten wird)
    if (e.repeat) return;

    const v = document.querySelector('video');
    if (!v) return;

    // Throttle (max 1 Aktion alle 250ms)
    const now = Date.now();
    if (window.__skipKeyCooldown && now < window.__skipKeyCooldown) return;
    window.__skipKeyCooldown = now + 250;

    if (e.code === 'Space') {
      e.preventDefault(); // verhindert Scrollen
      if (v.paused) v.play();
      else v.pause();
      show();
    }

    if (e.key === 'ArrowLeft') {
      v.currentTime = Math.max(0, v.currentTime - 10);
      show();
    }

    if (e.key === 'ArrowRight') {
      v.currentTime = Math.min(v.duration || 0, v.currentTime + 10);
      show();
    }
  }, true);
})();
`;

// ── Release-date helpers ─────────────────────────────────────────────────────
// Parses "YYYY-MM-DD" as LOCAL midnight (new Date("YYYY-MM-DD") would be UTC
// midnight and shift the release day depending on the user's timezone).
function parseAirDate(airDate) {
  if (!airDate) return null;
  const [y, m, d] = String(airDate).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

// Recompute on every call so the value never goes stale when the app stays
// open past midnight.
function startOfToday() {
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return t;
}

// True only if the air date lies strictly in the future. Episodes without a
// known air date are treated as released.
function isUnreleased(airDate) {
  const target = parseAirDate(airDate);
  return !!target && target > startOfToday();
}

function getDaysUntilRelease(airDate) {
  const target = parseAirDate(airDate);
  if (!target) return "";
  const days = Math.round((target - startOfToday()) / 86400000);
  if (days <= 0) return i18n.t("tv.episodes.releasingToday");
  return i18n.t("tv.episodes.daysLeft", { count: days });
}

export default function TVPage({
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
  onEpisodeChange,
  onOpenPerson,
}) {
  const { t } = useTranslation();
  const [details, setDetails] = useState(null);
  const [detailsError, setDetailsError] = useState(false);
  const [detailsAttempt, setDetailsAttempt] = useState(0);
  const [seasonData, setSeasonData] = useState(null);
  const [failedSeasons, setFailedSeasons] = useState(() => new Set()); // season numbers which give 404 on TMDB
  const [selectedSeason, setSelectedSeason] = useState(() =>
    item.season != null ? Number(item.season) : 1,
  );
  const [selectedEp, setSelectedEp] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingSeason, setLoadingSeason] = useState(false);
  const [showDownload, setShowDownload] = useState(false);
  const [trailerKey, setTrailerKey] = useState(null);
  const [showTrailer, setShowTrailer] = useState(false);
  // Open again on Back from an actor page opened from it.
  const [showCast, setShowCast] = useState(castReopens);
  const credits = useCredits("tv", item.id, apiKey);
  // Accent colour + subtitle lang come from App-level state (via props),
  // so they are always fresh after Settings save without any extra storage reads.
  const playerAccentColor = playerSettings?.accentColor ?? null;
  const playerSubLang = playerSettings?.subtitleLang ?? null;
  const [anilistData, setAnilistData] = useState(null);
  const [anilistSeasons, setAnilistSeasons] = useState(null); // [{seasonNum, title, episodes, year}]
  const [anilistLoading, setAnilistLoading] = useState(false);
  const [episodeGroupData, setEpisodeGroupData] = useState(null); // Raw TMDB episode group response
  const [episodeGroupMap, setEpisodeGroupMap] = useState(null); // Map built from TMDB episode group

  // Source, sub/dub, async resolution and captured stream URLs
  const playEpNum = selectedEp?.episode_number;
  const stream = usePlayerStream({
    playing,
    resetKey: `${item.id}|${selectedSeason}|${playEpNum}`,
    resolve: selectedEp
      ? {
          failoverBase: `tv_${item.id}_s${selectedSeason}_e${playEpNum}`,
          title: (details || item).name || (details || item).title,
          seasonNumber: selectedSeason,
          episodeNumber: playEpNum,
          progressKey: `tv_${item.id}_s${selectedSeason}e${playEpNum}`,
          errors: {
            localPlayerFailed: t("tv.errors.localPlayerFailed"),
            notFound: t("tv.errors.episodeNotFound"),
            generic: t("tv.errors.generic"),
          },
        }
      : null,
  });
  const {
    playerSource,
    setPlayerSource,
    dubMode,
    isAsync,
    m3u8Url,
    interceptedSubs,
    resetStream,
  } = stream;

  // ID the selected source expects (TMDB id, or converted IMDb id)
  const srcId = useSourceId(playerSource, "tv", item.id, apiKey);
  // AniSkip
  const [skipTimings, setSkipTimings] = useState(null); // { intro?, outro? }
  const [skipPrompt, setSkipPrompt] = useState(null); // "intro" | "outro" | null
  const [introSkipMode] = useState(
    () => storage.get(STORAGE_KEYS.INTRO_SKIP_MODE) || "off",
  );
  // The guest <webview> rendered by <Player>, for AniSkip / skip controls
  const webviewRef = useRef(null);
  const watchedRef = useRef(watched);
  watchedRef.current = watched;

  // Derived: detect anime before any effects so effects can use it
  const isAnime = useMemo(
    () => isAnimeContent(item, details),
    [item.id, details],
  );

  const [downloaderFolder, setDownloaderFolder] = useState(
    () => storage.get("downloaderFolder") || "",
  );
  const [epMenu, setEpMenu] = useState(null); // { x, y, pk, el? }
  const [moreMenu, setMoreMenu] = useState(null); // { x, y, el }
  // "Play this episode" waiting for its season to load (intents and the
  // primary button): { season, episode, download? } — season null = decide
  // with seriesAction once details are in.
  const [pendingPlay, setPendingPlay] = useState(null);
  const [pendingDownload, setPendingDownload] = useState(false);

  // Blocked request stats, reset key includes season+episode so counter resets on each ep
  const blockedResetKey = `${item.id}_s${selectedSeason}_e${selectedEp?.episode_number ?? 0}`;
  const {
    sessionTotal: blockedSession,
    alltimeTotal: blockedAlltime,
    showModal: showBlockedModal,
    setShowModal: setShowBlockedModal,
    getSessionDomains: getBlockedDomains,
  } = useBlockedStats(blockedResetKey);

  // Age rating
  const [rating, setRating] = useState({ cert: null, minAge: null });
  const ageLimitSetting = useMemo(() => getAgeLimitSetting(storage), []);
  const ratingCountry = useMemo(() => getRatingCountry(storage), []);
  const restricted = isRestricted(rating.minAge, ageLimitSetting);
  const [seasonMenu, setSeasonMenu] = useState(null); // { x, y, seasonNum }

  // Report the currently selected episode up to App.jsx for Discord RPC
  useEffect(() => {
    if (!onEpisodeChange) return;
    if (!selectedEp) {
      onEpisodeChange(null);
      return;
    }
    onEpisodeChange({
      season: selectedSeason,
      episode: selectedEp.episode_number,
      episodeName: selectedEp.name || null,
    });
  }, [onEpisodeChange, selectedSeason, selectedEp?.episode_number]);

  const resetAutoplayRef = useRef(() => {});
  const triggerAutoplayRef = useRef(() => {});
  const setCountdownStartedRef = useRef(() => {});
  const localCountdownStartedRef = useRef(false);

  // Read threshold from settings (default 20s), stable across renders
  const [watchedThreshold] = useState(
    () => storage.get("watchedThreshold") ?? 20,
  );
  const autoMarkedRef = useRef(false);
  const lastKnownTimeRef = useRef(0);
  const durationRef = useRef(0); // tracked for AniSkip progress bar markers
  const seekBackCooldownRef = useRef(0);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setDetailsError(false);
    tmdbFetch(`/tv/${item.id}`, apiKey)
      .then((d) => {
        if (!mounted) return;
        setDetails(d);
        // Only fall back when no specific season was requested
        if (item.season == null) {
          const validSeasons = (d.seasons || []).filter(
            (s) => s.season_number > 0,
          );
          // Find the lowest season that isn't fully watched
          const incomplete = validSeasons.find((s) => {
            const count = s.episode_count || 0;
            if (!count) return false;
            for (let i = 1; i <= count; i++) {
              if (
                !watchedRef.current?.[`tv_${item.id}_s${s.season_number}e${i}`]
              )
                return true;
            }
            return false;
          });
          const target = incomplete || validSeasons[0] || d.seasons?.[0];
          if (target) setSelectedSeason(target.season_number);
        }
      })
      .catch(() => {
        if (!mounted) return;
        setDetails(item);
        setDetailsError(true);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [item.id, apiKey, detailsAttempt]);

  // ── Fetch episode group mapping if this show has one ─────────────────────
  useEffect(() => {
    const groupId = EPISODE_GROUP_IDS[Number(item.id)];
    if (!groupId || !apiKey) {
      setEpisodeGroupData(null);
      setEpisodeGroupMap(null);
      return;
    }
    let mounted = true;
    fetchEpisodeGroup(groupId, apiKey)
      .then((data) => {
        if (!mounted) return;
        setEpisodeGroupData(data);
        setEpisodeGroupMap(buildEpisodeGroupMap(data));
      })
      .catch(() => {
        if (mounted) {
          setEpisodeGroupData(null);
          setEpisodeGroupMap(null);
        }
      });
    return () => {
      mounted = false;
    };
  }, [item.id, apiKey]);

  useEffect(() => {
    let mounted = true;
    tmdbFetch(`/tv/${item.id}/videos`, apiKey)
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

  useEffect(() => {
    let mounted = true;
    fetchTVRating(item.id, apiKey, ratingCountry).then((r) => {
      if (mounted) setRating(r);
    });
    return () => {
      mounted = false;
    };
  }, [item.id, apiKey, ratingCountry]);

  useEffect(() => {
    if (!apiKey || !item.id) return;
    // Episode group data already contains all episodes -> no TMDB season fetch
    if (episodeGroupData) {
      setSelectedEp(null);
      setPlaying(false);
      setSeasonData(null);
      setLoadingSeason(false);
      return;
    }
    setLoadingSeason(true);
    setSelectedEp(null);
    setPlaying(false);
    setSeasonData(null); // clear stale episodes immediately
    // AniList virtual seasons on a single-season show: always fetch TMDB S1.
    const tmdbSeasonToFetch = tmdbSeasonFor({
      isAnime,
      anilistSeasons,
      tmdbSeasons,
      season: selectedSeason,
    });
    let mounted = true;
    tmdbFetch(`/tv/${item.id}/season/${tmdbSeasonToFetch}`, apiKey)
      .then((d) => {
        if (mounted) setSeasonData(d);
      })
      .catch(() => {
        if (mounted) {
          setSeasonData(null);
          // Record this season as unavailable (e.g. TMDB has no episode data for it)
          if (selectedSeason === 0) {
            setFailedSeasons((prev) => new Set([...prev, selectedSeason]));
          }
        }
      })
      .finally(() => {
        if (mounted) setLoadingSeason(false);
      });
    return () => {
      mounted = false;
    };
  }, [item.id, selectedSeason, apiKey, anilistSeasons]);

  // Fetch AniList metadata + auto-set anime source. The match is picked by
  // TMDB's first-air date, so it waits for the details (the route's item can
  // lack a date, and AniList's first hit is often a side series: Frieren's
  // is a 6-episode ONA).
  const detailsSettled = !!details || detailsError;
  // Which lookup has finished: { id, anime }. A "play this" waits for it
  // (anilistReady), or it would start on TMDB's episodes and be stopped when
  // AniList's seasons arrive and the season reloads. (anilistLoading turns
  // on a render too late for that: the details and isAnime land first.)
  const [anilistFor, setAnilistFor] = useState(null);
  const anilistReady =
    anilistFor?.id === item.id && anilistFor.anime === isAnime;
  useEffect(() => {
    let mounted = true;
    setAnilistData(null);
    setAnilistSeasons(null);
    const done = () =>
      mounted && setAnilistFor({ id: item.id, anime: isAnime });
    if (isAnime) {
      setAnilistLoading(true);
      if (detailsSettled)
        fetchAnilistData(animeTitle(item, details), "ANIME", item.id, {
          date: animeDate(item, details),
          kind: "tv",
        })
          .then((data) => {
            if (!mounted) return;
            if (data) {
              setAnilistData(data);
              const seasons = buildAnilistSeasons(data);
              if (seasons?.length) setAnilistSeasons(seasons);
            }
            if (mounted) setAnilistLoading(false);
            done();
          })
          .catch(() => {
            if (mounted) setAnilistLoading(false);
            done();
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
      setAnilistLoading(false);
      done();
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

  // Movie-only sources (e.g. KinoHub) can't play series -> fall back to the
  // default source for this page (the saved choice is kept for the movie page)
  useEffect(() => {
    if (sourceIsMovieOnly(playerSource)) {
      setPlayerSource(NON_ANIME_DEFAULT_SOURCE);
    }
  }, [playerSource]);

  const d = details || item;
  const title = d.name || d.title;
  const year = (d.first_air_date || "").slice(0, 4);
  const status = d.status;

  // ── Season list: prefer episode-group > AniList > TMDB ──────────────────
  // tmdbSeasons excludes specials (season 0) (only for AniList)
  const tmdbSeasons = useMemo(
    () => realSeasons({ seasons: d.seasons }),
    [d.seasons],
  );
  // tmdbSeasonsWithSpecials includes season 0 for display purposes.
  // Excluded for anime: HiAnime
  const tmdbSeasonsWithSpecials = useMemo(() => {
    if (isAnime) return tmdbSeasons;
    if (failedSeasons.has(0)) return tmdbSeasons;
    const specials = (d.seasons || []).filter((s) => s.season_number === 0);
    return [...tmdbSeasons, ...specials];
  }, [d.seasons, tmdbSeasons, isAnime, failedSeasons]);
  const useAnilistSeasons = useMemo(
    () => usesAnilistSeasons({ isAnime, anilistSeasons, tmdbSeasons }),
    [isAnime, anilistSeasons, tmdbSeasons],
  );

  // Episode-group virtual seasons (highest priority, e.g. Netflix order)
  const episodeGroupSeasons = useMemo(
    () => groupSeasons(episodeGroupData),
    [episodeGroupData],
  );

  const seasons = useMemo(() => {
    if (episodeGroupSeasons) return episodeGroupSeasons;
    if (useAnilistSeasons)
      return anilistSeasons.map((s) => ({
        season_number: s.seasonNum,
        name: s.title || `Season ${s.seasonNum}`,
        episode_count: s.episodes || 0,
      }));
    return tmdbSeasonsWithSpecials;
  }, [
    episodeGroupSeasons,
    useAnilistSeasons,
    anilistSeasons,
    tmdbSeasonsWithSpecials,
  ]);

  // LB / RB (and Ctrl+Tab) step through the seasons (§17.3).
  useTabStep((dir) => {
    const i = seasons.findIndex((x) => x.season_number === selectedSeason);
    const next = seasons[(i + dir + seasons.length) % seasons.length];
    if (next) setSelectedSeason(next.season_number);
  }, seasons.length > 1);

  // Episodes for the currently selected season from episode group
  const episodeGroupCurrentEpisodes = useMemo(
    () => groupEpisodes(episodeGroupData, selectedSeason),
    [episodeGroupData, selectedSeason],
  );

  // ── Episode slice (AniList virtual seasons only) ───────────────────────────
  const getSeasonEpisodes = useCallback(
    (rawEpisodes) =>
      sliceAnilistEpisodes(rawEpisodes, {
        useAnilist: useAnilistSeasons,
        tmdbSeasonCount: tmdbSeasons.length,
        anilistSeasons,
        season: selectedSeason,
      }),
    [useAnilistSeasons, tmdbSeasons.length, anilistSeasons, selectedSeason],
  );

  // ── Player episode mapping
  // (utils/episodeTargets.js) The episode group's / TMDB's numbers, and the
  // TMDB season / episode ids when it plays under its own TMDB numbers
  // (Aether and other P-Stream sites route by these).
  const selectedSrc = useMemo(
    () =>
      sourceEpisode({
        tmdbId: item.id,
        ep: selectedEp,
        season: selectedSeason,
        groupMap: episodeGroupMap,
        seasonData,
      }),
    [selectedEp, selectedSeason, item.id, episodeGroupMap, seasonData],
  );
  const playerEp = useMemo(
    () => ({ season: selectedSrc.season, episode: selectedSrc.episode }),
    [selectedSrc.season, selectedSrc.episode],
  );
  const tmdbEpisodeIds = selectedSrc.tvIds;

  // ── Direct (non-async) player URL ─────────────────────────────────────────
  // Anime-capable sources (Vidnest) use their anime route: AniList id of the
  // selected season + episode number inside that entry + sub/dub.
  // Falls back to the regular TMDB route if no AniList data is available.
  const playerDirectUrl = useMemo(() => {
    if (isAnime && sourceSupportsAnime(playerSource)) {
      // Wait for AniList data instead of loading the wrong (TMDB) route first
      if (anilistLoading) return null;
      const seasonEntry = anilistSeasons?.find(
        (s) => s.seasonNum === selectedSeason,
      );
      const anilistId = seasonEntry?.id ?? (anilistData?.id || null);
      const animeUrl = getAnimeSourceUrl(
        playerSource,
        anilistId,
        selectedEp?.episode_number,
        dubMode,
      );
      if (animeUrl) return animeUrl;
    }
    return getSourceUrl(
      playerSource,
      "tv",
      srcId.id,
      playerEp.season,
      playerEp.episode,
      {},
      playerAccentColor,
      playerSubLang,
      tmdbEpisodeIds,
    );
  }, [
    tmdbEpisodeIds,
    isAnime,
    playerSource,
    anilistLoading,
    anilistSeasons,
    anilistData,
    selectedSeason,
    selectedEp,
    dubMode,
    srcId.id,
    playerEp,
    playerAccentColor,
    playerSubLang,
  ]);

  // ── Memoized current season episodes ──────────────────────────────────────
  // While episode group or AniList data is still loading, return [] to prevent
  // a flash of wrong TMDB episodes before the correct data arrives.
  const episodeGroupPending = useMemo(
    () => !!EPISODE_GROUP_IDS[Number(item.id)] && !episodeGroupData,
    [item.id, episodeGroupData],
  );
  const currentSeasonEpisodes = useMemo(() => {
    if (episodeGroupPending) return [];
    if (anilistLoading) return [];
    return (
      episodeGroupCurrentEpisodes ||
      getSeasonEpisodes(seasonData?.episodes) ||
      []
    );
  }, [
    episodeGroupPending,
    anilistLoading,
    episodeGroupCurrentEpisodes,
    getSeasonEpisodes,
    seasonData,
  ]);

  // Auto-select specific episode when navigating from "Continue Watching" / history.
  // Key includes item.id + item.episode so the ref resets whenever the target changes.
  const autoSelectKeyRef = useRef(null);
  useEffect(() => {
    if (!item.episode || currentSeasonEpisodes.length === 0) return;
    const key = `${item.id}_e${item.episode}`;
    if (autoSelectKeyRef.current === key) return; // already handled this target
    const target = Number(item.episode);
    const ep = currentSeasonEpisodes.find((e) => e.episode_number === target);
    if (ep) {
      autoSelectKeyRef.current = key;
      setSelectedEp(ep);
    }
  }, [item.id, item.episode, currentSeasonEpisodes]);

  // ── Downloads lookup map: O(1) per episode instead of O(n) ───────────────
  const downloadsByEpisodeKey = useMemo(() => {
    const map = new Map();
    for (const dl of downloads || []) {
      if (
        dl.mediaType === "tv" &&
        (dl.tmdbId === item.id || dl.mediaId === item.id) &&
        (dl.status === "completed" ||
          dl.status === "local" ||
          dl.status === "downloading")
      ) {
        map.set(`s${dl.season}e${dl.episode}`, dl);
      }
    }
    return map;
  }, [downloads, item.id]);

  // Prefer AniList metadata for anime when available
  const displaySeasonCount = useMemo(
    () => (anilistLoading ? null : seasons.length || d.number_of_seasons || 0),
    [anilistLoading, seasons, d.number_of_seasons],
  );
  const displayEpisodeCount = useMemo(
    () =>
      anilistLoading
        ? null
        : useAnilistSeasons
          ? anilistSeasons.reduce((sum, s) => sum + (s.episodes || 0), 0)
          : d.number_of_episodes || 0,
    [anilistLoading, useAnilistSeasons, anilistSeasons, d.number_of_episodes],
  );

  const displayOverview = useMemo(
    () =>
      anilistLoading
        ? null
        : isAnime && anilistData?.description
          ? cleanAnilistDescription(anilistData.description)
          : d.overview,
    [anilistLoading, isAnime, anilistData?.description, d.overview],
  );
  const displayScore = useMemo(
    () =>
      anilistLoading
        ? null
        : isAnime && anilistData?.averageScore
          ? (anilistData.averageScore / 10).toFixed(1)
          : d.vote_average > 0
            ? d.vote_average.toFixed(1)
            : null,
    [anilistLoading, isAnime, anilistData?.averageScore, d.vote_average],
  );
  const displayGenres = useMemo(
    () =>
      anilistLoading
        ? []
        : isAnime && anilistData?.genres?.length
          ? anilistData.genres.map((g, i) => ({ id: i, name: g }))
          : d.genres || [],
    [anilistLoading, isAnime, anilistData?.genres, d.genres],
  );

  // ── Season watched helpers ─────────────────────────────────────────────────
  // Memoized map: seasonNum → "all" | "some" | "none"
  // Recomputed only when watched/seasons change, not on every render.
  const seasonWatchedMap = useMemo(() => {
    const map = {};
    for (const s of seasons) {
      const num = s.season_number;
      const count =
        num === selectedSeason
          ? currentSeasonEpisodes.length || s.episode_count || 0
          : s.episode_count || 0;
      if (!count) {
        map[num] = "none";
        continue;
      }
      let watchedCount = 0;
      for (let i = 1; i <= count; i++) {
        if (watched?.[`tv_${item.id}_s${num}e${i}`]) watchedCount++;
      }
      if (watchedCount === 0) {
        map[num] = "none";
      } else if (watchedCount === count) {
        map[num] = "all";
      } else {
        const pct = watchedCount / count;
        map[num] = pct < 0.375 ? "some25" : pct < 0.625 ? "some50" : "some75";
      }
    }
    return map;
  }, [seasons, selectedSeason, currentSeasonEpisodes, watched, item.id]);

  const isSeasonWatched = useCallback(
    (seasonNum) => seasonWatchedMap[seasonNum] === "all",
    [seasonWatchedMap],
  );

  // Episode keys of a season that have aired (when known).
  const airedKeysOfSeason = useCallback(
    (seasonNum) => {
      const seasonInfo = seasons.find((s) => s.season_number === seasonNum);
      const episodes =
        seasonNum === selectedSeason ? currentSeasonEpisodes : null;
      const count = episodes?.length || seasonInfo?.episode_count || 0;
      // Without this season's episode list, the show's latest aired episode
      // bounds it.
      const last = d.last_episode_to_air;
      const keys = [];
      for (let i = 1; i <= count; i++) {
        if (episodes) {
          const ep = episodes.find((e) => e.episode_number === i);
          if (ep && isUnreleased(ep.air_date)) continue;
        } else if (last) {
          if (seasonNum > last.season_number) break;
          if (seasonNum === last.season_number && i > last.episode_number)
            break;
        }
        keys.push(`tv_${item.id}_s${seasonNum}e${i}`);
      }
      return keys;
    },
    [seasons, selectedSeason, currentSeasonEpisodes, item.id, d],
  );

  const markSeasonWatched = useCallback(
    (seasonNum) =>
      libraryStore
        .getState()
        .markManyWatched(airedKeysOfSeason(seasonNum), item),
    [airedKeysOfSeason, item],
  );

  const markSeasonUnwatched = useCallback(
    (seasonNum) => {
      const seasonInfo = seasons.find((s) => s.season_number === seasonNum);
      const count =
        (seasonNum === selectedSeason && currentSeasonEpisodes.length) ||
        seasonInfo?.episode_count ||
        0;
      const keys = [];
      for (let i = 1; i <= count; i++)
        keys.push(`tv_${item.id}_s${seasonNum}e${i}`);
      return libraryStore.getState().markManyUnwatched(keys);
    },
    [seasons, selectedSeason, currentSeasonEpisodes, item.id],
  );

  // ── Whole show ─────────────────────────────────────────────────────────
  // Regular seasons only (specials are season 0). "Watched" = every aired
  // episode watched — e.g. marked here after watching it somewhere else.
  const showAiredKeys = useMemo(
    () =>
      seasons
        .filter((s) => s.season_number > 0)
        .flatMap((s) => airedKeysOfSeason(s.season_number)),
    [seasons, airedKeysOfSeason],
  );
  const isShowWatched =
    showAiredKeys.length > 0 && showAiredKeys.every((k) => watched?.[k]);
  const markShowWatched = useCallback(
    () => libraryStore.getState().markManyWatched(showAiredKeys, item),
    [showAiredKeys, item],
  );
  const markShowUnwatched = useCallback(
    () =>
      libraryStore
        .getState()
        .markManyUnwatched(showAiredKeys.filter((k) => watched?.[k])),
    [showAiredKeys, watched],
  );

  const currentProgressKey = selectedEp
    ? `tv_${item.id}_s${selectedSeason}e${selectedEp.episode_number}`
    : null;

  // Check if currently-playing episode is already downloaded or downloading
  const currentEpDownload = selectedEp
    ? (downloadsByEpisodeKey.get(
        `s${selectedSeason}e${selectedEp.episode_number}`,
      ) ?? null)
    : null;

  // Reset auto-mark guard and autoplay when episode changes
  useEffect(() => {
    autoMarkedRef.current = false;
    lastKnownTimeRef.current = 0;
    seekBackCooldownRef.current = 0;
    durationRef.current = 0;
    localCountdownStartedRef.current = false;
    resetAutoplayRef.current?.();
  }, [currentProgressKey]);

  // Poll for video duration so AniSkip markers appear without waiting for the
  // 5s progress tick. (Load events / loading overlay live in <Player>.)
  useEffect(() => {
    if (!playing) return;
    const wv = webviewRef.current;
    if (!wv) return;

    // Poll up to 30s for video duration (metadata may load after buffering starts).
    // Only needed for AniSkip markers on async (anime) sources.
    let attempts = 0;
    const pollDuration = !isAsync
      ? null
      : setInterval(async () => {
          if (durationRef.current > 0 || attempts++ > 30) {
            clearInterval(pollDuration);
            return;
          }
          try {
            const dur = await wv.executeJavaScript(
              `(() => { const v = document.querySelector('video'); return (v && v.duration > 0 && isFinite(v.duration)) ? v.duration : null; })()`,
            );
            if (dur) {
              durationRef.current = dur;
              // let markers re-render
              setSkipTimings((t) => (t ? { ...t } : t));
              clearInterval(pollDuration);
            }
          } catch {}
        }, 1000);

    return () => clearInterval(pollDuration);
  }, [playing, playerSource, isAsync, item.id, selectedEp?.episode_number]);

  // ── AniSkip: fetch timings when episode changes ───────────────────────────
  useEffect(() => {
    setSkipTimings(null);
    setSkipPrompt(null);
    // Our player skips on any source; the web player only on HiAnime's.
    const ourPlayer = storage.get(STORAGE_KEYS.PLAYER_BACKEND) !== "web";
    if (introSkipMode === "off" || !isAnime || (!isAsync && !ourPlayer)) return;
    // The playing season's own MAL id (each AniList season is its own entry).
    const anilistId =
      anilistSeasons?.find((x) => x.seasonNum === selectedSeason)?.idMal ??
      (selectedSeason === 1 || !anilistSeasons ? anilistData?.idMal : null);
    const epNum = selectedEp?.episode_number;
    if (!anilistId || !epNum) return;

    let cancelled = false;
    fetchAniSkipTimings(anilistId, epNum).then((timings) => {
      if (!cancelled) setSkipTimings(timings);
    });
    return () => {
      cancelled = true;
    };
  }, [
    anilistData?.idMal,
    anilistSeasons,
    selectedSeason,
    selectedEp?.episode_number,
    playerSource,
    isAnime,
    introSkipMode,
  ]);

  // ── AniSkip: auto-skip or show manual prompt ─────────────────
  // ── AniSkip: manual skip handler ─────────────────────────────────────────
  const handleManualSkip = useCallback(async () => {
    if (!skipPrompt || !skipTimings?.[skipPrompt]) return;
    const rawEnd = skipTimings[skipPrompt].endTime;
    const endTime = Number(rawEnd);
    if (!Number.isFinite(endTime)) return;
    const wv = webviewRef.current;
    if (!wv) return;
    try {
      await wv.executeJavaScript(
        `(() => { const v = document.querySelector('video'); if (v) v.currentTime = ${endTime}; })()`,
      );
    } catch {}
    setSkipPrompt(null);
  }, [skipPrompt, skipTimings]);

  // Use webview before-input-event so Enter reaches main-ui before the webview
  // handles it (avoids the webview's Space/Enter play-pause intercepting it).
  useEffect(() => {
    if (!skipPrompt) return;
    const wv = webviewRef.current;
    if (!wv) return;
    const handler = (e) => {
      if (e.key === "Return" && e.type === "keyDown") {
        handleManualSkip();
      }
    };
    wv.addEventListener("before-input-event", handler);
    return () => wv.removeEventListener("before-input-event", handler);
  }, [skipPrompt, handleManualSkip]);

  // ── AniSkip + autoplay hooks into <Player>'s progress loop ───────────────
  // AniSkip samples every second while active; progress is still saved
  // every 5s by the player.
  const aniSkipActive =
    introSkipMode !== "off" && playing && !!skipTimings && isAsync;
  useEffect(() => {
    if (!aniSkipActive) setSkipPrompt(null);
    return () => setSkipPrompt(null);
  }, [aniSkipActive, currentProgressKey]);

  const handleSample = useCallback(
    async (result) => {
      if (!aniSkipActive || result?.currentTime == null) return;
      const ct = result.currentTime;
      const { intro, outro } = skipTimings;
      const inIntro = intro && ct >= intro.startTime && ct < intro.endTime - 1;
      const inOutro = outro && ct >= outro.startTime && ct < outro.endTime - 1;
      const activeSegment = inIntro ? "intro" : inOutro ? "outro" : null;
      if (!activeSegment) {
        setSkipPrompt(null);
      } else if (introSkipMode === "auto") {
        setSkipPrompt(null);
        const endTime = Number(skipTimings[activeSegment].endTime);
        if (Number.isFinite(endTime)) {
          try {
            await webviewRef.current?.executeJavaScript(seekToJs(endTime));
          } catch {}
        }
      } else {
        setSkipPrompt(activeSegment);
      }
    },
    [aniSkipActive, skipTimings, introSkipMode],
  );

  const handleProgressSaved = useCallback(
    ({ remaining, duration }) => {
      durationRef.current = duration;
      // Autoplay-next countdown
      if (remaining <= watchedThreshold && !localCountdownStartedRef.current) {
        localCountdownStartedRef.current = true;
        setCountdownStartedRef.current?.(true);
        triggerAutoplayRef.current?.();
      }
    },
    [watchedThreshold],
  );

  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv || !playing || !isAsync) return;

    const inject = () => {
      wv.executeJavaScript(INJECT_SKIP_CONTROLS).catch(() => {});
    };

    wv.addEventListener("dom-ready", inject);

    try {
      inject();
    } catch {}

    return () => {
      wv.removeEventListener("dom-ready", inject);
      try {
        wv.executeJavaScript(`
          (() => {
            const el = document.getElementById('__skip-ui');
            if (el) el.remove();
            window.__skipControlsInjected = false;
          })()
        `);
      } catch {}
    };
  }, [playing, playerSource]);

  const playEpisode = useCallback(
    (ep) => {
      resetStream();
      setSelectedEp(ep);
      setPlaying(true);
      onHistory({
        ...d,
        media_type: "tv",
        season: selectedSeason,
        episode: ep.episode_number,
        episodeName: ep.name,
      });
      // d and selectedSeason are stable within a season view; onHistory is useCallback in App
    },
    [d, selectedSeason, onHistory, resetStream],
  );

  // ── Smart primary action (§17.5 WP2) ─────────────────────────────────
  const watchRows = useLibrary((st) => st.watch);
  const primary = useMemo(
    () => seriesAction(watchRows, item.id, details?.seasons ? details : null),
    [watchRows, item.id, details],
  );
  const showUnreleased = isUnreleased(d.first_air_date);

  // Intents: Play / Resume / Download from quick actions, Continue
  // Watching or the hero. Taken once per navigation.
  useEffect(() => {
    const intent = takeIntent(item);
    if (intent?.action === "play" || intent?.action === "download") {
      setPendingPlay({
        season: intent.season ?? null,
        episode: intent.episode ?? null,
        download: intent.action === "download",
      });
    }
  }, [item]);

  useEffect(() => {
    if (!pendingPlay || loading || !anilistReady) return;
    let { season, episode } = pendingPlay;
    if (season == null || episode == null) {
      const a = seriesAction(
        libraryStore.getState().watch,
        item.id,
        details?.seasons ? details : null,
      );
      season = a.season;
      episode = a.episode;
      if (season == null) {
        // No details to go on: the first episode of the season shown.
        season = selectedSeason;
        episode = currentSeasonEpisodes[0]?.episode_number ?? null;
        if (episode == null) return; // wait for the season to load
      }
      setPendingPlay({ ...pendingPlay, season, episode });
      return;
    }
    if (selectedSeason !== season) {
      setSelectedSeason(season);
      return;
    }
    if (!currentSeasonEpisodes.length) return; // season still loading
    const ep = currentSeasonEpisodes.find((e) => e.episode_number === episode);
    setPendingPlay(null);
    if (!ep || restricted || isUnreleased(ep.air_date)) return;
    playEpisode(ep);
    if (pendingPlay.download) setPendingDownload(true);
  }, [
    pendingPlay,
    loading,
    anilistReady,
    details,
    item.id,
    selectedSeason,
    currentSeasonEpisodes,
    playEpisode,
    restricted,
  ]);

  // Download asked for before the stream was captured.
  useEffect(() => {
    if (pendingDownload && m3u8Url) {
      setPendingDownload(false);
      setShowDownload(true);
    }
  }, [pendingDownload, m3u8Url]);

  const startPrimary = (extra = {}) =>
    setPendingPlay({
      season: primary.season,
      episode: primary.episode,
      ...extra,
    });

  const startDownload = () => {
    if (playing && m3u8Url) setShowDownload(true);
    else if (playing) setPendingDownload(true);
    else startPrimary({ download: true });
  };

  // ── Our player's source pages for one episode of the loaded season (or a
  // later season's first episode, plain seasons only): the player, and the
  // searches that start before Play (details page, next episode).
  const harvestTargetsFor = (ep, season = selectedSeason) => {
    const src = sourceEpisode({
      tmdbId: item.id,
      ep,
      season,
      groupMap: episodeGroupMap,
      seasonData,
    });
    return buildHarvestTargets({
      sources: TV_SOURCES,
      type: "tv",
      tmdbId: item.id,
      season: src.season,
      episode: src.episode,
      tvIds: src.tvIds,
      isAnime,
      anilistId: anilistIdFor({ anilistSeasons, anilistData, season }),
      animeEpisode: ep?.episode_number,
      dubMode,
      apiKey,
      titleKey: `tv:${item.id}`,
      accentColor: playerAccentColor,
      subLang: playerSubLang,
    });
  };
  // The recipe sites' pages for one episode (F3; TMDB numbering).
  const recipeTargetsFor = (ep, season = selectedSeason) => {
    const src = sourceEpisode({
      tmdbId: item.id,
      ep,
      season,
      groupMap: episodeGroupMap,
      seasonData,
    });
    return buildRecipeTargets({
      type: "tv",
      tmdbId: item.id,
      season: src.season,
      episode: src.episode,
    });
  };
  const epRuntimeS = (ep) =>
    (ep?.runtime || details?.episode_run_time?.[0] || 0) * 60 || null;
  const preRunKey = (season, episode) =>
    `tv:${item.id}:s${season}e${episode}|${dubMode || ""}`;
  // HiAnime's resolver for an anime episode (as the player's animeResolve).
  const preAnime = (season, episode) =>
    isAnime
      ? {
          title: (details || item).name || (details || item).title,
          seasonNumber: season,
          episodeNumber: episode,
          translationType: dubMode,
        }
      : null;

  // A second on this page: start finding the stream Play would play (when
  // that episode is in the season on show).
  const primaryEp =
    primary?.season === selectedSeason
      ? currentSeasonEpisodes.find((e) => e.episode_number === primary.episode)
      : null;
  useDetailsPreSearch({
    runKey: primaryEp
      ? preRunKey(selectedSeason, primaryEp.episode_number)
      : null,
    ready: !!primaryEp && !restricted && !showUnreleased && !anilistLoading,
    playing,
    getTargets: () => harvestTargetsFor(primaryEp),
    runtimeS: epRuntimeS(primaryEp),
    titleKey: `tv:${item.id}`,
    anime: primaryEp
      ? preAnime(selectedSeason, primaryEp.episode_number)
      : null,
  });

  const nextEp = useMemo(() => {
    if (!selectedEp || !currentSeasonEpisodes) return null;
    const idx = currentSeasonEpisodes.findIndex(
      (e) => e.episode_number === selectedEp.episode_number,
    );
    if (idx >= 0 && idx < currentSeasonEpisodes.length - 1) {
      const candidate = currentSeasonEpisodes[idx + 1];
      // Never autoplay an episode that has not aired yet
      return isUnreleased(candidate.air_date) ? null : candidate;
    }
    // The season's last episode: the next season's first (Phase 4 WP4),
    // played through pendingPlay (it loads that season first).
    if (idx === currentSeasonEpisodes.length - 1 && selectedSeason > 0) {
      const next = seasons.find((s) => s.season_number > selectedSeason);
      if (!next || !(next.episode_count > 0)) return null;
      if (next.air_date && isUnreleased(next.air_date)) return null;
      return {
        crossSeason: true,
        season_number: next.season_number,
        episode_number: 1,
        // Only the season is known here (its name is "Season N", which the
        // label already says); the episode's own name isn't fetched.
        name: null,
        air_date: next.air_date || null,
        still_path: null,
      };
    }
    return null;
  }, [selectedEp, currentSeasonEpisodes, seasons, selectedSeason]);
  const playNextEp = useCallback(
    (ep) => {
      if (ep?.crossSeason)
        setPendingPlay({ season: ep.season_number, episode: 1 });
      else playEpisode(ep);
    },
    [playEpisode],
  );

  const {
    autoplayCountdown,
    countdownStarted,
    setCountdownStarted,
    triggerAutoplay,
    cancelAutoplay,
    playNow,
    resetAutoplay,
  } = useAutoplay({ nextEp, playEpisode: playNextEp, restricted });

  // ── Our player's Episodes menu: browse any season without touching the
  // page's (that would restart the search for the playing episode).
  const [menuSeason, setMenuSeason] = useState(null);
  const [menuSeasonEps, setMenuSeasonEps] = useState(null);
  const plainSeasons = !episodeGroupSeasons && !useAnilistSeasons;

  // The next episode's search starts once most of this one has played. The
  // next season's first episode isn't loaded: episodeTargets fetches it the
  // way this page would (episode groups and AniList seasons included).
  const nextPreSearch =
    !nextEp || restricted
      ? null
      : !nextEp.crossSeason
        ? {
            runKey: preRunKey(selectedSeason, nextEp.episode_number),
            getTargets: () => harvestTargetsFor(nextEp),
            runtimeS: epRuntimeS(nextEp),
            titleKey: `tv:${item.id}`,
            anime: preAnime(selectedSeason, nextEp.episode_number),
          }
        : {
            runKey: preRunKey(nextEp.season_number, 1),
            getTargets: async () => {
              const show = await loadShow(item, apiKey);
              const r = await resolveEpisode(
                show,
                nextEp.season_number,
                1,
                apiKey,
              );
              if (!r) return [];
              return buildHarvestTargets({
                sources: TV_SOURCES,
                type: "tv",
                tmdbId: item.id,
                season: r.season,
                episode: r.episode,
                tvIds: r.tvIds,
                isAnime,
                anilistId: r.anilistId,
                animeEpisode: r.animeEpisode,
                dubMode,
                apiKey,
                titleKey: `tv:${item.id}`,
                accentColor: playerAccentColor,
                subLang: playerSubLang,
              });
            },
            runtimeS: epRuntimeS(null),
            titleKey: `tv:${item.id}`,
            anime: preAnime(nextEp.season_number, 1),
          };
  useEffect(() => {
    setMenuSeason(null);
    setMenuSeasonEps(null);
  }, [selectedSeason, selectedEp?.episode_number]);
  useEffect(() => {
    if (menuSeason == null || menuSeason === selectedSeason || !apiKey) return;
    let alive = true;
    setMenuSeasonEps(null);
    tmdbFetch(`/tv/${item.id}/season/${menuSeason}`, apiKey)
      .then((s) => alive && setMenuSeasonEps(s?.episodes || []))
      .catch(() => alive && setMenuSeasonEps([]));
    return () => {
      alive = false;
    };
  }, [menuSeason, selectedSeason, item.id, apiKey]);
  const shownSeason = menuSeason ?? selectedSeason;
  const shownEps =
    shownSeason === selectedSeason
      ? currentSeasonEpisodes
      : menuSeasonEps || [];
  const playerEpisodes = selectedEp
    ? {
        seasons: plainSeasons
          ? seasons
              .filter((s) => s.season_number > 0)
              .map((s) => ({
                number: s.season_number,
                title:
                  s.name || t("tv.seasonLabel", { number: s.season_number }),
              }))
          : [
              {
                number: selectedSeason,
                title: t("tv.seasonLabel", { number: selectedSeason }),
              },
            ],
        season: shownSeason,
        list: (shownEps || []).map((e) => ({
          number: e.episode_number,
          title: e.name,
          still: e.still_path ? imgUrl(e.still_path, "w300") : null,
          progress:
            progress?.[`tv_${item.id}_s${shownSeason}e${e.episode_number}`] ||
            0,
          current:
            shownSeason === selectedSeason &&
            e.episode_number === selectedEp.episode_number,
          disabled: restricted || isUnreleased(e.air_date),
        })),
        onSeason: (n) => setMenuSeason(n),
        onPick: (number) => {
          if (shownSeason === selectedSeason) {
            const ep = currentSeasonEpisodes.find(
              (e) => e.episode_number === number,
            );
            if (ep && !restricted && !isUnreleased(ep.air_date))
              playEpisode(ep);
          } else setPendingPlay({ season: shownSeason, episode: number });
        },
      }
    : null;

  useEffect(() => {
    resetAutoplayRef.current = resetAutoplay;
    triggerAutoplayRef.current = triggerAutoplay;
    setCountdownStartedRef.current = setCountdownStarted;
  }, [resetAutoplay, triggerAutoplay, setCountdownStarted]);

  useEffect(() => {
    localCountdownStartedRef.current = countdownStarted;
  }, [countdownStarted]);

  const autoplayNextLayout =
    storage.get(STORAGE_KEYS.AUTOPLAY_NEXT_LAYOUT) || "right";

  const handleSetDownloaderFolder = useCallback((folder) => {
    setDownloaderFolder(folder);
    storage.set("downloaderFolder", folder);
  }, []);

  const effectiveYear =
    year ||
    (isAnime && anilistData?.startDate?.year
      ? String(anilistData.startDate.year)
      : "");
  const mediaName = selectedEp
    ? `${title}${effectiveYear ? ` (${effectiveYear})` : ""} S${String(selectedSeason).padStart(2, "0")} E${String(selectedEp.episode_number).padStart(2, "0")}`
    : title;

  const currentEpWatched = currentProgressKey
    ? !!watched?.[currentProgressKey]
    : false;

  return (
    <div className="fade-in">
      {detailsError && !loading && (
        <DetailsError onRetry={() => setDetailsAttempt((n) => n + 1)} />
      )}
      {loading && (
        <div className="loader">
          <div className="spinner" />
        </div>
      )}
      {!loading && (
        <>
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
              <div className="detail-poster">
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
                    <TVIcon />
                  </div>
                )}
              </div>
              <div className="detail-info">
                <div className="detail-type">{t("common.series")}</div>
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
                  {displaySeasonCount > 0 && (
                    <span>
                      {t("tv.seasonCount", { count: displaySeasonCount })}
                    </span>
                  )}
                  {displayEpisodeCount > 0 && (
                    <span>
                      {t("tv.episodeCount", { count: displayEpisodeCount })}
                    </span>
                  )}
                  <span>{status}</span>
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
                        {t("tv.ageRestrictedSetting")}
                      </span>
                    )}
                  </div>
                )}
                <ExpandableText
                  className="detail-overview"
                  text={displayOverview}
                />
                <div className="detail-actions">
                  {showUnreleased ? (
                    <button className="btn btn-primary btn-restricted" disabled>
                      {t("movie.unreleased")}
                    </button>
                  ) : restricted ? (
                    <button
                      className="btn btn-primary btn-restricted"
                      disabled
                      title={t("tv.ageRestrictedRatingSetting")}
                    >
                      {t("movie.restricted")}
                    </button>
                  ) : (
                    <button
                      className="btn btn-primary"
                      data-primary-action
                      disabled={!!pendingPlay}
                      onClick={() => startPrimary()}
                    >
                      <PlayIcon /> {actionLabel(primary, t)}
                    </button>
                  )}
                  <LibraryButton item={item} mediaType="tv" details={details} />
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
                        title={t("tv.ageRestrictedRatingSetting")}
                      >
                        🔒 {t("tv.trailer")}
                      </button>
                    ) : (
                      <button
                        className="btn btn-secondary"
                        onClick={() => setShowTrailer(true)}
                      >
                        <TrailerIcon /> {t("tv.trailer")}
                      </button>
                    ))}
                  {isElectron &&
                    !restricted &&
                    !showUnreleased &&
                    (currentEpDownload ? (
                      <button
                        className="btn btn-secondary"
                        onClick={() => onGoToDownloads?.(currentEpDownload.id)}
                      >
                        <DownloadIcon /> {t("actions.inDownloads")}
                      </button>
                    ) : (
                      <button
                        className="btn btn-secondary"
                        onClick={startDownload}
                        disabled={pendingDownload || !!pendingPlay}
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
              </div>
            </div>
          </div>

          {playing && selectedEp && !restricted && (
            <div className="section">
              <div
                style={{
                  marginBottom: "0.75rem",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.75rem",
                }}
              >
                <span className="tag tag-red">
                  {t("tv.player.seasonEpisodeShort", {
                    season: selectedSeason,
                    episode: selectedEp.episode_number,
                  })}
                </span>
                <span style={{ fontSize: "0.875rem", fontWeight: 500 }}>
                  {selectedEp.name}
                </span>
                {currentEpWatched ? (
                  <button
                    className="btn btn-ghost watched-btn"
                    style={{ marginLeft: "auto" }}
                    onClick={() => onMarkUnwatched?.(currentProgressKey)}
                  >
                    <WatchedIcon size={14} /> {t("tv.player.watched")}
                  </button>
                ) : (
                  <button
                    className="btn btn-ghost"
                    style={{ marginLeft: "auto" }}
                    onClick={() => onMarkWatched?.(currentProgressKey)}
                  >
                    ✓ {t("tv.player.markWatched")}
                  </button>
                )}
                <button
                  className="btn btn-ghost"
                  onClick={() => setPlaying(false)}
                >
                  ✕ {t("actions.closePlayer")}
                </button>
              </div>
              <Player
                stream={stream}
                directUrl={playerDirectUrl}
                streamKey={`${item.id}|${selectedSeason}|${selectedEp?.episode_number}|${playerSource}|${dubMode}`}
                srcId={srcId}
                title={item.name ?? item.title}
                loaderWhat="episode"
                resolveErrorTitle={t("tv.errors.episodeNotFound")}
                sources={TV_SOURCES}
                chainKey={
                  selectedEp
                    ? `tv:${item.id}:s${selectedSeason}e${selectedEp.episode_number}`
                    : null
                }
                titleKey={`tv:${item.id}`}
                tier5Media={{
                  type: "tv",
                  tmdbId: item.id,
                  ...(tmdbEpisodeIds || {}),
                }}
                isAnime={isAnime}
                showDubToggle={
                  isAsync || (isAnime && sourceSupportsAnime(playerSource))
                }
                blockedCount={blockedSession}
                onShowBlocked={() => setShowBlockedModal(true)}
                download={currentEpDownload}
                onDownload={() => setShowDownload(true)}
                onGoToDownload={onGoToDownloads}
                onExit={() => setPlaying(false)}
                progressKey={currentProgressKey}
                onSaveProgress={saveProgress}
                resumeAt={libraryStore
                  .getState()
                  .resumePositionOf(currentProgressKey)}
                onMarkWatched={onMarkWatched}
                watchedThreshold={watchedThreshold}
                tickMs={aniSkipActive ? 1000 : 5000}
                onSample={handleSample}
                onProgressSaved={handleProgressSaved}
                webviewRef={webviewRef}
                getHarvestTargets={() => harvestTargetsFor(selectedEp)}
                getRecipeTargets={() => recipeTargetsFor(selectedEp)}
                runtimeS={epRuntimeS(selectedEp)}
                preSearchNext={nextPreSearch}
                subtitle={
                  selectedEp
                    ? [
                        t("tv.player.seasonEpisodeShort", {
                          season: selectedSeason,
                          episode: selectedEp.episode_number,
                        }),
                        selectedEp.name,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : ""
                }
                backdrop={
                  selectedEp?.still_path
                    ? imgUrl(selectedEp.still_path, "w1280")
                    : d.backdrop_path
                      ? imgUrl(d.backdrop_path, "w1280")
                      : null
                }
                posterUrl={d.poster_path ? imgUrl(d.poster_path) : null}
                skipSegments={
                  introSkipMode !== "off" && skipTimings
                    ? { ...skipTimings, mode: introSkipMode }
                    : null
                }
                upNext={
                  autoplayCountdown !== null && nextEp
                    ? {
                        label: t("tv.player.seasonEpisodeShort", {
                          season: nextEp.crossSeason
                            ? nextEp.season_number
                            : selectedSeason,
                          episode: nextEp.episode_number,
                        }),
                        title: nextEp.name || "",
                        still: nextEp.still_path
                          ? imgUrl(nextEp.still_path, "w300")
                          : null,
                        seconds: autoplayCountdown,
                        onPlay: playNow,
                        onCancel: cancelAutoplay,
                      }
                    : null
                }
                nextEpisode={
                  nextEp && !restricted
                    ? { onPlay: () => playNextEp(nextEp) }
                    : null
                }
                episodes={playerEpisodes}
                animeResolve={
                  isAnime && selectedEp
                    ? {
                        title:
                          (details || item).name || (details || item).title,
                        seasonNumber: selectedSeason,
                        episodeNumber: playEpNum,
                      }
                    : null
                }
                subtitleQuery={{
                  tmdbId: item.id,
                  mediaType: "tv",
                  season: playerEp.season,
                  episode: playerEp.episode,
                }}
              >
                {autoplayCountdown !== null && (
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      zIndex: 30,
                      display: "flex",
                      justifyContent:
                        autoplayNextLayout === "left"
                          ? "flex-start"
                          : "flex-end",
                      background: "rgba(0,0,0,0.88)",
                      borderRadius: "inherit",
                      backdropFilter: "blur(0.375rem)",
                      animation: "fadeIn 0.4s ease",
                    }}
                  >
                    <div
                      style={{
                        width: "40%",
                        minWidth: "20rem",
                        maxWidth: "30rem",
                        height: "100%",
                        background:
                          autoplayNextLayout === "left"
                            ? "linear-gradient(90deg, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.85) 60%, rgba(0,0,0,0) 100%)"
                            : "linear-gradient(270deg, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.85) 60%, rgba(0,0,0,0) 100%)",
                        display: "flex",
                        flexDirection: "column",
                        justifyContent: "center",
                        padding: "2.5rem",
                        boxSizing: "border-box",
                        textAlign: "left",
                      }}
                    >
                      <div
                        style={{
                          fontSize: "0.6875rem",
                          fontWeight: "700",
                          letterSpacing: "1.5px",
                          textTransform: "uppercase",
                          color: "var(--accent)",
                          marginBottom: "0.5rem",
                        }}
                      >
                        {t("tv.autoplay.upNext")}
                      </div>

                      {/* Cover Still */}
                      <div
                        style={{
                          width: "100%",
                          aspectRatio: "16/9",
                          borderRadius: "0.5rem",
                          overflow: "hidden",
                          border: "1px solid rgba(255,255,255,0.1)",
                          marginBottom: "1.125rem",
                          boxShadow: "0 0.5rem 1.5rem rgba(0,0,0,0.6)",
                          background: "var(--surface3)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        {nextEp?.still_path ? (
                          <img
                            src={imgUrl(nextEp.still_path, "w300")}
                            alt={nextEp?.name}
                            style={{
                              width: "100%",
                              height: "100%",
                              objectFit: "cover",
                            }}
                          />
                        ) : (
                          <span
                            style={{
                              display: "inline-flex",
                              width: "2rem",
                              height: "2rem",
                              color: "var(--text3)",
                            }}
                          >
                            <PlayIcon />
                          </span>
                        )}
                      </div>

                      {/* Episode Meta */}
                      <div
                        style={{
                          fontSize: "0.8125rem",
                          fontWeight: "600",
                          color: "var(--text2)",
                          marginBottom: "0.25rem",
                        }}
                      >
                        {t("tv.autoplay.seasonEpisode", {
                          season: nextEp?.crossSeason
                            ? nextEp.season_number
                            : selectedSeason,
                          episode: nextEp?.episode_number,
                        })}
                      </div>
                      <div
                        style={{
                          fontSize: "1.25rem",
                          fontWeight: "700",
                          color: "white",
                          marginBottom: "0.5rem",
                          lineHeight: "1.3",
                          wordBreak: "break-word",
                        }}
                      >
                        {nextEp?.name}
                      </div>

                      {/* Countdown */}
                      {autoplayCountdown > 0 ? (
                        <div
                          style={{
                            fontSize: "0.875rem",
                            color: "var(--text3)",
                            marginBottom: "1.25rem",
                          }}
                        >
                          <Trans
                            i18nKey="tv.autoplay.startingIn"
                            values={{ seconds: autoplayCountdown }}
                            components={{
                              num: (
                                <span
                                  style={{ color: "white", fontWeight: "600" }}
                                />
                              ),
                            }}
                          />
                        </div>
                      ) : (
                        <div
                          style={{ height: "1.25rem", marginBottom: "1.25rem" }}
                        />
                      )}

                      {/* Buttons */}
                      <div
                        style={{
                          display: "flex",
                          gap: "0.75rem",
                          marginTop: "0.25rem",
                        }}
                      >
                        <button
                          className="btn btn-primary"
                          style={{
                            padding: "0.625rem 1.375rem",
                            fontSize: "0.875rem",
                            fontWeight: "600",
                            background: "var(--accent)",
                            borderColor: "var(--accent)",
                            boxShadow: "var(--accent-glow)",
                          }}
                          onClick={playNow}
                        >
                          {t("tv.autoplay.playNow")}
                        </button>
                        <button
                          className="btn btn-ghost"
                          style={{
                            padding: "0.625rem 1.375rem",
                            fontSize: "0.875rem",
                            fontWeight: "600",
                            background: "rgba(255,255,255,0.05)",
                          }}
                          onClick={cancelAutoplay}
                        >
                          {t("tv.autoplay.cancel")}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                {/* Skip controls are injected directly into the webview DOM*/}

                {/* AniSkip manual prompt, rendered in app UI, outside webview */}
                {skipPrompt && (
                  <button
                    onClick={handleManualSkip}
                    style={{
                      position: "absolute",
                      bottom: "1.5rem",
                      right: "1.5rem",
                      zIndex: 50,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 1,
                      background: "rgba(0,0,0,0.72)",
                      border: "1px solid rgba(255,255,255,0.18)",
                      borderRadius: "0.5rem",
                      color: "white",
                      cursor: "pointer",
                      padding: "0.5625rem 1.125rem",
                      backdropFilter: "blur(0.375rem)",
                      WebkitBackdropFilter: "blur(0.375rem)",
                      transition: "background 0.15s, border-color 0.15s",
                      fontFamily: "var(--font-body)",
                      animation: "slideDown 0.2s ease",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background =
                        "color-mix(in srgb, var(--accent) 85%, transparent)";
                      e.currentTarget.style.borderColor =
                        "color-mix(in srgb, var(--accent) 50%, transparent)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "rgba(0,0,0,0.72)";
                      e.currentTarget.style.borderColor =
                        "rgba(255,255,255,0.18)";
                    }}
                  >
                    <span
                      style={{
                        fontSize: "0.6875rem",
                        fontWeight: 700,
                        letterSpacing: 1,
                      }}
                    >
                      {t("tv.player.skip")}
                    </span>
                    <span
                      style={{
                        fontSize: "0.625rem",
                        color: "rgba(255,255,255,0.7)",
                        letterSpacing: 1,
                      }}
                    >
                      {skipPrompt === "intro"
                        ? t("tv.player.intro")
                        : t("tv.player.outro")}
                    </span>
                  </button>
                )}
              </Player>

              {currentProgressKey &&
                (() => {
                  const epPct = progress[currentProgressKey] || 0;
                  const dur = durationRef.current;
                  const hasMarkers =
                    dur > 0 && (skipTimings?.intro || skipTimings?.outro);
                  return epPct > 0 || hasMarkers ? (
                    <div className="progress-bar-row">
                      <div
                        className="progress-bar-outer"
                        style={{ position: "relative" }}
                      >
                        <div
                          className="progress-bar-fill"
                          style={{ width: `${Math.min(epPct, 100)}%` }}
                        />
                        {/* AniSkip intro/outro markers */}
                        {dur > 0 && skipTimings?.intro && (
                          <div
                            title={t("tv.player.introMarker")}
                            style={{
                              position: "absolute",
                              top: 0,
                              left: `${(skipTimings.intro.startTime / dur) * 100}%`,
                              width: `${((skipTimings.intro.endTime - skipTimings.intro.startTime) / dur) * 100}%`,
                              height: "100%",
                              background: "rgba(251,191,36,0.75)",
                              borderRadius: "0.125rem",
                              pointerEvents: "none",
                            }}
                          />
                        )}
                        {dur > 0 && skipTimings?.outro && (
                          <div
                            title={t("tv.player.outroMarker")}
                            style={{
                              position: "absolute",
                              top: 0,
                              left: `${(skipTimings.outro.startTime / dur) * 100}%`,
                              width: `${((skipTimings.outro.endTime - skipTimings.outro.startTime) / dur) * 100}%`,
                              height: "100%",
                              background: "rgba(251,191,36,0.75)",
                              borderRadius: "0.125rem",
                              pointerEvents: "none",
                            }}
                          />
                        )}
                      </div>
                      <span
                        style={{ fontSize: "0.75rem", color: "var(--text3)" }}
                      >
                        {epPct > 0
                          ? t("tv.player.percentWatched", {
                              percent: epPct.toFixed(0),
                            })
                          : ""}
                      </span>
                    </div>
                  ) : null;
                })()}
            </div>
          )}

          <div className="section">
            <div className="section-title">{t("tv.episodes.title")}</div>
            {seasons.length > 0 && (
              <div className="season-selector" data-tab-bar>
                {seasons.map((s) => {
                  const sw = seasonWatchedMap[s.season_number] ?? "none";
                  return (
                    <button
                      key={s.season_number}
                      className={`season-btn ${selectedSeason === s.season_number ? "active" : ""} ${sw === "all" ? "season-watched" : sw.startsWith("some") ? "season-partial" : ""}`}
                      onClick={() => setSelectedSeason(s.season_number)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSeasonMenu({
                          x: e.clientX,
                          y: e.clientY,
                          seasonNum: s.season_number,
                          el: e.currentTarget,
                        });
                      }}
                      title={t("tv.episodes.seasonRightClick")}
                    >
                      {sw === "all" && (
                        <span className="season-watched-icon">✓</span>
                      )}
                      {sw === "some25" && <PartialCircleIcon pct={25} />}
                      {sw === "some50" && <PartialCircleIcon pct={50} />}
                      {sw === "some75" && <PartialCircleIcon pct={75} />}
                      {s.season_number === 0
                        ? t("tv.episodes.specials")
                        : t("tv.episodes.season", { number: s.season_number })}
                    </button>
                  );
                })}
              </div>
            )}
            {selectedSeason === 0 && !loadingSeason && (
              <div
                style={{
                  margin: "0.5rem 0",
                  padding: "0.5rem 0.75rem",
                  borderRadius: "0.5rem",
                  background: "rgba(255,200,50,0.08)",
                  border: "1px solid rgba(255,200,50,0.2)",
                  fontSize: "0.75rem",
                  color: "var(--text3)",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                }}
              >
                <span>⚠️</span>
                <span>{t("tv.episodes.specialsWarning")}</span>
              </div>
            )}
            {loadingSeason && (
              <div className="loader">
                <div className="spinner" />
              </div>
            )}
            {!loadingSeason &&
              (seasonData?.episodes || episodeGroupCurrentEpisodes?.length) && (
                <div className="episodes-grid">
                  {currentSeasonEpisodes.map((ep) => {
                    const pk = `tv_${item.id}_s${selectedSeason}e${ep.episode_number}`;
                    return (
                      <EpisodeCard
                        key={ep.episode_number}
                        ep={ep}
                        itemId={item.id}
                        selectedSeason={selectedSeason}
                        epPct={progress[pk] || 0}
                        epWatched={!!watched?.[pk]}
                        playing={playing}
                        selectedEpNumber={selectedEp?.episode_number}
                        downloadsByEpisodeKey={downloadsByEpisodeKey}
                        restricted={restricted}
                        onPlay={playEpisode}
                        onContextMenu={setEpMenu}
                        onGoToDownloads={onGoToDownloads}
                      />
                    );
                  })}
                </div>
              )}
          </div>
        </>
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
          creators={details?.created_by || []}
          title={title}
          onClose={() => setShowCast(false)}
          onOpenPerson={onOpenPerson}
        />
      )}

      {epMenu && (
        <QuickActionsMenu
          anchor={epMenu}
          title={t("tv.player.seasonEpisodeShort", {
            season: epMenu.season,
            episode: epMenu.episode,
          })}
          returnFocus={epMenu.el}
          onClose={() => setEpMenu(null)}
          groups={(() => {
            const pk = epMenu.pk;
            const w = !!watched?.[pk];
            const pct = progress?.[pk] ?? 0;
            return [
              [
                w
                  ? {
                      id: "markUnwatched",
                      label: t("tv.contextMenu.markUnwatched"),
                    }
                  : {
                      id: "markWatched",
                      label: t("tv.contextMenu.markWatched"),
                    },
                ...(w && pct > 0 && pct < 100
                  ? [{ id: "startOver", label: t("actions.startOver") }]
                  : []),
                ...(w || pct > 0
                  ? [{ id: "clearProgress", label: t("actions.clearProgress") }]
                  : []),
              ],
            ];
          })()}
          onSelect={(id) => {
            const pk = epMenu.pk;
            setEpMenu(null);
            if (id === "markWatched") onMarkWatched?.(pk);
            else if (id === "markUnwatched") onMarkUnwatched?.(pk);
            else if (id === "startOver") {
              // Watched and being rewatched: back to the top, still watched.
              saveProgress?.(pk, 0, { seconds: 0 });
              storage.set("dlTime_" + pk, null);
            } else if (id === "clearProgress") {
              onMarkUnwatched?.(pk);
              saveProgress?.(pk, 0);
              storage.set("dlTime_" + pk, null);
            }
          }}
        />
      )}

      {seasonMenu && (
        <QuickActionsMenu
          anchor={seasonMenu}
          title={t("tv.seasonLabel", { number: seasonMenu.seasonNum })}
          returnFocus={seasonMenu.el}
          onClose={() => setSeasonMenu(null)}
          groups={[
            [
              isSeasonWatched(seasonMenu.seasonNum)
                ? {
                    id: "unwatched",
                    label: t("tv.contextMenu.markSeasonUnwatched"),
                  }
                : {
                    id: "watched",
                    label: t("tv.contextMenu.markSeasonWatched"),
                  },
            ],
          ]}
          onSelect={(id) => {
            const n = seasonMenu.seasonNum;
            setSeasonMenu(null);
            if (id === "watched") markSeasonWatched(n);
            else markSeasonUnwatched(n);
          }}
        />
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
                  <PlaylistPicker item={{ ...d, media_type: "tv" }} />
                ),
              },
            ],
            [
              ...(showAiredKeys.length
                ? [
                    isShowWatched
                      ? {
                          id: "showUnwatched",
                          label: t("actions.markUnwatched"),
                        }
                      : { id: "showWatched", label: t("actions.markWatched") },
                  ]
                : []),
              ...(primary.kind === "resume" && !restricted
                ? [{ id: "startOver", label: t("actions.startOver") }]
                : []),
            ],
          ].filter((g) => g.length)}
          onSelect={(id) => {
            setMoreMenu(null);
            if (id === "cast") setShowCast(true);
            else if (id === "showWatched") markShowWatched();
            else if (id === "showUnwatched") markShowUnwatched();
            else if (id === "startOver") {
              const pk = `tv_${item.id}_s${primary.season}e${primary.episode}`;
              saveProgress?.(pk, 0, { seconds: 0 });
              storage.set("dlTime_" + pk, null);
              startPrimary();
            }
          }}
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
          mediaType="tv"
          season={selectedSeason}
          episode={selectedEp?.episode_number}
          posterPath={d.poster_path}
          tmdbId={item.id}
        />
      )}
    </div>
  );
}

// ── EpisodeCard ────────────────────────────────────────────────────────────
// Isolated memo'd component so progress-bar updates (every 5s) only re-render
// the one currently-playing card, not all 24+ cards in the grid.

const EpisodeCard = memo(function EpisodeCard({
  ep,
  itemId,
  selectedSeason,
  epPct,
  epWatched,
  playing,
  selectedEpNumber,
  downloadsByEpisodeKey,
  restricted,
  onPlay,
  onContextMenu,
  onGoToDownloads,
}) {
  const { t } = useTranslation();
  const pk = `tv_${itemId}_s${selectedSeason}e${ep.episode_number}`;
  const isPlaying = playing && selectedEpNumber === ep.episode_number;
  const epUnreleased = isUnreleased(ep.air_date);
  const epDownload =
    downloadsByEpisodeKey.get(`s${selectedSeason}e${ep.episode_number}`) ??
    null;

  return (
    <div
      className={`episode-card ${isPlaying ? "playing" : ""} ${epWatched ? "ep-watched" : ""} ${restricted ? "episode-card--restricted" : ""} ${epUnreleased ? "episode-card--unreleased" : ""}`}
      {...pressable(() => (restricted || epUnreleased ? null : onPlay(ep)))}
      data-select-hint={ep.overview ? t("tv.episodes.more") : undefined}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!restricted && !epUnreleased)
          onContextMenu({
            x: e.clientX,
            y: e.clientY,
            pk,
            season: selectedSeason,
            episode: ep.episode_number,
            el: e.currentTarget,
          });
      }}
      style={epUnreleased ? { cursor: "default" } : undefined}
    >
      <div className="episode-thumb">
        {ep.still_path ? (
          <img
            src={imgUrl(ep.still_path, "w300")}
            alt={ep.name}
            loading="lazy"
          />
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
            <PlayIcon />
          </div>
        )}
        {restricted ? (
          <div className="episode-restricted-overlay">
            🔒<span>{t("tv.episodes.inappropriateAge")}</span>
          </div>
        ) : epUnreleased ? (
          <div className="episode-restricted-overlay">
            🔒<span>{t("tv.episodes.unreleased")}</span>
            <span>{getDaysUntilRelease(ep.air_date)}</span>
          </div>
        ) : isPlaying ? (
          <div className="episode-playing-badge">
            <span className="episode-playing-dot" />
            {t("tv.episodes.playing")}
          </div>
        ) : (
          <div className="episode-thumb-play">
            <PlayIcon />
          </div>
        )}
      </div>
      <div className="episode-info">
        <div
          className="episode-num"
          style={{ display: "flex", alignItems: "center", gap: "0.3125rem" }}
        >
          E{ep.episode_number}
          {epWatched && <WatchedIcon size={14} />}
          {epDownload && (
            <span
              className="ep-downloaded-badge"
              title={
                epDownload.status === "downloading"
                  ? t("tv.episodes.downloadingClickView")
                  : t("tv.episodes.downloadedClickView")
              }
              style={{
                borderColor:
                  epDownload.status === "downloading"
                    ? "color-mix(in srgb, var(--accent) 50%, transparent)"
                    : "rgba(72,199,116,0.5)",
                color:
                  epDownload.status === "downloading"
                    ? "var(--accent)"
                    : "#4caf50",
                background:
                  epDownload.status === "downloading"
                    ? "color-mix(in srgb, var(--accent) 12%, transparent)"
                    : "rgba(72,199,116,0.18)",
              }}
              {...pressable((e) => {
                e.stopPropagation();
                onGoToDownloads?.(epDownload.id);
              })}
            >
              ↓
            </span>
          )}
        </div>
        <div className="episode-name">{ep.name}</div>
        <EpisodeDesc overview={ep.overview} episodeName={ep.name} />
        {!epWatched && epPct > 0 && (
          <div className="episode-progress-bar">
            <div
              className="episode-progress-fill"
              style={{ width: `${Math.min(epPct, 100)}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
});
