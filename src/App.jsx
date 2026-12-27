import {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  lazy,
  Suspense,
} from "react";
import { rem } from "./utils/rem";
import { useTranslation } from "react-i18next";
import i18n from "./i18n";
import ErrorBoundary from "./components/ErrorBoundary";
import KeyboardShortcutsModal from "./components/KeyboardShortcutsModal";
import WindowTitlebar from "./components/WindowTitlebar";
import { useWindowFullscreen } from "./utils/windowFullscreen";
import { storage, secureStorage, STORAGE_KEYS } from "./utils/storage";
import { resolveAccent } from "./utils/appearance";
import { collectBackupData } from "./utils/backup";
import { tmdbFetch, setApiErrorHandlers, imgUrl } from "./utils/api";
import { clearAppCaches } from "./utils/storage";
import {
  readDiscordRpcSettings,
  applyDiscordRpcEnabled,
  sendWatchingActivity,
  sendIdleActivity,
  clearActivity as clearDiscordActivity,
} from "./utils/discordPresence";

import Sidebar from "./components/Sidebar";
import PowerMenu from "./components/PowerMenu";
import TopBar from "./components/topbar/TopBar";
import ProfileMenu from "./components/topbar/ProfileMenu";
import SearchModal from "./components/SearchModal";
import { TOAST_EVENT } from "./utils/toast";
import {
  onboardingStep,
  lastOnboardingStep,
  endOnboarding,
} from "./utils/onboarding";
import SetupScreen from "./components/SetupScreen";
import CloseConfirmModal from "./components/CloseConfirmModal";
import UpdateModal from "./components/UpdateModal";
import { useGamepadNav } from "./utils/useGamepadNav";
import { useKeyboardNav } from "./utils/useKeyboardNav";
import HintBar from "./components/HintBar";
import OnScreenKeyboard from "./components/osk/OnScreenKeyboard";
import { libraryStore, useLibrary } from "./store/library";
import { getRouter, useRoute, useCanGoBack } from "./router";
import QuickActionsHost from "./components/quickActions/QuickActionsHost";
import DownloadsSetupScreen from "./components/downloads/DownloadsSetupScreen";
import SubtitlesSetupScreen, {
  subtitlesSetupNeeded,
} from "./components/SubtitlesSetupScreen";
import {
  downloadsReady,
  DOWNLOADS_SETUP_SEEN_KEY,
} from "./components/downloads/DownloadsSetup";
import {
  installQuickActionTriggers,
  openForFocused,
} from "./components/quickActions/triggers";

// Lazy-loaded pages: each chunk is only downloaded when the user first visits
const HomePage = lazy(() => import("./pages/HomePage"));
const MoviePage = lazy(() => import("./pages/MoviePage"));
const TVPage = lazy(() => import("./pages/TVPage"));
const LibraryPage = lazy(() => import("./pages/LibraryPage"));
const PlaylistPage = lazy(() => import("./pages/PlaylistPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const DownloadsPage = lazy(() => import("./pages/DownloadsPage"));
const RowPage = lazy(() => import("./pages/RowPage"));
const SearchPage = lazy(() => import("./pages/SearchPage"));
import {
  checkForUpdatesWithFallback,
  DEFAULT_UPDATE_SOURCE,
} from "./utils/updates";

export default function App() {
  const { t } = useTranslation();
  // apiKey loaded async from secure storage (OS keychain)
  const [apiKey, setApiKey] = useState(null);
  const [apiKeyLoaded, setApiKeyLoaded] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [apiKeyStatus, setApiKeyStatus] = useState("checking"); // 'checking' | 'ok' | 'invalid_token' | 'unreachable'
  // Current route: `page` is the route name, `selected` its params
  // (the TMDB item for movie/tv, `{ section }` for settings).
  const { name: page, params: selected } = useRoute();
  const canGoBack = useCanGoBack();
  const [showSearch, setShowSearch] = useState(false);
  const [dlSearchOpen, setDlSearchOpen] = useState(false);
  const [librarySort, setLibrarySort] = useState(
    () => storage.get(STORAGE_KEYS.LIBRARY_SORT) || "manual",
  );
  const [showShortcuts, setShowShortcuts] = useState(false);
  // Profile menu (§17.5 WP3): { el } — the avatar it opened from.
  const [profileMenu, setProfileMenu] = useState(null);
  // Text typed into the top-bar search launcher, handed to the pop-up.
  const [searchSeed, setSearchSeed] = useState("");
  // First-run downloads step (after the TMDB token). Shown once per device,
  // and not at all where downloads already work.
  const [downloadsGate, setDownloadsGate] = useState(() =>
    !window.electron || storage.get(DOWNLOADS_SETUP_SEEN_KEY)
      ? "done"
      : "checking",
  );
  // First-run subtitle keys step (after downloads), once per device.
  const [subtitlesGate, setSubtitlesGate] = useState("checking");
  useEffect(() => {
    subtitlesSetupNeeded().then((need) =>
      setSubtitlesGate(need ? "show" : "done"),
    );
  }, []);
  useEffect(() => {
    if (downloadsGate !== "checking") return;
    downloadsReady().then((ok) => {
      if (ok) storage.set(DOWNLOADS_SETUP_SEEN_KEY, true);
      setDownloadsGate(ok ? "done" : "show");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [platform, setPlatform] = useState(null);

  // Library state lives in the store (src/store/library.js); App still
  // hands it to pages as props, so pages are unchanged.
  const saved = useLibrary((s) => s.saved);
  const savedOrder = useLibrary((s) => s.savedOrder);
  const progress = useLibrary((s) => s.progress);
  const history = useLibrary((s) => s.history);
  const watched = useLibrary((s) => s.watched);
  const watchedTitles = useLibrary((s) => s.watchedTitles);
  const watchRows = useLibrary((s) => s.watch);
  const [toast, setToast] = useState(null);
  const [updateBanner, setUpdateBanner] = useState(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  // null | "checking" | { entries: object[] } | "none"
  // Last-aired episode per show (EPISODE_RELEASE_CACHE), for New Episodes.
  const [episodeCache, setEpisodeCache] = useState(
    () => storage.get(STORAGE_KEYS.EPISODE_RELEASE_CACHE) || {},
  );

  const [trending, setTrending] = useState([]);
  const [trendingTV, setTrendingTV] = useState([]);
  const [loadingHome, setLoadingHome] = useState(false);
  const [offline, setOffline] = useState(() => !navigator.onLine);

  // ── Player accent + subtitle lang ─────────────────────────────────────────
  // Computed once here and passed as a prop to MoviePage / TVPage so neither
  // page needs to touch storage.  Refreshed via "streambert:player-settings-changed".
  const readPlayerSettings = () => {
    const accentId = storage.get(STORAGE_KEYS.ACCENT_COLOR) || "red";
    const inPlayer = storage.get(STORAGE_KEYS.ACCENT_IN_PLAYER) !== false; // default true
    // The live --accent: a theme file may set its own (WP7).
    const live = getComputedStyle(document.documentElement)
      .getPropertyValue("--accent")
      .trim();
    const accentHex = inPlayer
      ? /^#[0-9a-f]{6}$/i.test(live)
        ? live
        : resolveAccent(accentId).color
      : null;
    const subtitleLang = storage.get(STORAGE_KEYS.SUBTITLE_LANG) || null;
    return { accentColor: accentHex, subtitleLang };
  };
  const [playerSettings, setPlayerSettings] = useState(readPlayerSettings);

  // ── Discord Rich Presence ──────────────────────────────────────────────────
  // Off by default. `watchingEpisode` is filled in by TVPage (season/episode
  // of whatever is currently open) via onEpisodeChange; MoviePage needs no
  // extra data since title/poster already live on `selected`.
  const [discordSettings, setDiscordSettings] = useState(
    readDiscordRpcSettings,
  );
  const [watchingEpisode, setWatchingEpisode] = useState(null);
  const watchStartRef = useRef(null);

  // ── Scheduled backup: run on startup if due ─────────────────────────────────
  useEffect(() => {
    if (!window.electron?.onScheduledBackupRequested) return;
    const handler = window.electron.onScheduledBackupRequested(async () => {
      try {
        const settings = await window.electron.getScheduledBackupSettings();
        if (!settings?.enabled || !settings?.path) return;
        const data = await collectBackupData();
        await window.electron.performScheduledBackup({ data, settings });
      } catch {
        // silently ignore errors on scheduled backup
      }
    });
    return () => window.electron.offScheduledBackupRequested(handler);
  }, []);

  // ── Post-update cache flush ───────────────────────────────────────────────
  // On every start, compare the running version against the last-seen version.
  // If they differ the app was just updated -> clear all caches to prevent problems
  useEffect(() => {
    if (!window.electron?.getAppVersion) return;
    window.electron.getAppVersion().then((version) => {
      const lastVersion = localStorage.getItem("streambert_lastVersion");
      if (lastVersion && lastVersion !== version) {
        clearAppCaches();
      }
      localStorage.setItem("streambert_lastVersion", version);
    });
  }, []);

  // ── Startup update check ─────────────────────────────────────────────────
  useEffect(() => {
    if (!storage.get("autoCheckUpdates")) return;
    const source =
      storage.get(STORAGE_KEYS.UPDATE_SOURCE) || DEFAULT_UPDATE_SOURCE;
    checkForUpdatesWithFallback(source)
      .then((r) => {
        if (r.hasUpdate) setUpdateBanner(r);
      })
      .catch(() => {}); // silently ignore network errors on startup
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Startup: new-episode notification check ──────────────────────────────
  // Only runs once the API key has been loaded from secure storage (i.e. the
  // app is fully started and past the setup screen). Results feed Home's New
  // Episodes row (and an OS notification when enabled).
  useEffect(() => {
    if (!apiKeyLoaded) return;
    // The check always runs (it feeds Home's New Episodes row); the OS
    // notification is what the setting turns off.
    const notifyPref = storage.get(STORAGE_KEYS.NOTIFY_NEW_EPISODE);
    const notify = !(notifyPref === false || notifyPref === 0);

    let cancelled = false;

    async function checkNewEpisodes() {
      // Small grace period so the UI has fully painted before start
      await new Promise((r) => setTimeout(r, 1200));
      if (cancelled) return;

      if (!apiKey || cancelled) return;

      // Shows in Watch Later plus shows this profile has watched.
      const seenIds = new Set();
      const tvSeries = [...Object.values(saved), ...history].filter((item) => {
        if (!item || item.media_type !== "tv" || !item.id) return false;
        if (seenIds.has(item.id)) return false;
        seenIds.add(item.id);
        return true;
      });
      if (!tvSeries.length) return;

      // Only re-check entries older than 12 h
      const cache = storage.get(STORAGE_KEYS.EPISODE_RELEASE_CACHE) || {};
      const now = Date.now();
      const CACHE_TTL = 12 * 60 * 60 * 1000;
      const toCheck = tvSeries.filter(
        (s) =>
          !cache[s.id] ||
          !("lastEp" in cache[s.id]) || // older entries: fetch the episode
          now - (cache[s.id].checkedAt || 0) > CACHE_TTL,
      );

      if (!toCheck.length) {
        return;
      }

      const BATCH = 3;
      // Each entry: { title, season, id, seriesItem }
      const newEpisodeEntries = [];

      for (let i = 0; i < toCheck.length && !cancelled; i += BATCH) {
        const batch = toCheck.slice(i, i + BATCH);
        await Promise.all(
          batch.map(async (series) => {
            try {
              const data = await tmdbFetch(`/tv/${series.id}`, apiKey);
              if (cancelled) return;

              const prev = cache[series.id] || {};
              const lastEp = data.last_episode_to_air;
              const lastDate = lastEp?.air_date || null;
              const isFirstCheck = !prev.checkedAt;

              // Parse air_date strings as local midnight to avoid UTC offset issues
              const parseLocalDate = (d) => {
                if (!d) return null;
                const [y, m, day] = d.split("-").map(Number);
                return new Date(y, m - 1, day);
              };

              const todayLocal = new Date();
              todayLocal.setHours(0, 0, 0, 0);
              const sevenDaysAgo = new Date(todayLocal);
              sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

              if (isFirstCheck) {
                // First time: notify if latest episode aired in last 7 days
                const lastParsed = parseLocalDate(lastDate);
                if (lastParsed && lastParsed >= sevenDaysAgo) {
                  newEpisodeEntries.push({
                    title:
                      series.title ||
                      series.name ||
                      data.name ||
                      i18n.t("app.unknownSeries"),
                    season: lastEp?.season_number ?? null,
                    id: series.id,
                    seriesItem: series,
                  });
                }
              } else {
                // Subsequent checks: notify when last_episode_to_air changed
                // (new episode aired) compared to what got cached.
                // Migration: old cache entries only have nextEpDate, not lastEpDate.
                // In that case treat as first check to avoid false positives.
                const prevLastDate = prev.lastEpDate ?? null;
                const isMigratingOldCache =
                  prev.checkedAt && prevLastDate === null;

                if (isMigratingOldCache) {
                  // Just update the cache with lastEpDat
                } else {
                  const lastParsed = parseLocalDate(lastDate);
                  const prevParsed = parseLocalDate(prevLastDate);

                  const isNewEpisode =
                    lastDate &&
                    lastDate !== prevLastDate &&
                    lastParsed &&
                    lastParsed >= sevenDaysAgo &&
                    (!prevParsed || lastParsed > prevParsed);

                  if (isNewEpisode) {
                    newEpisodeEntries.push({
                      title:
                        series.title ||
                        series.name ||
                        data.name ||
                        i18n.t("app.unknownSeries"),
                      season: lastEp?.season_number ?? null,
                      id: series.id,
                      seriesItem: series,
                    });
                  }
                }
              }

              cache[series.id] = {
                lastEpDate: lastDate,
                // For Home's New Episodes row (which episode is new).
                lastEp: lastEp
                  ? {
                      season: lastEp.season_number,
                      episode: lastEp.episode_number,
                      airDate: lastDate,
                    }
                  : null,
                // keep nextEpDate for reference but don't use it for detection
                nextEpDate: data.next_episode_to_air?.air_date || null,
                checkedAt: now,
              };
            } catch {}
          }),
        );
        if (i + BATCH < toCheck.length && !cancelled) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }

      if (cancelled) return;

      storage.set(STORAGE_KEYS.EPISODE_RELEASE_CACHE, cache);
      setEpisodeCache({ ...cache });

      if (newEpisodeEntries.length === 0) return;

      // Phase 1.5: the floating result card is gone — Home's New Episodes
      // row shows them. The OS notification stays (if enabled).
      if (notify && window.electron?.showNotification) {
        const names = newEpisodeEntries.map((e) => e.title);
        const body =
          names.length === 1
            ? i18n.t("app.notify.newEpisodeSingle", { name: names[0] })
            : names.length > 3
              ? i18n.t("app.notify.newEpisodesMultiMore", {
                  names: names.slice(0, 3).join(", "),
                  more: names.length - 3,
                })
              : i18n.t("app.notify.newEpisodesMulti", {
                  names: names.join(", "),
                });
        window.electron.showNotification({
          title: i18n.t("app.notify.newEpisodesTitle"),
          body,
          silent: false,
        });
      }
    }

    checkNewEpisodes().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [apiKeyLoaded]);

  // ── Downloads state ──────────────────────────────────────────────────────
  const [downloads, setDownloads] = useState([]);
  const [highlightDownload, setHighlightDownload] = useState(null);
  const [closeConfirm, setCloseConfirm] = useState(null); // { count }
  const [powerMenu, setPowerMenu] = useState(null); // { el } the Power button

  // ── Load API key from secure storage on startup ──
  useEffect(() => {
    let mounted = true;
    secureStorage.get("apikey").then((val) => {
      if (!mounted) return;
      setApiKey(val || null);
      setApiKeyLoaded(true);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // ── Detect platform for Windows titlebar ──────────────────────────────────
  useEffect(() => {
    if (!window.electron?.getPlatform) return;
    let mounted = true;
    window.electron.getPlatform().then((p) => {
      if (!mounted) return;
      setPlatform(p);
    });
    return () => {
      mounted = false;
    };
  }, []);
  // The custom title bar (Windows / Linux) and its layout offsets, except
  // while fullscreen: then the app fills the whole screen.
  const appFullscreen = useWindowFullscreen().active;
  useEffect(() => {
    const on = (platform === "win32" || platform === "linux") && !appFullscreen;
    document.documentElement.toggleAttribute("data-win-titlebar", on);
  }, [platform, appFullscreen]);

  // Listen for close confirmation request from main process
  useEffect(() => {
    if (!window.electron) return;
    const handler = window.electron.onConfirmClose((data) =>
      setCloseConfirm(data),
    );
    return () => window.electron.offConfirmClose(handler);
  }, []);

  // ── Register global API error handlers ──────────────────────────────────
  // Fire on any tmdbFetch call that returns 401/403 or network failure
  useEffect(() => {
    setApiErrorHandlers(
      () => setApiKeyStatus("invalid_token"), // 401 / 403
      () => setApiKeyStatus("unreachable"), // network failure
    );
  }, []);

  // ── Validate stored API key on startup ───────────────────────────────────
  useEffect(() => {
    if (!apiKey) {
      setApiKeyStatus("ok");
      return;
    }
    setApiKeyStatus("checking");
    const controller = new AbortController();
    fetch("https://api.themoviedb.org/3/configuration", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    })
      .then((res) => {
        if (res.status === 401 || res.status === 403)
          setApiKeyStatus("invalid_token");
        else setApiKeyStatus("ok");
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        setApiKeyStatus("unreachable");
      });
    return () => controller.abort();
  }, [apiKey]);

  // Load persisted downloads on startup + immediately prune missing files
  useEffect(() => {
    if (!window.electron) return;
    let mounted = true;
    window.electron.getDownloads().then(async (list) => {
      if (!mounted || !Array.isArray(list)) return;

      const pruned = [...list];
      const toRemove = new Set();

      await Promise.all(
        pruned.map(async (d) => {
          if (d.status !== "completed" || !d.filePath) return;
          const exists = await window.electron.fileExists(d.filePath);
          if (!exists) {
            // File gone, remove from registry silently
            window.electron.deleteDownload({ id: d.id, filePath: null });
            toRemove.add(d.id);
            return;
          }
          // Prune subtitle paths that no longer exist
          if (
            d.subtitlePaths?.length > 0 &&
            window.electron.pruneSubtitlePaths
          ) {
            const res = await window.electron.pruneSubtitlePaths(d.id);
            if (res?.ok) d.subtitlePaths = res.subtitlePaths;
          }
        }),
      );

      if (mounted) setDownloads(pruned.filter((d) => !toRemove.has(d.id)));
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Listen for live progress events from main process
  useEffect(() => {
    if (!window.electron) return;
    const handler = window.electron.onDownloadProgress((update) => {
      // ── Desktop notification ──────────────────────
      if (
        update.status === "completed" &&
        storage.get(STORAGE_KEYS.NOTIFY_DOWNLOAD_COMPLETE) !== false &&
        window.electron.showNotification
      ) {
        window.electron.showNotification({
          title: i18n.t("app.notify.downloadComplete"),
          body: update.name || i18n.t("app.notify.downloadFinished"),
          silent: false,
        });
      }

      setDownloads((prev) => {
        const idx = prev.findIndex((d) => d.id === update.id);
        if (idx === -1) {
          // Unknown id: either the entry was deleted (stale event after SIGKILL)
          // or a genuine race on first event.
          if (!update.name) return prev;
          return [update, ...prev];
        }
        const updated = [...prev];
        updated[idx] = { ...updated[idx], ...update };
        return updated;
      });
    });
    return () => window.electron.offDownloadProgress(handler);
  }, []);

  const handleDownloadStarted = useCallback((newEntry) => {
    setDownloads((prev) => {
      // Guard: if a progress event already added this id (race), just update it
      const idx = prev.findIndex((d) => d.id === newEntry.id);
      if (idx !== -1) {
        const updated = [...prev];
        updated[idx] = { ...updated[idx], ...newEntry };
        return updated;
      }
      return [newEntry, ...prev];
    });
  }, []);

  const handleDeleteDownload = useCallback((id) => {
    setDownloads((prev) => prev.filter((d) => d.id !== id));
  }, []);

  // Active download count for sidebar badge
  const activeDownloadCount = useMemo(
    () => downloads.filter((d) => d.status === "downloading").length,
    [downloads],
  );

  // ── Trending, single shared fetch fn avoids code duplication ────────────
  // Results are cached in localStorage for 30 min to avoid redundant API calls
  // and to keep trending data out of RAM between restarts.
  // The cache stores the active metadata language; if it differs from the
  // current setting the cache is treated as stale and data is re-fetched.
  const fetchTrending = useCallback(() => {
    if (!apiKey) return;
    const cached = storage.get("trendingCache");
    const CACHE_TTL = 30 * 60 * 1000; // 30 minutes
    const currentLang = storage.get(STORAGE_KEYS.TMDB_LANG) || "en-US";
    if (
      cached &&
      cached.ts &&
      cached.lang === currentLang &&
      Date.now() - cached.ts < CACHE_TTL
    ) {
      setTrending(cached.movies || []);
      setTrendingTV(cached.tv || []);
      return;
    }
    setLoadingHome(true);
    Promise.all([
      tmdbFetch("/trending/movie/week", apiKey),
      tmdbFetch("/trending/tv/week", apiKey),
    ])
      .then(([m, t]) => {
        const movies = m.results || [];
        const tv = t.results || [];
        setTrending(movies);
        setTrendingTV(tv);
        storage.set("trendingCache", {
          movies,
          tv,
          ts: Date.now(),
          lang: currentLang,
        });
      })
      .catch(() => {})
      .finally(() => setLoadingHome(false));
  }, [apiKey]);

  useEffect(() => {
    fetchTrending();
  }, [fetchTrending]);

  const retryHome = useCallback(() => {
    if (offline) return;
    fetchTrending();
  }, [offline, fetchTrending]);

  // ── Sync librarySort when changed from Settings ───────────────────────────
  useEffect(() => {
    const handler = (e) => setLibrarySort(e.detail);
    window.addEventListener("streambert:library-sort-changed", handler);
    return () =>
      window.removeEventListener("streambert:library-sort-changed", handler);
  }, []);

  // ── Re-fetch trending immediately when metadata language changes ──────────
  useEffect(() => {
    const handler = () => fetchTrending();
    window.addEventListener("streambert:tmdb-lang-changed", handler);
    return () =>
      window.removeEventListener("streambert:tmdb-lang-changed", handler);
  }, [fetchTrending]);

  // ── Refresh player settings (accent + subtitle lang) after save ───────────
  useEffect(() => {
    const handler = () => setPlayerSettings(readPlayerSettings());
    window.addEventListener("streambert:player-settings-changed", handler);
    return () =>
      window.removeEventListener("streambert:player-settings-changed", handler);
  }, []);

  // ── Discord Rich Presence: sync settings + connect/disconnect ─────────────
  useEffect(() => {
    applyDiscordRpcEnabled(discordSettings.enabled);
    if (!discordSettings.enabled) clearDiscordActivity();
  }, [discordSettings.enabled]);

  useEffect(() => {
    const handler = () => setDiscordSettings(readDiscordRpcSettings());
    window.addEventListener("streambert:discord-rpc-settings-changed", handler);
    return () =>
      window.removeEventListener(
        "streambert:discord-rpc-settings-changed",
        handler,
      );
  }, []);

  // Reset episode info + elapsed-time anchor whenever the open title changes
  useEffect(() => {
    setWatchingEpisode(null);
    watchStartRef.current = Date.now();
  }, [selected?.id, selected?.media_type]);

  // Push the current activity to Discord whenever what's on screen changes
  useEffect(() => {
    if (!discordSettings.enabled) return;
    if ((page === "movie" || page === "tv") && selected) {
      const title = selected.title || selected.name || "";
      let subtitle =
        page === "movie"
          ? i18n.t("app.discord.movie")
          : i18n.t("app.discord.series");
      if (page === "tv" && watchingEpisode) {
        subtitle = `S${watchingEpisode.season} · E${watchingEpisode.episode}`;
      }
      sendWatchingActivity(
        {
          title,
          subtitle,
          posterUrl: imgUrl(selected.poster_path, "w500"),
          startedAt: watchStartRef.current,
        },
        discordSettings,
      );
    } else {
      sendIdleActivity(discordSettings);
    }
  }, [page, selected, watchingEpisode, discordSettings]);
  useEffect(() => {
    const goOnline = () => setOffline(false);
    const goOffline = () => setOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  // ── Navigation ────────────────────────────────────────────────────────────
  // Stack semantics live in src/router; these wrappers add the app-level side
  // effects (close search, GC hint after the previous page unmounts).
  const gcHint = () => {
    if (typeof gc === "function") {
      requestIdleCallback(() => gc(), { timeout: 2000 });
    }
  };

  const navigateBack = useCallback(() => {
    if (getRouter().getState().back()) gcHint();
  }, []);

  const navigate = useCallback((pg, data = null) => {
    getRouter().getState().navigate(pg, data);
    setShowSearch(false);
    gcHint();
  }, []);

  /** Rail / logo: pop back to a top-level page when it's underneath. */
  const goTo = useCallback((pg) => {
    getRouter().getState().goTo(pg);
    setShowSearch(false);
    gcHint();
  }, []);

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    const handler = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "f") {
        e.preventDefault();
        setShowSearch(true);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        if (getRouter().getState().stack.at(-1).name === "downloads") {
          e.preventDefault();
          setDlSearchOpen(true);
        }
      }
      if (e.key === "Escape") {
        setShowSearch(false);
        setShowShortcuts(false);
      }
      if (e.key === "?" && !e.ctrlKey && !e.metaKey) {
        const tag = (e.target?.tagName || "").toUpperCase();
        if (tag !== "INPUT" && tag !== "TEXTAREA") {
          e.preventDefault();
          setShowShortcuts((v) => !v);
        }
      }
      // Ctrl+Z / Cmd+Z → navigate back (but not while editing text: there
      // it's the field's own undo).
      const tgt = e.target;
      const editing =
        tgt &&
        (tgt.tagName === "INPUT" ||
          tgt.tagName === "TEXTAREA" ||
          tgt.isContentEditable);
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key === "z" &&
        !e.shiftKey &&
        !editing
      ) {
        e.preventDefault();
        navigateBack();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "r") {
        e.preventDefault();
        window.location.reload();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [navigateBack]);

  // ── Controller / gamepad navigation ─────────────────────────────────────
  const [gamepadEnabled, setGamepadEnabled] = useState(
    () => storage.get(STORAGE_KEYS.GAMEPAD_ENABLED) !== false, // default on
  );
  useEffect(() => {
    const handler = () =>
      setGamepadEnabled(storage.get(STORAGE_KEYS.GAMEPAD_ENABLED) !== false);
    window.addEventListener("streambert:gamepad-settings-changed", handler);
    return () =>
      window.removeEventListener(
        "streambert:gamepad-settings-changed",
        handler,
      );
  }, []);
  // Keyboard / mouse half of the input contract (arrows, Esc, Backspace,
  // the mouse's Back button).
  useKeyboardNav({ onBack: navigateBack });
  const gamepadToastedRef = useRef(false);
  const { connected: gamepadConnected } = useGamepadNav({
    enabled: gamepadEnabled,
    onBack: navigateBack,
    onOpenSearch: () => setShowSearch(true),
    onQuickActions: openForFocused,
    onProfileMenu: () =>
      setProfileMenu((m) =>
        m ? null : { el: document.querySelector(".topbar-avatar") },
      ),
  });
  useEffect(() => installQuickActionTriggers(), []);
  useEffect(() => {
    if (!gamepadEnabled) return;
    if (gamepadConnected && !gamepadToastedRef.current) {
      gamepadToastedRef.current = true;
      // showToast is defined further below in this component; effects only
      // run after the full render, so it's already initialized by then.
      showToast(i18n.t("app.toast.controllerConnected"));
    }
    if (!gamepadConnected) gamepadToastedRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gamepadConnected, gamepadEnabled]);

  // ── Helpers ───────────────────────────────────────────────────────────────
  const toastTimerRef = useRef(null);
  /** `action` = { label, run } adds a button, e.g. Undo (design §17.1). */
  const showToast = useCallback((msg, action = null) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ msg, action });
    toastTimerRef.current = setTimeout(
      () => setToast(null),
      action ? 6000 : 2500,
    );
  }, []);

  // Pages without a showToast prop use utils/toast.
  useEffect(() => {
    const onToast = (e) => showToast(e.detail?.msg, e.detail?.action || null);
    window.addEventListener(TOAST_EVENT, onToast);
    return () => window.removeEventListener(TOAST_EVENT, onToast);
  }, [showToast]);

  const getMediaType = useCallback(
    (item) => item.media_type || (item.first_air_date ? "tv" : "movie"),
    [],
  );

  const handleSelectResult = useCallback(
    (item) => {
      navigate(item.media_type === "tv" ? "tv" : "movie", item);
    },
    [navigate],
  );

  const saveApiKey = useCallback((key) => {
    secureStorage.set("apikey", key);
    setApiKey(key);
  }, []);

  const changeApiKey = useCallback(() => {
    secureStorage.set("apikey", "");
    setApiKey(null);
    setApiKeyLoaded(true);
    setSkipped(false);
  }, []);

  const toggleSave = useCallback(
    (item) => {
      const lib = libraryStore.getState();
      const before = lib.playlistKeys();
      const result = lib.toggleSave(item);
      if (result === "removed") {
        // Every removal can be undone from the toast (§17.4).
        showToast(i18n.t("app.toast.removedFromWatchlist"), {
          label: i18n.t("actions.undo"),
          run: () =>
            libraryStore.getState().restoreToPlaylist(null, item, before),
        });
      } else {
        showToast(i18n.t("app.toast.addedToWatchlist"));
      }
    },
    [showToast],
  );

  const isSaved = useCallback(
    (item) => {
      const id = `${getMediaType(item)}_${item.id}`;
      return !!saved[id];
    },
    [saved, getMediaType],
  );

  // Store actions are stable references, safe to pass straight to pages.
  const { addHistory, saveProgress, markWatched, markUnwatched } =
    libraryStore.getState();

  // Memoized, avoids re-filtering on every download-progress event
  // Pre-compute progress keys for history items once; only re-runs when history changes.
  const historyWithKeys = useMemo(
    () =>
      history
        .filter((h) => {
          if (h.media_type === "tv" && (h.season == null || h.episode == null))
            return false;
          return true;
        })
        .map((h) => ({
          ...h,
          _pk:
            h.media_type === "movie"
              ? `movie_${h.id}`
              : `tv_${h.id}_s${h.season}e${h.episode}`,
        })),
    [history],
  );

  // Filter by progress/watched
  const inProgress = useMemo(
    () =>
      // Watched titles count again when a rewatch is under way (progress
      // shows the rewatch; a finished title reads as 100).
      // "Remove from Continue Watching" hides a title until it's played
      // again (dismissed_at vs last_played).
      historyWithKeys.filter((h) => {
        const pct = progress[h._pk];
        const mk =
          h.media_type === "movie"
            ? `movie:${h.id}`
            : `tv:${h.id}:s${h.season}e${h.episode}`;
        const w = watchRows[mk];
        if (w && w.dismissed_at > w.last_played) return false;
        return pct != null && pct > 2 && pct < 98;
      }),
    [historyWithKeys, progress, watchRows],
  );

  // Memoized, avoids re-mapping on every download-progress event
  const savedList = useMemo(() => {
    const orderedKeys = savedOrder
      ? savedOrder.filter((k) => saved[k])
      : Object.keys(saved);
    const list = orderedKeys.map((k) => saved[k]).filter(Boolean);
    if (librarySort === "title")
      return [...list].sort((a, b) =>
        (a.title || "").localeCompare(b.title || ""),
      );
    if (librarySort === "rating")
      return [...list].sort(
        (a, b) => (b.vote_average || 0) - (a.vote_average || 0),
      );
    if (librarySort === "year")
      return [...list].sort((a, b) =>
        (b.year || "").localeCompare(a.year || ""),
      );
    return list;
  }, [saved, savedOrder, librarySort]);

  // Stable handler
  const handleGoToDownloads = useCallback(
    (id) => {
      setHighlightDownload(id || null);
      navigate("downloads");
    },
    [navigate],
  );

  if (!apiKeyLoaded) return null; // wait for secure storage to resolve
  if (!apiKey && !skipped)
    return (
      <SetupScreen
        onSave={saveApiKey}
        onSkip={() => setSkipped(true)}
        step={onboardingStep(2)}
      />
    );
  if (downloadsGate === "checking") return null;
  if (downloadsGate === "show")
    return (
      <DownloadsSetupScreen
        onDone={() => setDownloadsGate("done")}
        step={onboardingStep(3)}
      />
    );
  if (subtitlesGate === "checking") return null;
  if (subtitlesGate === "show")
    return (
      <SubtitlesSetupScreen
        onDone={() => setSubtitlesGate("done")}
        step={lastOnboardingStep()}
      />
    );
  endOnboarding();

  const hasCustomTitlebar =
    (platform === "win32" || platform === "linux") && !appFullscreen;

  return (
    <ErrorBoundary>
      {hasCustomTitlebar && <WindowTitlebar />}
      <div>
        <Sidebar
          page={page}
          onNavigate={goTo}
          activeDownloads={activeDownloadCount}
          canGoBack={canGoBack}
          onBack={navigateBack}
          onPower={(el) => setPowerMenu({ el })}
        />

        <div className="main">
          <TopBar
            onSearch={(seed) => {
              setSearchSeed(seed);
              setShowSearch(true);
            }}
            onProfileMenu={(el) => setProfileMenu({ el })}
          />
          {/* ── API key status banner ── */}
          {/* Suspense boundary: lazy page chunks are fetched on first visit */}
          {apiKeyStatus === "invalid_token" && (
            <div className="api-status-banner api-status-error">
              <span>⚠ {t("app.apiStatus.invalidToken")}</span>
              <button className="api-status-btn" onClick={changeApiKey}>
                {t("app.apiStatus.updateToken")}
              </button>
            </div>
          )}
          {apiKeyStatus === "unreachable" && (
            <div className="api-status-banner api-status-warn">
              <span>⚠ {t("app.apiStatus.unreachable")}</span>
              <button
                className="api-status-btn"
                onClick={() =>
                  setApiKeyStatus("checking") || window.location.reload()
                }
              >
                {t("app.apiStatus.retry")}
              </button>
            </div>
          )}
          <Suspense
            fallback={
              <div
                style={{
                  color: "var(--text2)",
                  padding: "3rem",
                  textAlign: "center",
                  fontSize: "0.9375rem",
                }}
              >
                {t("app.loading")}
              </div>
            }
          >
            {page === "home" && (
              <HomePage
                trending={trending}
                trendingTV={trendingTV}
                loading={loadingHome}
                onSelect={handleSelectResult}
                progress={progress}
                inProgress={inProgress}
                offline={offline}
                onRetry={retryHome}
                watched={watched}
                history={history}
                watchedTitles={watchedTitles}
                apiKey={apiKey}
                saved={savedList}
                toggleSave={toggleSave}
                isSaved={isSaved}
                episodeCache={episodeCache}
                onAddToken={changeApiKey}
                onOpenRow={(id) => navigate("row", { id })}
              />
            )}
            {page === "row" && selected?.id && (
              <RowPage
                key={selected.id}
                id={selected.id}
                apiKey={apiKey}
                offline={offline}
                trending={trending}
                trendingTV={trendingTV}
                history={history}
                watchedTitles={watchedTitles}
                inProgress={inProgress}
                saved={savedList}
                progress={progress}
                episodeCache={episodeCache}
                watched={watched}
                onSelect={handleSelectResult}
                onRetry={retryHome}
              />
            )}
            {page === "search" && (
              <SearchPage
                initialQuery={selected?.q}
                apiKey={apiKey}
                offline={offline}
                trending={trending}
                trendingTV={trendingTV}
                watched={watched}
                onSelect={handleSelectResult}
              />
            )}
            {page === "movie" && selected && (
              <MoviePage
                item={selected}
                apiKey={apiKey}
                playerSettings={playerSettings}
                onSave={() => toggleSave(selected)}
                isSaved={isSaved(selected)}
                onHistory={addHistory}
                progress={progress}
                saveProgress={saveProgress}
                onSettings={(section) =>
                  navigate("settings", { section: section || null })
                }
                onDownloadStarted={handleDownloadStarted}
                watched={watched}
                onMarkWatched={(key) => markWatched(key, selected)}
                onMarkUnwatched={markUnwatched}
                downloads={downloads}
                onGoToDownloads={handleGoToDownloads}
                onSelect={handleSelectResult}
              />
            )}
            {page === "tv" && selected && (
              <TVPage
                item={selected}
                apiKey={apiKey}
                playerSettings={playerSettings}
                onSave={() => toggleSave(selected)}
                isSaved={isSaved(selected)}
                onHistory={addHistory}
                progress={progress}
                saveProgress={saveProgress}
                onSettings={(section) =>
                  navigate("settings", { section: section || null })
                }
                onDownloadStarted={handleDownloadStarted}
                watched={watched}
                onMarkWatched={(key) => markWatched(key, selected)}
                onMarkUnwatched={markUnwatched}
                downloads={downloads}
                onGoToDownloads={handleGoToDownloads}
                onEpisodeChange={setWatchingEpisode}
              />
            )}
            {page === "history" && (
              <LibraryPage
                history={history}
                inProgress={inProgress}
                saved={savedList}
                progress={progress}
                onSelect={handleSelectResult}
                watched={watched}
                onOpenPlaylist={(id) => navigate("playlist", { id })}
                toggleSave={toggleSave}
                downloads={downloads}
                onGoToDownloads={handleGoToDownloads}
              />
            )}
            {page === "playlist" && selected?.id && (
              <PlaylistPage
                id={selected.id}
                onSelect={handleSelectResult}
                onBack={navigateBack}
                progress={progress}
                watched={watched}
              />
            )}
            {page === "settings" && (
              <SettingsPage
                apiKey={apiKey}
                onChangeApiKey={changeApiKey}
                initialSection={selected?.section}
                initialScope={selected?.scope}
                initialCategory={selected?.category}
              />
            )}
            {page === "downloads" && (
              <DownloadsPage
                downloads={downloads}
                onDeleteDownload={handleDeleteDownload}
                onHistory={addHistory}
                onSaveProgress={saveProgress}
                progress={progress}
                watched={watched}
                onMarkWatched={markWatched}
                onMarkUnwatched={markUnwatched}
                highlightId={highlightDownload}
                onClearHighlight={() => setHighlightDownload(null)}
                onSelect={handleSelectResult}
                searchOpen={dlSearchOpen}
                onSearchClose={() => setDlSearchOpen(false)}
                onSettings={(section) =>
                  navigate("settings", { section: section || null })
                }
                onUpdateDownload={(id, updates) =>
                  setDownloads((prev) =>
                    prev.map((d) => (d.id === id ? { ...d, ...updates } : d)),
                  )
                }
              />
            )}
          </Suspense>
        </div>

        {showSearch && (
          <SearchModal
            initialQuery={searchSeed}
            apiKey={apiKey}
            onSelect={handleSelectResult}
            onClose={() => {
              setShowSearch(false);
              setSearchSeed("");
            }}
            offline={offline}
            onOpenRow={(id) => navigate("row", { id })}
            onMoreResults={(q) => navigate("search", { q })}
          />
        )}
        {updateBanner && (
          <div
            style={{
              position: "fixed",
              top: hasCustomTitlebar ? rem(32) : 0,
              left: 0,
              right: 0,
              zIndex: 9999,
              background: "color-mix(in srgb, var(--accent) 92%, transparent)",
              backdropFilter: "blur(0.5rem)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "1rem",
              padding: "0.625rem 1.5rem",
              boxShadow: "0 0.125rem 1rem rgba(0,0,0,0.4)",
              fontSize: "0.875rem",
              fontWeight: 500,
              color: "#fff",
            }}
          >
            <span>
              🎉{" "}
              {t("app.updateBanner.available", {
                version: updateBanner.latest,
              })}
            </span>
            <button
              onClick={() => setShowUpdateModal(true)}
              style={{
                color: "#fff",
                fontWeight: 700,
                background: "rgba(255,255,255,0.18)",
                border: "1px solid rgba(255,255,255,0.4)",
                borderRadius: "0.375rem",
                padding: "0.25rem 0.75rem",
                fontSize: "0.8125rem",
                cursor: "pointer",
              }}
            >
              {t("app.updateBanner.install")}
            </button>
            <button
              onClick={() => setUpdateBanner(null)}
              style={{
                background: "transparent",
                border: "none",
                color: "rgba(255,255,255,0.7)",
                cursor: "pointer",
                fontSize: "1.125rem",
                lineHeight: 1,
                padding: "0 0.25rem",
              }}
              aria-label={t("app.dismiss")}
            >
              ×
            </button>
          </div>
        )}
        {showUpdateModal && updateBanner && (
          <UpdateModal
            updateInfo={updateBanner}
            activeDownloads={activeDownloadCount}
            onClose={() => setShowUpdateModal(false)}
          />
        )}
        {toast && (
          <div className="toast" role="status">
            {toast.msg}
            {toast.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  toast.action.run();
                  setToast(null);
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
        )}
        <QuickActionsHost
          apiKey={apiKey}
          navigate={navigate}
          toggleSave={toggleSave}
          showToast={showToast}
        />

        {closeConfirm && (
          <CloseConfirmModal
            count={closeConfirm.count}
            onConfirm={() => {
              setCloseConfirm(null);
              window.electron.respondClose(true);
            }}
            onCancel={() => {
              setCloseConfirm(null);
              window.electron.respondClose(false);
            }}
          />
        )}
        {profileMenu && (
          <ProfileMenu
            anchorEl={profileMenu.el}
            onClose={() => setProfileMenu(null)}
            onSettings={() => navigate("settings")}
            onHelp={() => setShowShortcuts(true)}
          />
        )}
        {powerMenu && (
          <PowerMenu
            returnFocus={powerMenu.el}
            onClose={() => setPowerMenu(null)}
          />
        )}
        {showShortcuts && (
          <KeyboardShortcutsModal onClose={() => setShowShortcuts(false)} />
        )}
        <OnScreenKeyboard />
        <HintBar />
      </div>
    </ErrorBoundary>
  );
}
