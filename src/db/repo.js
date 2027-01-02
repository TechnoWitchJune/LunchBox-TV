// library.db repository — the only code that writes library tables.
//
// Every syncable write goes through put()/remove(), which stamp updated_at
// (monotonic per process), write tombstones for deletions, and notify
// onChange listeners with a whole-row record. Phase 5's per-device log hooks
// in there; nothing else needs to know sync exists.
//
// All functions are synchronous (node:sqlite) and return plain objects.

"use strict";

const crypto = require("crypto");
const { mergeRecord } = require("../sync/merge");
const wpos = require("../sync/watchPositions");

// A gap this long between position saves starts a new viewing session, which
// re-reads what this device knows about other devices' positions.
const SESSION_GAP_MS = 5 * 60 * 1000;
// Once a title is finished, saves at or past this point are the credits
// rolling on, not a rewatch starting.
const CREDITS_PCT = 90;

const HOUSEHOLD_ID = "household";
const HISTORY_LIMIT = 100;

// Syncable entities: primary key columns + all columns, in schema order.
const ENTITIES = {
  accounts: { pk: ["id"], cols: ["id", "name", "created", "updated_at"] },
  profiles: {
    pk: ["id"],
    cols: [
      "id",
      "account_id",
      "name",
      "avatar",
      "pin_hash",
      "is_kid",
      "created",
      "avatar_seed",
      "avatar_style",
      "updated_at",
    ],
  },
  watch_state: {
    pk: ["profile_id", "media_key"],
    cols: [
      "profile_id",
      "media_key",
      "tmdb_id",
      "media_type",
      "season",
      "episode",
      "position_s",
      "duration_s",
      "progress",
      "completed",
      "completed_at",
      "last_played",
      "play_count",
      "in_history",
      "position_at",
      "positions",
      "dismissed_at",
      "updated_at",
    ],
    // NOT NULL columns added by migrations: records from devices on an
    // older version don't carry them.
    defaults: {
      completed_at: 0,
      position_at: 0,
      positions: "{}",
      dismissed_at: 0,
    },
  },
  playlists: {
    pk: ["id"],
    cols: ["id", "profile_id", "name", "kind", "created", "updated_at"],
  },
  playlist_items: {
    pk: ["playlist_id", "media_key"],
    cols: [
      "playlist_id",
      "media_key",
      "tmdb_id",
      "media_type",
      "ord",
      "added",
      "updated_at",
    ],
  },
  profile_settings: {
    pk: ["profile_id", "key"],
    cols: ["profile_id", "key", "value", "updated_at"],
  },
  source_cache: {
    pk: ["account_id", "title_key", "source_id"],
    cols: [
      "account_id",
      "title_key",
      "source_id",
      "ok",
      "fail",
      "ms",
      "height",
      "updated_at",
    ],
    defaults: { ok: 0, fail: 0 },
  },
};

const plain = (row) => (row ? { ...row } : null);
const newId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
const watchlistIdFor = (profileId) => `wl_${profileId}`;
// "Liked" (user request 2026-12-26): a built-in playlist like Watch Later,
// with a deterministic id so devices merge it. Membership IS the profile's
// "liked" rating (§16.2); see src/utils/ratings.js.
const likedIdFor = (profileId) => `liked_${profileId}`;
// Follows (§16.3), hidden lists: "Notify me" titles (unreleased when added)
// and liked series muted for new-episode news. An item's `added` is when it
// was followed: only what airs / releases after that is news.
const followIdFor = (profileId) => `follow_${profileId}`;
const muteIdFor = (profileId) => `mute_${profileId}`;
const SYSTEM_KINDS = new Set(["watchlist", "liked", "follow", "mute"]);

function createRepo(db, { now = Date.now } = {}) {
  const stmtCache = new Map();
  const stmt = (sql) => {
    let s = stmtCache.get(sql);
    if (!s) stmtCache.set(sql, (s = db.prepare(sql)));
    return s;
  };
  const all = (sql, ...p) =>
    stmt(sql)
      .all(...p)
      .map(plain);
  const get = (sql, ...p) => plain(stmt(sql).get(...p));
  const run = (sql, ...p) => stmt(sql).run(...p);

  // Monotonic: two writes in the same millisecond still order, and a
  // re-add immediately after a delete is strictly newer than its tombstone.
  let lastTs = 0;
  const stamp = () => (lastTs = Math.max(now(), lastTs + 1));

  const listeners = new Set();
  const emit = (change) => {
    for (const fn of listeners) {
      try {
        fn(change);
      } catch {
        /* a listener must never break a write */
      }
    }
  };

  let txDepth = 0;
  function tx(fn) {
    if (txDepth > 0) return fn();
    db.exec("BEGIN IMMEDIATE");
    txDepth++;
    try {
      const out = fn();
      db.exec("COMMIT");
      return out;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    } finally {
      txDepth--;
    }
  }

  const idOf = (entity, row) =>
    ENTITIES[entity].pk.map((c) => row[c]).join("|");

  /** Insert or fully replace a row. Returns the stored row. */
  function put(entity, row) {
    const def = ENTITIES[entity];
    const ts = stamp();
    const full = { ...row, updated_at: ts };
    for (const c of def.cols) if (full[c] === undefined) full[c] = null;
    const nonPk = def.cols.filter((c) => !def.pk.includes(c));
    run(
      `INSERT INTO ${entity} (${def.cols.join(",")}) VALUES (${def.cols.map(() => "?").join(",")})
       ON CONFLICT(${def.pk.join(",")}) DO UPDATE SET ${nonPk.map((c) => `${c}=excluded.${c}`).join(",")}`,
      ...def.cols.map((c) => full[c]),
    );
    const data = {};
    for (const c of def.cols) if (c !== "updated_at") data[c] = full[c];
    emit({ op: "upsert", entity, id: idOf(entity, full), ts, data });
    return full;
  }

  /** Delete a row by primary key values and write its tombstone. */
  function remove(entity, pkValues) {
    const def = ENTITIES[entity];
    const ts = stamp();
    const id = pkValues.join("|");
    run(
      `DELETE FROM ${entity} WHERE ${def.pk.map((c) => `${c}=?`).join(" AND ")}`,
      ...pkValues,
    );
    run(
      `INSERT INTO tombstones (entity, entity_id, deleted_at) VALUES (?,?,?)
       ON CONFLICT(entity, entity_id) DO UPDATE SET deleted_at=max(deleted_at, excluded.deleted_at)`,
      entity,
      id,
      ts,
    );
    emit({ op: "delete", entity, id, ts });
  }

  // ── Accounts & profiles ────────────────────────────────────────────────

  function ensureHousehold() {
    const existing = get("SELECT * FROM accounts WHERE id=?", HOUSEHOLD_ID);
    if (existing) return existing;
    const t = now();
    return put("accounts", { id: HOUSEHOLD_ID, name: "Household", created: t });
  }

  const listProfiles = () =>
    all("SELECT * FROM profiles ORDER BY created, id").map(publicProfile);

  const getProfileRow = (id) => get("SELECT * FROM profiles WHERE id=?", id);

  function publicProfile(p) {
    if (!p) return null;
    const { pin_hash, ...rest } = p;
    return { ...rest, has_pin: !!pin_hash };
  }

  const cleanSeed = (s) =>
    s == null || !String(s).trim() ? null : String(s).trim().slice(0, 40);
  const cleanStyle = (s) =>
    typeof s === "string" && /^[a-z0-9-]{1,40}$/.test(s) ? s : null;

  function createProfile({
    name,
    is_kid = 0,
    avatar = null,
    avatar_seed = null,
    avatar_style = null,
    id,
  } = {}) {
    const clean = String(name ?? "").trim();
    if (!clean) throw new Error("Profile name is required");
    return tx(() => {
      ensureHousehold();
      const p = put("profiles", {
        id: id || newId("p"),
        account_id: HOUSEHOLD_ID,
        name: clean.slice(0, 40),
        avatar,
        pin_hash: null,
        is_kid: is_kid ? 1 : 0,
        created: now(),
        avatar_seed: cleanSeed(avatar_seed),
        avatar_style: cleanStyle(avatar_style),
      });
      ensureWatchlist(p.id);
      ensureLiked(p.id);
      ensureFollow(p.id);
      ensureMute(p.id);
      return publicProfile(p);
    });
  }

  function updateProfile(id, patch) {
    const cur = getProfileRow(id);
    if (!cur) throw new Error("No such profile");
    const next = { ...cur };
    if (patch.name !== undefined) {
      const clean = String(patch.name).trim();
      if (!clean) throw new Error("Profile name is required");
      next.name = clean.slice(0, 40);
    }
    if (patch.is_kid !== undefined) next.is_kid = patch.is_kid ? 1 : 0;
    if (patch.avatar !== undefined) next.avatar = patch.avatar;
    if (patch.avatar_seed !== undefined)
      next.avatar_seed = cleanSeed(patch.avatar_seed);
    if (patch.avatar_style !== undefined)
      next.avatar_style = cleanStyle(patch.avatar_style);
    if (patch.pin_hash !== undefined) next.pin_hash = patch.pin_hash;
    return publicProfile(put("profiles", next));
  }

  function deleteProfile(id) {
    return tx(() => {
      // Children cascade locally. Tombstone them too so a peer that still
      // has them doesn't resurrect orphaned rows on replay.
      for (const r of all(
        "SELECT media_key FROM watch_state WHERE profile_id=?",
        id,
      ))
        remove("watch_state", [id, r.media_key]);
      for (const pl of all("SELECT id FROM playlists WHERE profile_id=?", id))
        dropPlaylist(pl.id);
      for (const s of all(
        "SELECT key FROM profile_settings WHERE profile_id=?",
        id,
      ))
        remove("profile_settings", [id, s.key]);
      remove("profiles", [id]);
    });
  }

  const getPinHash = (id) => getProfileRow(id)?.pin_hash ?? null;

  // ── Watch state ────────────────────────────────────────────────────────

  const getWatch = (profileId, mediaKey) =>
    get(
      "SELECT * FROM watch_state WHERE profile_id=? AND media_key=?",
      profileId,
      mediaKey,
    );

  /** Base row for a media item that has no watch_state yet. */
  function watchBase(profileId, info) {
    return {
      profile_id: profileId,
      media_key: info.media_key,
      tmdb_id: info.tmdb_id,
      media_type: info.media_type,
      season: info.season ?? null,
      episode: info.episode ?? null,
      position_s: 0,
      duration_s: null,
      progress: 0,
      completed: 0,
      completed_at: 0,
      last_played: now(),
      play_count: 0,
      in_history: 0,
      position_at: 0,
      positions: "{}",
      dismissed_at: 0,
    };
  }

  // ── Positions (see src/sync/watchPositions.js) ─────────────────────────
  const sessions = new Map(); // "<profile>|<media_key>" → { b, last }

  /** Write this device's position entry into `row` and re-derive. */
  function setPosition(row, { pos, pct, fin = 0, at }) {
    const dev = deviceId();
    const map = wpos.positionsOf(row, dev);
    const k = `${row.profile_id}|${row.media_key}`;
    let s = sessions.get(k);
    if (!s || at - s.last > SESSION_GAP_MS) {
      // What this device knows never shrinks, or a pruned position that
      // replays in later could win again.
      const knew = Math.max(map[dev]?.b ?? 0, wpos.knowledgeOf(map, dev));
      s = { b: knew };
    }
    s.last = at;
    if (fin) sessions.delete(k);
    else sessions.set(k, s);
    map[dev] = { pos, pct, at, b: s.b, fin: fin ? 1 : 0 };
    const pruned = wpos.prunePositions(map);
    Object.assign(row, wpos.derivePosition(pruned));
    row.positions = wpos.serializePositions(pruned);
  }

  /** Finished, and no rewatch position written since. */
  const isFinished = (row) =>
    !!row.completed && !(row.position_at > row.completed_at);

  function updateWatch(profileId, info, mutate) {
    return tx(() => {
      const cur = getWatch(profileId, info.media_key);
      const row = cur ? { ...cur } : watchBase(profileId, info);
      if (mutate(row, !!cur) === false) return cur;
      return put("watch_state", row);
    });
  }

  /** Playback started (upstream addHistory). */
  function recordPlay(profileId, info, { history = true } = {}) {
    return updateWatch(profileId, info, (row) => {
      row.last_played = now();
      if (history) row.in_history = 1;
    });
  }

  /**
   * Save playback position. `progress` is 0-100 as displayed; position_s and
   * duration_s are optional (unknown for manual "mark 50%" and legacy data).
   */
  function saveProgress(profileId, info, { progress, position_s, duration_s }) {
    return updateWatch(profileId, info, (row, existed) => {
      const pct = clampPct(progress);
      const same =
        existed &&
        row.progress === pct &&
        (position_s === undefined || row.position_s === position_s);
      if (same) return false;
      // Credits after finishing aren't a rewatch.
      if (existed && isFinished(row) && pct >= CREDITS_PCT) return false;
      if (duration_s) row.duration_s = duration_s;
      let pos;
      if (position_s !== undefined) pos = Math.max(0, position_s);
      else if (row.duration_s) pos = (pct / 100) * row.duration_s;
      else pos = pct === 0 ? 0 : row.position_s;
      const t = now();
      setPosition(row, { pos, pct, at: t });
      row.last_played = t;
    });
  }

  /**
   * Mark finished (playback reached the end, or "mark watched" for something
   * seen elsewhere) or not. Finishing resets the resume position and counts a
   * play; finishing a rewatch counts another. Unmarking keeps the position.
   */
  /** @param opts.history  also put it in the history (marking watched) */
  function setCompleted(profileId, info, completed, { history = false } = {}) {
    return updateWatch(profileId, info, (row, existed) => {
      const t = now();
      if (completed) {
        const finished = existed && isFinished(row);
        if (finished && (!history || row.in_history)) return false;
        if (!finished) {
          row.play_count += 1;
          row.completed = 1;
          row.completed_at = t;
          setPosition(row, { pos: 0, pct: 0, fin: 1, at: t });
        }
        if (history) {
          row.in_history = 1;
          row.last_played = t;
        }
      } else {
        if (!existed || !row.completed) return false;
        row.completed = 0;
        row.completed_at = t;
      }
    });
  }

  /** setCompleted for many items at once (a season, a whole show). */
  function setCompletedMany(profileId, infos, completed, opts = {}) {
    return tx(() =>
      infos.map((info) => setCompleted(profileId, info, completed, opts)),
    );
  }

  /**
   * "Remove from Continue Watching": hide these rows from the row until
   * they're played again. Progress and watched state are untouched.
   * `undo` clears the mark again (the undo toast).
   */
  function dismissFromContinue(profileId, mediaKeys, undo = false) {
    const t = undo ? 0 : now();
    return tx(() =>
      mediaKeys
        .map((k) => getWatch(profileId, k))
        .filter(Boolean)
        .map((cur) => put("watch_state", { ...cur, dismissed_at: t })),
    );
  }

  function removeFromHistory(profileId, mediaKey) {
    const cur = getWatch(profileId, mediaKey);
    if (!cur || !cur.in_history) return cur;
    return put("watch_state", { ...cur, in_history: 0 });
  }

  /** Undo for removeFromHistory. */
  function restoreToHistory(profileId, mediaKey) {
    const cur = getWatch(profileId, mediaKey);
    if (!cur || cur.in_history) return cur;
    return put("watch_state", { ...cur, in_history: 1 });
  }

  /** Settings → "Clear watch data": all progress, watched and history. */
  function clearWatchData(profileId) {
    return tx(() => {
      for (const r of all(
        "SELECT media_key FROM watch_state WHERE profile_id=?",
        profileId,
      ))
        remove("watch_state", [profileId, r.media_key]);
    });
  }

  const listWatch = (profileId) =>
    all("SELECT * FROM watch_state WHERE profile_id=?", profileId);

  const listHistory = (profileId, limit = HISTORY_LIMIT) =>
    all(
      `SELECT * FROM watch_state WHERE profile_id=? AND in_history=1
       ORDER BY last_played DESC LIMIT ?`,
      profileId,
      limit,
    );

  // ── Playlists ──────────────────────────────────────────────────────────

  function ensureWatchlist(profileId) {
    const id = watchlistIdFor(profileId);
    const existing = get("SELECT * FROM playlists WHERE id=?", id);
    if (existing) return existing;
    return put("playlists", {
      id,
      profile_id: profileId,
      name: "Watch Later",
      kind: "watchlist",
      created: now(),
    });
  }

  function ensureLiked(profileId) {
    const id = likedIdFor(profileId);
    const existing = get("SELECT * FROM playlists WHERE id=?", id);
    if (existing) return existing;
    return put("playlists", {
      id,
      profile_id: profileId,
      name: "Liked",
      kind: "liked",
      created: now(),
    });
  }

  function ensureSystem(id, profileId, kind, name) {
    const existing = get("SELECT * FROM playlists WHERE id=?", id);
    if (existing) return existing;
    return put("playlists", {
      id,
      profile_id: profileId,
      name,
      kind,
      created: now(),
    });
  }
  const ensureFollow = (profileId) =>
    ensureSystem(followIdFor(profileId), profileId, "follow", "Notify me");
  const ensureMute = (profileId) =>
    ensureSystem(muteIdFor(profileId), profileId, "mute", "Muted");

  const listPlaylists = (profileId) =>
    all(
      `SELECT p.*, (SELECT count(*) FROM playlist_items i WHERE i.playlist_id=p.id) AS item_count
       FROM playlists p WHERE profile_id=?
       ORDER BY (kind='watchlist') DESC, (kind='liked') DESC, created, id`,
      profileId,
    );

  function createPlaylist(profileId, name) {
    const clean = String(name ?? "").trim();
    if (!clean) throw new Error("Playlist name is required");
    return put("playlists", {
      id: newId("pl"),
      profile_id: profileId,
      name: clean.slice(0, 80),
      kind: "user",
      created: now(),
    });
  }

  function renamePlaylist(id, name) {
    const cur = get("SELECT * FROM playlists WHERE id=?", id);
    if (!cur) throw new Error("No such playlist");
    if (SYSTEM_KINDS.has(cur.kind))
      throw new Error(`The ${cur.kind} list can't be renamed`);
    const clean = String(name ?? "").trim();
    if (!clean) throw new Error("Playlist name is required");
    return put("playlists", { ...cur, name: clean.slice(0, 80) });
  }

  function deletePlaylist(id) {
    const cur = get("SELECT * FROM playlists WHERE id=?", id);
    if (!cur) return;
    if (SYSTEM_KINDS.has(cur.kind)) {
      throw new Error(`The ${cur.kind} list can't be deleted`);
    }
    dropPlaylist(id);
  }

  /** Unguarded: also used when a profile (and its watchlist) is deleted. */
  function dropPlaylist(id) {
    return tx(() => {
      for (const it of all(
        "SELECT media_key FROM playlist_items WHERE playlist_id=?",
        id,
      ))
        remove("playlist_items", [id, it.media_key]);
      remove("playlists", [id]);
    });
  }

  const listItems = (playlistId) =>
    all(
      "SELECT * FROM playlist_items WHERE playlist_id=? ORDER BY ord, added, media_key",
      playlistId,
    );

  function addItem(playlistId, info) {
    return tx(() => {
      const existing = get(
        "SELECT * FROM playlist_items WHERE playlist_id=? AND media_key=?",
        playlistId,
        info.media_key,
      );
      if (existing) return existing;
      const max = get(
        "SELECT max(ord) AS m FROM playlist_items WHERE playlist_id=?",
        playlistId,
      ).m;
      return put("playlist_items", {
        playlist_id: playlistId,
        media_key: info.media_key,
        tmdb_id: info.tmdb_id,
        media_type: info.media_type,
        ord: max == null ? 1 : Math.floor(max) + 1,
        added: now(),
      });
    });
  }

  function removeItem(playlistId, mediaKey) {
    remove("playlist_items", [playlistId, mediaKey]);
  }

  /**
   * Apply a full new order (array of media_keys). Only rows whose position
   * actually changed are rewritten, so a single drag is a single write
   * (fractional ord between neighbours) and syncs as one record.
   */
  function reorderItems(playlistId, orderedKeys) {
    return tx(() => {
      const items = listItems(playlistId);
      const byKey = new Map(items.map((i) => [i.media_key, i]));
      const target = orderedKeys.filter((k) => byKey.has(k));
      // Keep items missing from the new order at the end, in current order.
      for (const i of items)
        if (!target.includes(i.media_key)) target.push(i.media_key);

      // Longest run of items already in increasing ord stays put; everything
      // else is re-slotted between its new neighbours.
      const keep = longestIncreasingByOrd(target.map((k) => byKey.get(k)));
      const ords = target.map((k, idx) =>
        keep.has(idx) ? byKey.get(k).ord : null,
      );
      for (let idx = 0; idx < target.length; idx++) {
        if (ords[idx] !== null) continue;
        const prev = idx > 0 ? ords[idx - 1] : null;
        let nextIdx = idx + 1;
        while (nextIdx < target.length && ords[nextIdx] === null) nextIdx++;
        const next = nextIdx < target.length ? ords[nextIdx] : null;
        const gapCount = nextIdx - idx + 1;
        let ord;
        if (prev === null && next === null) ord = idx + 1;
        else if (prev === null) ord = next - (nextIdx - idx);
        else if (next === null) ord = prev + 1;
        else ord = prev + (next - prev) / gapCount;
        ords[idx] = ord;
        put("playlist_items", { ...byKey.get(target[idx]), ord });
      }
      return listItems(playlistId);
    });
  }

  // ── Profile settings ───────────────────────────────────────────────────

  function getSettings(profileId) {
    const out = {};
    for (const r of all(
      "SELECT key, value FROM profile_settings WHERE profile_id=?",
      profileId,
    )) {
      try {
        out[r.key] = r.value == null ? null : JSON.parse(r.value);
      } catch {
        /* skip corrupt value */
      }
    }
    return out;
  }

  function setSetting(profileId, key, value) {
    const json = value === undefined ? null : JSON.stringify(value);
    const cur = get(
      "SELECT value FROM profile_settings WHERE profile_id=? AND key=?",
      profileId,
      key,
    );
    if (cur && cur.value === json) return;
    put("profile_settings", { profile_id: profileId, key, value: json });
  }

  // ── Remembered sources (Phase 4 S2a) ─────────────────────────────────
  // Per household and show: how each source did. The renderer does the
  // scoring (src/utils/sourceCache.js) and keeps a copy in memory; these
  // store and list the rows.

  const SOURCE_KEY_RE = /^(movie|tv):\d+(\|dub)?$/;
  const SOURCE_ID_RE = /^[a-z0-9_-]{1,40}$/i;
  const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);

  const listSourceStats = () =>
    all(
      "SELECT title_key, source_id, ok, fail, ms, height FROM source_cache WHERE account_id=?",
      HOUSEHOLD_ID,
    );

  /**
   * Store `titleKey`'s stats for the sources given (others are untouched).
   * @param {string} titleKey
   * @param {Record<string, {ok:number, fail:number, ms:number|null}>} stats
   */
  function saveSourceStats(titleKey, stats) {
    if (!SOURCE_KEY_RE.test(String(titleKey))) return 0;
    let n = 0;
    tx(() => {
      ensureHousehold();
      for (const [id, s] of Object.entries(stats || {})) {
        if (!SOURCE_ID_RE.test(id) || !s) continue;
        const ms =
          Number.isFinite(Number(s.ms)) && s.ms != null
            ? Math.round(s.ms)
            : null;
        const cur = get(
          "SELECT ok, fail, ms, height FROM source_cache WHERE account_id=? AND title_key=? AND source_id=?",
          HOUSEHOLD_ID,
          titleKey,
          id,
        );
        const height =
          Number(s.height) > 0 ? Math.min(Math.round(s.height), 10000) : null;
        const row = { ok: num(s.ok), fail: num(s.fail), ms, height };
        if (
          cur &&
          cur.ok === row.ok &&
          cur.fail === row.fail &&
          cur.ms === row.ms &&
          cur.height === row.height
        )
          continue;
        put("source_cache", {
          account_id: HOUSEHOLD_ID,
          title_key: titleKey,
          source_id: id,
          ...row,
        });
        n++;
      }
    });
    return n;
  }

  /** Forget every remembered source (Settings › Player). */
  function forgetSourceStats() {
    return tx(() => {
      const rows = all(
        "SELECT title_key, source_id FROM source_cache WHERE account_id=?",
        HOUSEHOLD_ID,
      );
      for (const r of rows)
        remove("source_cache", [HOUSEHOLD_ID, r.title_key, r.source_id]);
      return rows.length;
    });
  }

  // ── Media display cache (device-local, not synced) ─────────────────────

  function upsertMeta(entries) {
    tx(() => {
      for (const e of entries) {
        if (!e || !e.media_key) continue;
        const cur = get(
          "SELECT * FROM media_meta WHERE media_key=?",
          e.media_key,
        );
        const next = {
          media_key: e.media_key,
          tmdb_id: e.tmdb_id,
          media_type: e.media_type,
          title: e.title ?? cur?.title ?? null,
          poster_path:
            e.poster_path !== undefined
              ? e.poster_path
              : (cur?.poster_path ?? null),
          year: e.year ?? cur?.year ?? null,
          vote_average: e.vote_average ?? cur?.vote_average ?? null,
          episode_name: e.episode_name ?? cur?.episode_name ?? null,
        };
        if (
          cur &&
          [
            "title",
            "poster_path",
            "year",
            "vote_average",
            "episode_name",
          ].every((k) => cur[k] === next[k])
        )
          continue;
        run(
          `INSERT INTO media_meta (media_key, tmdb_id, media_type, title, poster_path, year, vote_average, episode_name, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?)
           ON CONFLICT(media_key) DO UPDATE SET tmdb_id=excluded.tmdb_id, media_type=excluded.media_type,
             title=excluded.title, poster_path=excluded.poster_path, year=excluded.year,
             vote_average=excluded.vote_average, episode_name=excluded.episode_name, updated_at=excluded.updated_at`,
          next.media_key,
          next.tmdb_id,
          next.media_type,
          next.title,
          next.poster_path,
          next.year,
          next.vote_average,
          next.episode_name,
          now(),
        );
      }
    });
  }

  /** Display metadata for every media_key a profile references. */
  const metaForProfile = (profileId) =>
    all(
      `SELECT m.* FROM media_meta m WHERE m.media_key IN (
         SELECT media_key FROM watch_state WHERE profile_id=?1
         UNION SELECT i.media_key FROM playlist_items i
           JOIN playlists p ON p.id=i.playlist_id WHERE p.profile_id=?1
         UNION SELECT 'tv:' || tmdb_id FROM watch_state WHERE profile_id=?1 AND media_type='tv'
       )`,
      profileId,
    );

  // ── Local flags ────────────────────────────────────────────────────────

  const getFlag = (key) =>
    get("SELECT value FROM meta WHERE key=?", key)?.value ?? null;
  const setFlag = (key, value) =>
    run(
      "INSERT INTO meta (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      key,
      value == null ? null : String(value),
    );

  // ── One-time import of upstream localStorage data (§8.2) ───────────────

  /**
   * Create a profile from a normalised legacy payload (built by the renderer,
   * see store/legacyImport.js). Runs at most once per database.
   * Returns the new profile, or null if the import already happened.
   */
  function legacyWatchFields(w) {
    const lp = Number.isFinite(w.last_played) ? w.last_played : 0;
    return {
      progress: w.completed ? 0 : clampPct(w.progress ?? 0),
      completed: w.completed ? 1 : 0,
      completed_at: w.completed ? lp : 0,
      play_count: w.completed ? 1 : 0,
      in_history: w.in_history ? 1 : 0,
      last_played: lp,
      position_at: lp,
    };
  }

  function importLegacy(payload) {
    return tx(() => {
      if (getFlag("legacy_migrated")) return null;
      const profile = createProfile({ name: payload.name || "Me" });
      for (const w of payload.watch || []) {
        put("watch_state", {
          ...watchBase(profile.id, w),
          ...legacyWatchFields(w),
        });
      }
      const wl = watchlistIdFor(profile.id);
      (payload.watchlist || []).forEach((it, idx) => {
        put("playlist_items", {
          playlist_id: wl,
          media_key: it.media_key,
          tmdb_id: it.tmdb_id,
          media_type: it.media_type,
          ord: idx + 1,
          added: now(),
        });
      });
      for (const [k, v] of Object.entries(payload.settings || {})) {
        setSetting(profile.id, k, v);
      }
      upsertMeta(payload.meta || []);
      setFlag("legacy_migrated", String(now()));
      setFlag("last_profile", profile.id);
      return profile;
    });
  }

  // ── Export / import bundles (§8.3 "Phase 1-4: export/import") ──────────
  //
  // A bundle is the library as whole-row change records — the same shape
  // onChange emits and Phase 5's logs will carry — so import is an offline
  // replay through sync/merge.js: LWW on (ts, dev), tombstones, per-field
  // watch_state rules. Importing the same bundle twice is a no-op.
  // pin_hash never leaves the device (§16.1.4).

  function deviceId() {
    let id = getFlag("device_id");
    if (!id) {
      id = crypto.randomBytes(4).toString("hex").toUpperCase();
      setFlag("device_id", id);
    }
    return id;
  }

  // Parents before children, so foreign keys hold during import.
  const ENTITY_ORDER = [
    "accounts",
    "profiles",
    "playlists",
    "playlist_items",
    "watch_state",
    "profile_settings",
    "source_cache",
  ];

  function exportBundle() {
    const dev = deviceId();
    let seq = 0;
    const records = [];
    for (const entity of ENTITY_ORDER) {
      const def = ENTITIES[entity];
      for (const row of all(`SELECT * FROM ${entity}`)) {
        const data = {};
        for (const c of def.cols) if (c !== "updated_at") data[c] = row[c];
        if (entity === "profiles") data.pin_hash = null;
        records.push({
          v: 1,
          op: "upsert",
          entity,
          id: idOf(entity, row),
          ts: row.updated_at,
          dev,
          seq: seq++,
          data,
        });
      }
    }
    for (const t of all("SELECT * FROM tombstones ORDER BY deleted_at")) {
      records.push({
        v: 1,
        op: "delete",
        entity: t.entity,
        id: t.entity_id,
        ts: t.deleted_at,
        dev,
        seq: seq++,
      });
    }
    return {
      format: "lunchbox-tv-library",
      version: 1,
      exported_at: now(),
      device: dev,
      records,
      meta: all("SELECT * FROM media_meta"),
    };
  }

  const pkWhere = (entity) =>
    ENTITIES[entity].pk.map((c) => `${c}=?`).join(" AND ");

  /** Apply one replayed record with its own timestamp (no re-stamping). */
  function applyRecord(rec, { now: nowMs = now() } = {}) {
    const def = rec && ENTITIES[rec.entity];
    if (!def) return { action: "reject", reason: "unknown-entity" };
    const pkVals = String(rec.id).split("|");
    if (pkVals.length !== def.pk.length) {
      return { action: "reject", reason: "bad-id" };
    }
    const cur = get(
      `SELECT * FROM ${rec.entity} WHERE ${pkWhere(rec.entity)}`,
      ...pkVals,
    );
    const tomb = get(
      "SELECT deleted_at FROM tombstones WHERE entity=? AND entity_id=?",
      rec.entity,
      rec.id,
    );
    // Rows don't record which device wrote them; treat them as ours.
    const localDev = deviceId();
    const row = cur
      ? {
          ts: cur.updated_at,
          dev: localDev,
          data: Object.fromEntries(
            def.cols.filter((c) => c !== "updated_at").map((c) => [c, cur[c]]),
          ),
        }
      : null;
    const tombstone = tomb ? { ts: tomb.deleted_at, dev: localDev } : null;
    let result = mergeRecord(rec, { row, tombstone }, { now: nowMs });

    // Same version, same content (e.g. re-importing a bundle whose rows came
    // from another device): nothing to do.
    if (
      result.action === "upsert" &&
      row &&
      result.row.ts === row.ts &&
      def.cols.every(
        (c) =>
          c === "updated_at" ||
          (c === "pin_hash" && rec.entity === "profiles") ||
          (result.row.data[c] ?? null) === (row.data[c] ?? null),
      )
    ) {
      result = { action: "skip", reason: "duplicate" };
    }
    if (
      (result.action === "delete" || result.action === "tombstone") &&
      tomb &&
      tomb.deleted_at >= result.tombstone.ts &&
      !cur
    ) {
      result = { action: "skip", reason: "duplicate" };
    }

    const writeTomb = (t) =>
      run(
        `INSERT INTO tombstones (entity, entity_id, deleted_at) VALUES (?,?,?)
         ON CONFLICT(entity, entity_id) DO UPDATE SET deleted_at=max(deleted_at, excluded.deleted_at)`,
        rec.entity,
        rec.id,
        t.ts,
      );

    if (result.action === "upsert") {
      const data = { ...result.row.data };
      // Primary key must match the envelope id.
      def.pk.forEach((c, i) => {
        if (String(data[c]) !== pkVals[i]) data[c] = pkVals[i];
      });
      if (rec.entity === "profiles") {
        data.pin_hash = cur?.pin_hash ?? null; // PINs are device-local
      }
      const cols = def.cols;
      const values = cols.map((c) =>
        c === "updated_at"
          ? result.row.ts
          : (data[c] ?? def.defaults?.[c] ?? null),
      );
      const nonPk = cols.filter((c) => !def.pk.includes(c));
      run(
        `INSERT INTO ${rec.entity} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})
         ON CONFLICT(${def.pk.join(",")}) DO UPDATE SET ${nonPk.map((c) => `${c}=excluded.${c}`).join(",")}`,
        ...values,
      );
    } else if (result.action === "delete") {
      run(`DELETE FROM ${rec.entity} WHERE ${pkWhere(rec.entity)}`, ...pkVals);
      writeTomb(result.tombstone);
    } else if (result.action === "tombstone") {
      writeTomb(result.tombstone);
    }
    if (Number.isFinite(rec.ts)) lastTs = Math.max(lastTs, rec.ts);
    return result;
  }

  /** A profile nobody has used: safe to replace with imported ones. */
  function isPristine(profileId) {
    const p = getProfileRow(profileId);
    if (!p || p.avatar || p.pin_hash) return false;
    const n = (sql) => get(sql, profileId).n;
    return (
      n("SELECT count(*) AS n FROM watch_state WHERE profile_id=?") === 0 &&
      n(
        "SELECT count(*) AS n FROM playlist_items i JOIN playlists p ON p.id=i.playlist_id WHERE p.profile_id=?",
      ) === 0 &&
      n(
        "SELECT count(*) AS n FROM playlists WHERE profile_id=? AND kind='user'",
      ) === 0 &&
      n("SELECT count(*) AS n FROM profile_settings WHERE profile_id=?") === 0
    );
  }

  /**
   * Merge a bundle into this library. Pristine local profiles (e.g. the
   * empty "Me" a fresh install creates) are replaced when the bundle brings
   * profiles of its own, so a reinstall + import doesn't leave a stray.
   */
  function importBundle(bundle, { now: nowMs = now() } = {}) {
    if (!bundle || bundle.format !== "lunchbox-tv-library") {
      throw new Error("Not a LunchBox TV library export");
    }
    if (!Number.isInteger(bundle.version) || bundle.version > 1) {
      throw new Error("This export is from a newer version of LunchBox TV");
    }
    const records = Array.isArray(bundle.records) ? bundle.records : [];
    const order = (e) => {
      const i = ENTITY_ORDER.indexOf(e);
      return i === -1 ? ENTITY_ORDER.length : i;
    };
    // Upserts parent-first; deletes last (children-first) so cascades and
    // foreign keys never trip mid-import.
    const sorted = [...records].sort((a, b) => {
      const da = a?.op === "delete" ? 1 : 0;
      const dbb = b?.op === "delete" ? 1 : 0;
      if (da !== dbb) return da - dbb;
      const oa = order(a?.entity);
      const ob = order(b?.entity);
      return da ? ob - oa : oa - ob;
    });

    return tx(() => {
      const importedProfiles = new Set(
        records
          .filter((r) => r?.entity === "profiles" && r.op === "upsert")
          .map((r) => r.id),
      );
      const replaced = [];
      if (importedProfiles.size) {
        for (const p of listProfiles()) {
          if (!importedProfiles.has(p.id) && isPristine(p.id)) {
            deleteProfile(p.id);
            replaced.push(p.id);
          }
        }
      }

      const counts = { applied: 0, skipped: 0, rejected: 0 };
      const reasons = {};
      for (const rec of sorted) {
        let r;
        try {
          r = applyRecord(rec, { now: nowMs });
        } catch (e) {
          r = { action: "reject", reason: e.code || "constraint" };
        }
        if (r.action === "skip") counts.skipped++;
        else if (r.action === "reject") counts.rejected++;
        else counts.applied++;
        if (r.reason) reasons[r.reason] = (reasons[r.reason] || 0) + 1;
      }
      upsertMeta(Array.isArray(bundle.meta) ? bundle.meta : []);
      return { ...counts, reasons, replaced };
    });
  }

  /**
   * Upstream-format (v1 localStorage) backup → records for an existing
   * profile, then merged like a bundle. Timestamped `ts` so they lose to
   * anything newer already in the library.
   */
  function importLegacyInto(profileId, payload, ts = now()) {
    if (!getProfileRow(profileId)) throw new Error("No such profile");
    const records = [];
    let seq = 0;
    const env = (entity, id, data) => ({
      v: 1,
      op: "upsert",
      entity,
      id,
      ts,
      dev: "legacy-backup",
      seq: seq++,
      data,
    });
    for (const w of payload.watch || []) {
      records.push(
        env("watch_state", `${profileId}|${w.media_key}`, {
          ...watchBase(profileId, w),
          ...legacyWatchFields(w),
        }),
      );
    }
    const wl = ensureWatchlist(profileId).id;
    const baseOrd =
      (get("SELECT max(ord) AS m FROM playlist_items WHERE playlist_id=?", wl)
        .m ?? 0) + 1;
    (payload.watchlist || []).forEach((it, idx) => {
      if (
        get(
          "SELECT 1 AS x FROM playlist_items WHERE playlist_id=? AND media_key=?",
          wl,
          it.media_key,
        )
      )
        return;
      records.push(
        env("playlist_items", `${wl}|${it.media_key}`, {
          playlist_id: wl,
          media_key: it.media_key,
          tmdb_id: it.tmdb_id,
          media_type: it.media_type,
          ord: baseOrd + idx,
          added: ts,
        }),
      );
    });
    for (const [k, v] of Object.entries(payload.settings || {})) {
      records.push(
        env("profile_settings", `${profileId}|${k}`, {
          profile_id: profileId,
          key: k,
          value: JSON.stringify(v),
        }),
      );
    }
    return importBundle(
      {
        format: "lunchbox-tv-library",
        version: 1,
        records,
        meta: payload.meta || [],
      },
      { now: ts },
    );
  }

  // ── Snapshot for renderer hydration ────────────────────────────────────

  function snapshot(profileId) {
    const profile = publicProfile(getProfileRow(profileId));
    if (!profile) return null;
    ensureWatchlist(profileId);
    ensureLiked(profileId);
    ensureFollow(profileId);
    ensureMute(profileId);
    const playlists = listPlaylists(profileId);
    const items = {};
    for (const pl of playlists) items[pl.id] = listItems(pl.id);
    return {
      profile,
      watch: listWatch(profileId),
      playlists,
      items,
      settings: getSettings(profileId),
      meta: metaForProfile(profileId),
    };
  }

  return {
    tx,
    onChange: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    // profiles
    ensureHousehold,
    listProfiles,
    createProfile,
    updateProfile,
    deleteProfile,
    getPinHash,
    // watch state
    getWatch,
    recordPlay,
    saveProgress,
    setCompleted,
    setCompletedMany,
    dismissFromContinue,
    removeFromHistory,
    restoreToHistory,
    clearWatchData,
    listWatch,
    listHistory,
    // playlists
    watchlistIdFor,
    ensureWatchlist,
    likedIdFor,
    ensureLiked,
    followIdFor,
    muteIdFor,
    ensureFollow,
    ensureMute,
    listPlaylists,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    listItems,
    addItem,
    removeItem,
    reorderItems,
    // settings
    getSettings,
    setSetting,
    // remembered sources
    listSourceStats,
    saveSourceStats,
    forgetSourceStats,
    // meta
    upsertMeta,
    metaForProfile,
    getFlag,
    setFlag,
    importLegacy,
    importLegacyInto,
    exportBundle,
    importBundle,
    applyRecord,
    deviceId,
    snapshot,
  };
}

function clampPct(p) {
  const n = Number(p);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

/** Indices of the longest subsequence of `items` with strictly increasing ord. */
function longestIncreasingByOrd(items) {
  const n = items.length;
  const len = new Array(n).fill(1);
  const prev = new Array(n).fill(-1);
  let best = -1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (items[j].ord < items[i].ord && len[j] + 1 > len[i]) {
        len[i] = len[j] + 1;
        prev[i] = j;
      }
    }
    if (best === -1 || len[i] > len[best]) best = i;
  }
  const keep = new Set();
  for (let i = best; i !== -1; i = prev[i]) keep.add(i);
  return keep;
}

module.exports = {
  createRepo,
  ENTITIES,
  HOUSEHOLD_ID,
  HISTORY_LIMIT,
  watchlistIdFor,
  likedIdFor,
  followIdFor,
  muteIdFor,
};
