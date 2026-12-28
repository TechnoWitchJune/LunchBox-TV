// registry.db: the FMHY registry (design §6.4). Separate from library.db:
// it is derived, device-local and rebuildable from upstream at any time.
//
// Ported from fmhy-android schema/dataset.sql (GPL-3.0), trimmed to what we
// use (no critical_notes / note_links / posts yet), plus our tables:
// source_health, resolver_bindings (§6.4 "our additions") and aliases (an
// entry whose URL changed keeps its id). Timestamps are unix seconds.

"use strict";

const MIGRATIONS = [
  // 1
  `
  CREATE TABLE meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) WITHOUT ROWID;

  CREATE TABLE sections (
    id    TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    file  TEXT NOT NULL,
    ord   INTEGER NOT NULL
  ) WITHOUT ROWID;

  CREATE TABLE headings (
    id         TEXT PRIMARY KEY,
    section_id TEXT NOT NULL REFERENCES sections(id),
    parent_id  TEXT,
    level      INTEGER NOT NULL,
    title      TEXT NOT NULL,
    anchor     TEXT NOT NULL,
    ord        INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE INDEX headings_section ON headings(section_id, ord);

  -- num: stable integer key, never reused, so FTS rowids survive updates
  CREATE TABLE entries (
    num            INTEGER PRIMARY KEY AUTOINCREMENT,
    id             TEXT NOT NULL UNIQUE,
    section_id     TEXT NOT NULL REFERENCES sections(id),
    heading_id     TEXT,
    ord            INTEGER NOT NULL,
    name           TEXT NOT NULL,
    url            TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    tags           TEXT NOT NULL DEFAULT '',
    heading_path   TEXT NOT NULL DEFAULT '',
    tier           INTEGER NOT NULL DEFAULT 0,  -- 0 plain, 1 ⭐, 2 🌟
    kind           INTEGER NOT NULL DEFAULT 0,  -- 0 site, 1 🌐 index, 2 ↪ section link
    line           INTEGER NOT NULL DEFAULT 0,
    is_inline_more INTEGER NOT NULL DEFAULT 0,
    mirrors        TEXT NOT NULL DEFAULT '[]',
    extra_links    TEXT NOT NULL DEFAULT '[]',
    first_seen     INTEGER NOT NULL,
    last_changed   INTEGER NOT NULL,
    starred_at     INTEGER
  );
  CREATE INDEX entries_section ON entries(section_id, ord);
  CREATE INDEX entries_heading ON entries(heading_id, ord);

  CREATE TABLE notes (
    id         TEXT PRIMARY KEY,
    section_id TEXT NOT NULL,
    heading_id TEXT,
    ord        INTEGER NOT NULL,
    text_md    TEXT NOT NULL
  ) WITHOUT ROWID;

  -- "stay up to date" feed; rev = the upstream content we derived it from
  CREATE TABLE changes (
    id         INTEGER PRIMARY KEY,
    ts         INTEGER NOT NULL,
    kind       TEXT NOT NULL CHECK (kind IN ('added','removed','starred','unstarred','moved','renamed','url_changed','edited')),
    entry_id   TEXT NOT NULL,
    section_id TEXT NOT NULL,
    name       TEXT NOT NULL,
    url        TEXT NOT NULL,
    detail     TEXT NOT NULL DEFAULT '',
    rev        TEXT NOT NULL
  );
  CREATE INDEX changes_ts ON changes(ts DESC);
  CREATE UNIQUE INDEX changes_dedupe ON changes(rev, kind, url);

  -- parsed id → the id the entry had before its URL changed
  CREATE TABLE aliases (
    id    TEXT PRIMARY KEY,
    to_id TEXT NOT NULL
  ) WITHOUT ROWID;

  -- FMHYFilterlist (machine-readable docs/unsafe.md). A host is unsafe when
  -- it equals a domain or ends with '.' || domain.
  CREATE TABLE unsafe_domains (
    domain TEXT PRIMARY KEY,
    reason TEXT NOT NULL DEFAULT ''
  ) WITHOUT ROWID;

  CREATE TABLE source_health (
    entry_id    TEXT PRIMARY KEY,
    last_probe  INTEGER,
    status      TEXT CHECK (status IN ('ok','slow','dns_fail','http_error','cf_blocked','unsafe')),
    latency_ms  INTEGER,
    fail_streak INTEGER NOT NULL DEFAULT 0
  ) WITHOUT ROWID;

  -- the only link between Layer 1 (FMHY sites) and Layer 2 (resolvers)
  CREATE TABLE resolver_bindings (
    entry_id    TEXT NOT NULL,
    resolver_id TEXT NOT NULL,
    confidence  REAL NOT NULL DEFAULT 0,
    PRIMARY KEY (entry_id, resolver_id)
  ) WITHOUT ROWID;

  CREATE VIRTUAL TABLE fts_words USING fts5(
    name, tags, description, heading_path, url,
    content = 'entries', content_rowid = 'num',
    tokenize = 'unicode61 remove_diacritics 2',
    prefix = '2 3'
  );
  CREATE VIRTUAL TABLE fts_tri USING fts5(
    name, description,
    content = 'entries', content_rowid = 'num',
    tokenize = 'trigram'
  );
  CREATE TRIGGER entries_ai AFTER INSERT ON entries BEGIN
    INSERT INTO fts_words(rowid, name, tags, description, heading_path, url)
      VALUES (new.num, new.name, new.tags, new.description, new.heading_path, new.url);
    INSERT INTO fts_tri(rowid, name, description) VALUES (new.num, new.name, new.description);
  END;
  CREATE TRIGGER entries_ad AFTER DELETE ON entries BEGIN
    INSERT INTO fts_words(fts_words, rowid, name, tags, description, heading_path, url)
      VALUES ('delete', old.num, old.name, old.tags, old.description, old.heading_path, old.url);
    INSERT INTO fts_tri(fts_tri, rowid, name, description) VALUES ('delete', old.num, old.name, old.description);
  END;
  CREATE TRIGGER entries_au AFTER UPDATE ON entries BEGIN
    INSERT INTO fts_words(fts_words, rowid, name, tags, description, heading_path, url)
      VALUES ('delete', old.num, old.name, old.tags, old.description, old.heading_path, old.url);
    INSERT INTO fts_tri(fts_tri, rowid, name, description) VALUES ('delete', old.num, old.name, old.description);
    INSERT INTO fts_words(rowid, name, tags, description, heading_path, url)
      VALUES (new.num, new.name, new.tags, new.description, new.heading_path, new.url);
    INSERT INTO fts_tri(rowid, name, description) VALUES (new.num, new.name, new.description);
  END;
  `,
];

function migrate(db) {
  const { user_version: v } = db.prepare("PRAGMA user_version").get();
  for (let i = v; i < MIGRATIONS.length; i++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
}

function openRegistry(file) {
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(file);
  if (file !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec("PRAGMA synchronous = NORMAL");
  }
  migrate(db);
  return db;
}

module.exports = { MIGRATIONS, migrate, openRegistry };
