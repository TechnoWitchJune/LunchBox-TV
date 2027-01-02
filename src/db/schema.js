// library.db schema (design §8.1, with the deviations recorded in
// notes/phase-1.md). Migrations are append-only: never edit a shipped entry,
// add a new one. `PRAGMA user_version` holds the number applied.
//
// Conventions:
// - All timestamps are epoch milliseconds.
// - Every syncable row carries `updated_at`; every deletion of a syncable row
//   writes a tombstone (repo.js enforces both — never write these tables
//   with ad-hoc SQL).
// - media_key: 'movie:<id>' | 'tv:<id>' (a show) | 'tv:<id>:s<S>e<E>'.

"use strict";

const MIGRATIONS = [
  // 1 — initial schema
  `
  CREATE TABLE accounts (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    created    INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE profiles (
    id         TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    avatar     TEXT,                       -- sha256 of avatars/<sha>.png
    pin_hash   TEXT,                       -- NULL = no PIN; never synced
    is_kid     INTEGER NOT NULL DEFAULT 0,
    created    INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE watch_state (
    profile_id  TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    media_key   TEXT NOT NULL,
    tmdb_id     INTEGER NOT NULL,
    media_type  TEXT NOT NULL,
    season      INTEGER,
    episode     INTEGER,
    position_s  REAL NOT NULL DEFAULT 0,
    duration_s  REAL,
    progress    REAL NOT NULL DEFAULT 0,   -- 0-100 as displayed; known even when duration isn't
    completed   INTEGER NOT NULL DEFAULT 0,
    last_played INTEGER NOT NULL,
    play_count  INTEGER NOT NULL DEFAULT 0,
    in_history  INTEGER NOT NULL DEFAULT 0,
    updated_at  INTEGER NOT NULL,
    PRIMARY KEY (profile_id, media_key)
  );
  CREATE INDEX watch_recent ON watch_state(profile_id, last_played DESC);

  CREATE TABLE playlists (
    id         TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    kind       TEXT NOT NULL DEFAULT 'user',   -- 'user' | 'watchlist' | 'liked' | 'follow' | 'mute'
    created    INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE playlist_items (
    playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    media_key   TEXT NOT NULL,
    tmdb_id     INTEGER NOT NULL,
    media_type  TEXT NOT NULL,
    ord         REAL NOT NULL,
    added       INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, media_key)
  );

  CREATE TABLE profile_settings (
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    key        TEXT NOT NULL,
    value      TEXT,                       -- JSON
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (profile_id, key)
  );

  CREATE TABLE tombstones (
    entity     TEXT NOT NULL,
    entity_id  TEXT NOT NULL,
    deleted_at INTEGER NOT NULL,
    PRIMARY KEY (entity, entity_id)
  );

  -- Device-local display cache; not synced (other devices re-fetch TMDB).
  CREATE TABLE media_meta (
    media_key    TEXT PRIMARY KEY,
    tmdb_id      INTEGER NOT NULL,
    media_type   TEXT NOT NULL,
    title        TEXT,
    poster_path  TEXT,
    year         TEXT,
    vote_average REAL,
    episode_name TEXT,
    updated_at   INTEGER NOT NULL
  );

  -- Device-local flags (legacy migration done, etc.).
  CREATE TABLE meta (
    key   TEXT PRIMARY KEY,
    value TEXT
  );
  `,

  // 2 — rewatch support (notes/phase-1.md, "rewatch"): "has been watched" and
  // "where you are now" get their own clocks instead of sharing `completed`.
  //   completed_at  when `completed` last changed (set OR cleared) — the pair
  //                 merges last-change-wins, so "mark unwatched" syncs.
  //   positions     per-device resume positions (src/sync/watchPositions.js);
  //                 position_s / progress / position_at are derived from it.
  //                 '{}' on old rows: the flat fields are read as one entry.
  //   position_at   when the winning position was written.
  // Rows finished before this migration lose their stale position: they were
  // never resumable anyway.
  `
  ALTER TABLE watch_state ADD COLUMN completed_at INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE watch_state ADD COLUMN position_at  INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE watch_state ADD COLUMN positions    TEXT    NOT NULL DEFAULT '{}';
  UPDATE watch_state SET position_at = last_played;
  UPDATE watch_state
     SET completed_at = last_played, position_s = 0, progress = 0
   WHERE completed = 1;
  `,
  // 3 — "Remove from Continue Watching" (design §17.5 WP1). The title is
  // hidden from Continue Watching while dismissed_at > last_played, so
  // playing it again anywhere brings it back. Merges as max (§16.1.3).
  `
  ALTER TABLE watch_state ADD COLUMN dismissed_at INTEGER NOT NULL DEFAULT 0;
  `,
  // 4 — Generated profile pictures. With no avatar image the picture is drawn
  // from the profile's name; avatar_seed set = "keep this generated picture":
  // it's drawn from the seed, so renaming doesn't change it.
  `
  ALTER TABLE profiles ADD COLUMN avatar_seed TEXT;
  `,
  // 5 — Which generated style (src/utils/avatarStyles.js); NULL = default.
  `
  ALTER TABLE profiles ADD COLUMN avatar_style TEXT;
  `,
  // 6 — Remembered sources (Phase 4 S2a): per account and show, how each
  // source did — successes, failures (weighted: a 429 or a page that never
  // loaded counts half) and its time to a stream (ms, a moving average).
  // The best one is tried first next time. No expiry: a source is only
  // overtaken by one that does better. Plain LWW per row (§16.1).
  `
  CREATE TABLE source_cache (
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    title_key  TEXT NOT NULL,              -- 'movie:<id>' | 'tv:<id>', '|dub' for dubbed anime
    source_id  TEXT NOT NULL,
    ok         REAL NOT NULL DEFAULT 0,
    fail       REAL NOT NULL DEFAULT 0,
    ms         INTEGER,                    -- NULL: no timed success yet
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, title_key, source_id)
  );
  `,
  // 7 — The height (p) of the stream a source last gave for the show (S3):
  // a tiebreak after reliability. NULL = not known.
  `
  ALTER TABLE source_cache ADD COLUMN height INTEGER;
  `,
];

/** Bring `db` (a node:sqlite DatabaseSync) up to the latest schema. */
function migrate(db) {
  const current = db.prepare("PRAGMA user_version").get().user_version;
  if (current > MIGRATIONS.length) {
    throw new Error(
      `library.db schema v${current} is newer than this build (v${MIGRATIONS.length}) — refusing to open`,
    );
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return MIGRATIONS.length;
}

function openDatabase(file) {
  // Required lazily so the renderer bundle never sees node:sqlite.
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON");
  if (file !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = NORMAL");
  }
  migrate(db);
  return db;
}

module.exports = { MIGRATIONS, migrate, openDatabase };
