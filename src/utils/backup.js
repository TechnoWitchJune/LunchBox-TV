// ── Backup & Restore ──────────────────────────────────────────────────────────
// Used by manual export/import (SettingsPage) and scheduled backups (App.jsx).
//
// Backup file v2: { version: 2, exportedAt, data: { library, device } }
//   library — every profile's library as a bundle (see db/repo.js
//             exportBundle): merged on import, never blindly overwritten.
//   device  — this machine's device-scoped settings (theme, paths, …).
// Backup file v1 (upstream Streambert / LunchBox TV ≤ Phase 0):
//   { version: 1, data: { <localStorage keys> } } — still importable; its
//   library data merges into the active profile.

import { isProfileKey } from "./settingsScope";
import { buildLegacyPayload } from "../store/legacyImport";

export const BACKUP_VERSION = 2;

const PREFIX = "streambert_";

// Upstream keys that held library data; in v2 these live in library.db.
const LEGACY_LIBRARY_KEYS = new Set([
  "saved",
  "savedOrder",
  "history",
  "progress",
  "watched",
]);

// localStorage keys (without prefix) upstream backups carried. The
// device-scoped subset is what v2 backups still take from localStorage.
export const BACKUP_KEYS = [
  // Watch data (v1 only)
  "saved",
  "savedOrder",
  "history",
  "progress",
  "watched",
  // UI / layout preferences
  "homeRowOrder",
  "homeRowVisible",
  "homeViewMode",
  "startPage",
  // Player preferences
  "playerSource",
  "hianimeDubMode",
  "introSkipMode",
  // Other Stuff
  "ageLimit",
  "ratingCountry",
  "watchedThreshold",
  "autoplayNextEnabled",
  "autoplayNextDuration",
  "autoplayNextLayout",
  // Subtitles
  "subtitleDownload",
  "subtitleLang",
  // Paths & folders
  "downloadPath",
  "downloaderFolder",
  // Misc settings
  "invidiousBase",
  "autoCheckUpdates",
  // Search history
  "searchHistory",
  // Appearance & behaviour
  "accentColor",
  "fontSize",
  "compactMode",
  "cardsPerRow",
  "reduceAnimations",
  "librarySort",
  "historyEnabled",
  // TMDB metadata language (e.g. "de-DE")
  "tmdbLang",
  // Notification preferences
  "notifyDownloadComplete",
  "notifyNewEpisode",
  // Episode-release cache
  "episodeReleaseCache",
];

export const DEVICE_BACKUP_KEYS = BACKUP_KEYS.filter(
  (k) => !isProfileKey(k) && !LEGACY_LIBRARY_KEYS.has(k),
);

function readDeviceSettings() {
  const out = {};
  for (const key of DEVICE_BACKUP_KEYS) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      if (raw !== null) out[key] = JSON.parse(raw);
    } catch {
      // skip unparseable entries
    }
  }
  return out;
}

function writeDeviceSettings(values) {
  // Only known device keys are written (no arbitrary injection).
  for (const key of DEVICE_BACKUP_KEYS) {
    if (values[key] !== undefined && values[key] !== null) {
      localStorage.setItem(PREFIX + key, JSON.stringify(values[key]));
    }
  }
}

/** The `data` part of a v2 backup file. */
export async function collectBackupData() {
  const library = await window.electron.library.exportBundle();
  return { library, device: readDeviceSettings() };
}

/** Wrap backup data as a file body. */
export const backupFile = (data) => ({
  version: BACKUP_VERSION,
  exportedAt: new Date().toISOString(),
  data,
});

/**
 * Restore a parsed backup file. Library data is merged (newest edit wins per
 * row; deletions are kept). Returns a short summary for the UI.
 * @param activeProfileId  target profile for v1 (upstream) backups
 */
export async function restoreBackup(file, activeProfileId) {
  const data = file?.data;
  if (!data || typeof data !== "object") throw new Error("Invalid backup data");

  if (file.version >= 2 || data.library) {
    if (file.version > BACKUP_VERSION) {
      throw new Error("This backup is from a newer version of LunchBox TV");
    }
    const result = await window.electron.library.importBundle(data.library);
    if (data.device && typeof data.device === "object") {
      writeDeviceSettings(data.device);
    }
    return result;
  }

  // v1: upstream localStorage dump
  const read = (k) => (data[k] === undefined ? null : data[k]);
  const { payload } = buildLegacyPayload(read);
  const result = await window.electron.library.call(
    "importLegacyInto",
    activeProfileId,
    payload,
  );
  writeDeviceSettings(data);
  return result;
}
