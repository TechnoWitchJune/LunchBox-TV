// Which settings belong to a profile and which to this device (§8.1, §16.1.4).
//
// Profile-scoped keys live in library.db `profile_settings` and follow the
// profile (and later sync). Everything not listed here is device-scoped and
// stays in localStorage: theme/accent/scale, paths, API keys, caches, and
// anything tied to this machine's network or files.
//
// Adding a key here moves it for every user — a key that was device-scoped
// before is NOT migrated automatically after the one-time legacy import.

export const PROFILE_KEYS = new Set([
  // Player
  "playerSource",
  "hianimeDubMode",
  "introSkipMode",
  "watchedThreshold",
  "autoplayNextEnabled",
  "autoplayNextDuration",
  "autoplayNextLayout",
  // Our own player (Phase 4)
  "playerSubPref",
  "playerSubStyle",
  "playerSubOffsets",
  "playerAudioOriginal",
  "playerSubsAlways",
  "stillWatchingAfter",
  // Subtitles
  "subtitleDownload",
  "subtitleLang",
  // Content & language
  "ageLimit",
  "ratingCountry",
  "tmdbLang",
  // Home / library layout and behaviour
  "startPage",
  "homeRowOrder",
  "homeRowVisible",
  "homeViewMode",
  "librarySort",
  "libraryTab",
  "libraryView",
  "historyEnabled",
  "searchHistory",
  "searchLastQuery",
  // Top-bar clock (§17.5 WP3)
  "clockShow",
  "clockTimeZone",
  "clockFormat",
  // Notifications about the profile's own titles
  "notifyNewEpisode",
  // Follows (§16.3): dismissed / announced news, shows asked about
  "followState",
]);

export const isProfileKey = (key) => PROFILE_KEYS.has(key);
