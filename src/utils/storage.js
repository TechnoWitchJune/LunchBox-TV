// Settings persistence.
//
// Device-scoped keys live in localStorage (works in both Vite dev and prod).
// Profile-scoped keys (utils/settingsScope.js) are served from an in-memory
// copy of the active profile's library.db settings, bound by the session on
// profile load — so the ~100 synchronous storage.get() call sites don't
// change. With no profile bound, profile keys read as unset.

import { isProfileKey } from "./settingsScope";

const PREFIX = "streambert_";

let profileBinding = null; // { values: {key: value}, write(key, value) }

/** Route profile-scoped keys to `values`; writes go through `write`. */
export function bindProfileSettings(values, write) {
  profileBinding = { values: { ...values }, write };
}

export function unbindProfileSettings() {
  profileBinding = null;
}

// storage.get() hands out a fresh copy, like JSON.parse does for
// localStorage values — some callers mutate what they get back.
const copy = (v) =>
  v !== null && typeof v === "object" ? structuredClone(v) : v;

// Sources that were removed (site gone): a saved pick falls back to the
// default instead of pointing at nothing.
const REMOVED_SOURCES = new Set(["vidlove"]);
const savedSource = (v) =>
  v === "allmanga" ? "hianime" : REMOVED_SOURCES.has(v) ? null : v;

export const storage = {
  get(key) {
    if (isProfileKey(key)) {
      const v = profileBinding?.values[key];
      if (key === "playerSource") return savedSource(v ?? null);
      return v === undefined ? null : copy(v);
    }
    try {
      let raw = localStorage.getItem(PREFIX + key);
      // Legacy AllManga → HiAnime migration (settings saved by older versions)
      if (!raw && key === "hianimeDubMode") {
        raw = localStorage.getItem(PREFIX + "allmangaDubMode");
      }
      const value = raw ? JSON.parse(raw) : null;
      if (key === "playerSource") return savedSource(value);
      return value;
    } catch {
      return null;
    }
  },
  set(key, value) {
    if (isProfileKey(key)) {
      if (!profileBinding) return;
      // Normalise through JSON like localStorage would (drops undefined etc.)
      const v = value === undefined ? null : JSON.parse(JSON.stringify(value));
      profileBinding.values[key] = v;
      profileBinding.write(key, v);
      return;
    }
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {}
  },
  /**
   * Read the raw localStorage value, ignoring profile routing. Only for the
   * one-time legacy import and device-level code that must see what an
   * older build wrote.
   */
  getLocal(key) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  remove(key) {
    if (isProfileKey(key)) {
      if (!profileBinding) return;
      delete profileBinding.values[key];
      profileBinding.write(key, null);
      return;
    }
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {}
  },
  // Remove all streambert_ keys (used by reset)
  clearAll() {
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(PREFIX))
        .forEach((k) => localStorage.removeItem(k));
    } catch {}
  },
};

// Centralised storage key registry
export const STORAGE_KEYS = {
  API_KEY: "apikey",
  UPDATE_SOURCE: "updateSource",
  PLAYER_SOURCE: "playerSource",
  HIANIME_DUB_MODE: "hianimeDubMode",
  WATCH_PROGRESS: "progress",
  WATCHED: "watched",
  HISTORY: "history",
  SAVED: "saved",
  SAVED_ORDER: "savedOrder",
  LOCAL_FILES: "localFiles",
  DOWNLOAD_PATH: "downloadPath",
  DOWNLOADER_FOLDER: "downloaderFolder",
  START_PAGE: "startPage",
  AGE_LIMIT: "ageLimit",
  RATING_COUNTRY: "ratingCountry",
  WATCHED_THRESHOLD: "watchedThreshold",
  HOME_ROW_ORDER: "homeRowOrder",
  HOME_ROW_VISIBLE: "homeRowVisible",
  HOME_VIEW_MODE: "homeViewMode",
  AUTO_CHECK_UPDATES: "autoCheckUpdates",
  INVIDIOUS_BASE: "invidiousBase",
  // Subtitle settings
  SUBTITLE_ENABLED: "subtitleDownload",
  SUBTITLE_LANG: "subtitleLang",
  // NOTE: SUBDL_API_KEY, WYZIE_API_KEY and API_KEY are stored encrypted via secureStorage
  SUBDL_API_KEY: "subdlApiKey",
  WYZIE_API_KEY: "wyzieApiKey",
  // Appearance & behaviour
  ACCENT_COLOR: "accentColor",
  ACCENT_IN_PLAYER: "accentInPlayer",
  THEME: "theme",
  CUSTOM_THEME_VARS: "customThemeVars",
  // WP7: background image { image, dim } (userData/backgrounds) and the last
  // applied user theme, so startup doesn't flash the default.
  APP_BACKGROUND: "appBackground",
  USER_THEME_CACHE: "userThemeCache",
  FONT_SIZE: "fontSize", // legacy (zoom factor); replaced by UI_SCALE
  UI_SCALE: "uiScale", // "auto" | number (Phase 2 WP6)
  // % per edge, 0–10. A new key: the old "overscan" was autosaved at the
  // former 5% default by any Appearance change, so it isn't a real choice.
  OVERSCAN: "tvOverscan",
  COMPACT_MODE: "compactMode", // legacy switch, read once by cardsPerRow
  CARDS_PER_ROW: "cardsPerRow", // 5–9 title cards per row (this device)
  REDUCE_ANIMATIONS: "reduceAnimations",
  LIBRARY_SORT: "librarySort",
  HISTORY_ENABLED: "historyEnabled",
  // Notification preferences
  NOTIFY_DOWNLOAD_COMPLETE: "notifyDownloadComplete",
  NOTIFY_NEW_EPISODE: "notifyNewEpisode",
  // TMDB metadata lang (BCP-47 locale, e.g. "de-DE")
  TMDB_LANG: "tmdbLang",
  // Intro skip (anime only, HiAnime source)
  // Values: "off" | "auto" | "manual"
  INTRO_SKIP_MODE: "introSkipMode",
  // Autoplay next preferences
  AUTOPLAY_NEXT_ENABLED: "autoplayNextEnabled",
  AUTOPLAY_NEXT_DURATION: "autoplayNextDuration",
  AUTOPLAY_NEXT_LAYOUT: "autoplayNextLayout",
  // Download page UI preferences
  DL_SORT_BY: "dlSortBy",
  DL_SORT_DIR: "dlSortDir",
  DL_SHOW_UNTRACKED: "dlShowUntracked",
  // Cache for new-episode startup check
  EPISODE_RELEASE_CACHE: "episodeReleaseCache",
  // Per-episode fallback source when the default (typically HiAnime) lacks
  // the title. Shape: { [epKey]: sourceId }.
  SOURCE_FAILOVER_CACHE: "sourceFailoverCache",
  // Discord Rich Presence
  DISCORD_RPC_ENABLED: "discordRpcEnabled",
  DISCORD_RPC_SHOW_COVER: "discordRpcShowCover",
  DISCORD_RPC_SHOW_TIMESTAMP: "discordRpcShowTimestamp",
  DISCORD_RPC_SHOW_BUTTON: "discordRpcShowButton",
  // Controller / gamepad navigation
  GAMEPAD_ENABLED: "gamepadEnabled",
  // { [sourceId]: { ok, fail, ms } }: how often each source gave a stream
  HARVEST_STATS: "harvestStats",
  // { [titleKey]: sourceId }: the source that gave this title's stream
  HARVEST_MEMORY: "harvestMemory",
  // Our own player (Phase 4 WP3/WP7). Device: volume, mute, default quality
  // ("auto" | "max" | "720"). Profile: subtitle choice and style, timing
  // offsets per title, audio preference, "Still watching?" after N episodes.
  PLAYER_BACKEND: "playerBackend", // "direct" (default) | "web"
  PLAYER_VOLUME: "playerVolume",
  PLAYER_MUTED: "playerMuted",
  PLAYER_QUALITY: "playerQuality",
  PLAYER_SUB_PREF: "playerSubPref", // "off" | language code
  PLAYER_SUB_STYLE: "playerSubStyle", // { size, color, background, position }
  PLAYER_SUB_OFFSETS: "playerSubOffsets", // { [titleKey]: seconds }
  PLAYER_AUDIO_ORIGINAL: "playerAudioOriginal", // prefer the original audio
  PLAYER_SUBS_ALWAYS: "playerSubsAlways", // true: start every video with subtitles
  PLAYER_PRESEARCH_DETAILS: "playerPreSearchDetails", // false: off (device)
  PLAYER_PRESEARCH_NEXT: "playerPreSearchNext", // false: off (device)
  PLAYER_BETTER_MIN: "playerBetterMin", // Find a better stream's minimum, p (0 = any; device)
  STILL_WATCHING_AFTER: "stillWatchingAfter", // 0 = off, else episodes
};

export const getApiKey = () => storage.get(STORAGE_KEYS.API_KEY);

// ── Source failover cache ────────────────────────────────────────────────────
// HiAnime doesn't always have every episode; rather than nag the user every
// time, remember the working alternate source per (tmdbId, season, ep, dub).
// Max 200 entries
const FAILOVER_CACHE_MAX = 200;

export const getFailoverSource = (epKey) => {
  const cache = storage.get(STORAGE_KEYS.SOURCE_FAILOVER_CACHE) || {};
  return cache[epKey]?.sourceId || null;
};

export const setFailoverSource = (epKey, sourceId) => {
  const cache = storage.get(STORAGE_KEYS.SOURCE_FAILOVER_CACHE) || {};
  // Evict oldest entries when at capacity (insertion order via Object.keys)
  const keys = Object.keys(cache);
  if (keys.length >= FAILOVER_CACHE_MAX) {
    const evict = keys.slice(0, keys.length - FAILOVER_CACHE_MAX + 1);
    evict.forEach((k) => delete cache[k]);
  }
  cache[epKey] = { sourceId, ts: Date.now() };
  storage.set(STORAGE_KEYS.SOURCE_FAILOVER_CACHE, cache);
};

export const clearFailoverSource = (epKey) => {
  const cache = storage.get(STORAGE_KEYS.SOURCE_FAILOVER_CACHE) || {};
  if (cache[epKey] !== undefined) {
    delete cache[epKey];
    storage.set(STORAGE_KEYS.SOURCE_FAILOVER_CACHE, cache);
  }
};

// ── Shared helpers ────────────────────────────────────────────────────────────

/** True when running inside Electron (contextBridge exposed). */
export const isElectron = typeof window !== "undefined" && !!window.electron;

/** Format a byte count into a human-readable string. */
export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return "…";
  if (bytes === -1) return null; // unavailable
  if (bytes === 0) return "0 B";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 * 1024 * 1024)
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
}

// ── Secure storage for sensitive keys ────────────────────────────────────────
// Uses Electron safeStorage (OS keychain / DPAPI / libsecret).
// All methods are async. Non-Electron environments silently fall back to no-op.
//
// Sensitive keys managed here (NOT stored in localStorage):
//   "apikey"      - TMDB API key
//   "subdlApiKey" - SubDL API key
//   "wyzieApiKey" - Wyzie API key

const _isElectronSecure =
  typeof window !== "undefined" && !!window.electron?.secureGet;

export const secureStorage = {
  /** Read an encrypted value. Returns null if not set. */
  async get(key) {
    if (!_isElectronSecure) return null;
    return window.electron.secureGet(key);
  },

  /** Write an encrypted value. Pass null/empty to delete. */
  async set(key, value) {
    if (!_isElectronSecure) return;
    return window.electron.secureSet(key, value ?? "");
  },
};

/**
 * Clears all app caches, Electron browser cache, AniList, EpisodeGroup,
 * AniSkip, and dlDur_ keys. Single source of truth used by Settings
 * "Clear Cache" button and post-update cache clearing in App.jsx.
 */
export async function clearAppCaches() {
  if (isElectron) {
    try {
      await window.electron.clearAppCache();
    } catch {}
  }
  localStorage.removeItem("streambert_anilistCache");
  localStorage.removeItem("streambert_anilistCache2");
  localStorage.removeItem("streambert_anilistCache3");
  localStorage.removeItem("streambert_episodeGroupCache");
  localStorage.removeItem("streambert_aniskipCache");
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith("dlDur_")) localStorage.removeItem(key);
  }
}
