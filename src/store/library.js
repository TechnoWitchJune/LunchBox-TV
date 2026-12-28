// ── Library store: the active profile's watch state, watchlist, playlists ─────
//
// Source of truth is library.db (main process, src/db/repo.js); this store
// holds the active profile's rows and is the only renderer-side writer.
// Actions update state optimistically, then persist through `backend`.
// The repo returns the stored row, which replaces the optimistic one, so the
// two never drift.
//
// Pages still consume upstream's shapes — `saved`, `savedOrder`, `progress`,
// `watched`, `history`, keyed by legacy keys ('movie_603', 'tv_1396_s1e2').
// Those are derived here from the rows (see derive*), so no page changed
// when persistence moved.

import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import { storage, STORAGE_KEYS } from "../utils/storage";
import {
  parseLegacyKey,
  parseMediaKey,
  mediaToLegacyKey,
} from "../utils/mediaKey";

export const HISTORY_LIMIT = 100;

export const mediaTypeOf = (item) =>
  item.media_type || (item.first_air_date ? "tv" : "movie");

export const savedKeyOf = (item) => `${mediaTypeOf(item)}_${item.id}`;

/** Parse a legacy key that can carry watch state: a movie or one episode. */
const watchInfo = (key) => {
  const info = parseLegacyKey(key);
  return info && (info.media_type === "movie" || info.season != null)
    ? info
    : null;
};

// ── Derivations (pure; exported for tests) ──────────────────────────────────

// Once a title is finished, saves at or past this point are the credits
// rolling on, not a rewatch (must match repo.js CREDITS_PCT).
const CREDITS_PCT = 90;

/** Finished, and no rewatch position written since. */
export const isFinished = (w) =>
  !!w?.completed && !(w.position_at > w.completed_at);

/** A rewatch in progress: watched before, and playing again since. */
export const isRewatching = (w) =>
  !!w?.completed && w.position_at > w.completed_at && w.progress > 0;

export function deriveProgress(watch) {
  const out = {};
  for (const w of Object.values(watch)) {
    const k = mediaToLegacyKey(w.media_key);
    // Pages read a finished title as 100% (as upstream did); a rewatch shows
    // its own progress.
    if (k) out[k] = isFinished(w) ? 100 : w.progress;
  }
  return out;
}

export function deriveWatched(watch) {
  const out = {};
  for (const w of Object.values(watch)) {
    if (!w.completed) continue;
    const k = mediaToLegacyKey(w.media_key);
    if (k) out[k] = true;
  }
  return out;
}

/**
 * Titles this profile has watched, for recommendations: finished movies and
 * shows with any finished episode (incl. marked watched without playing).
 * Newest first by when they were (last) finished.
 */
export function deriveWatchedTitles(watch) {
  const byTitle = new Map();
  for (const w of Object.values(watch)) {
    if (!w.completed) continue;
    const k = `${w.media_type}_${w.tmdb_id}`;
    const at = w.completed_at || w.last_played || 0;
    const prev = byTitle.get(k);
    if (!prev || at > prev.watchedAt) {
      byTitle.set(k, {
        id: w.tmdb_id,
        media_type: w.media_type,
        watchedAt: at,
      });
    }
  }
  return [...byTitle.values()].sort((a, b) => b.watchedAt - a.watchedAt);
}

export function deriveHistory(watch, meta) {
  return Object.values(watch)
    .filter((w) => w.in_history)
    .sort((a, b) => b.last_played - a.last_played)
    .slice(0, HISTORY_LIMIT)
    .map((w) => {
      const show = meta[`${w.media_type}:${w.tmdb_id}`] || {};
      return {
        id: w.tmdb_id,
        title: show.title ?? null,
        poster_path: show.poster_path ?? null,
        media_type: w.media_type,
        watchedAt: w.last_played,
        season: w.season,
        episode: w.episode,
        episodeName: meta[w.media_key]?.episode_name ?? null,
      };
    });
}

export function deriveSaved(watchlistItems = [], meta) {
  const saved = {};
  const savedOrder = [];
  for (const it of watchlistItems) {
    const k = mediaToLegacyKey(it.media_key);
    if (!k) continue;
    const m = meta[it.media_key] || {};
    saved[k] = {
      id: it.tmdb_id,
      title: m.title ?? null,
      poster_path: m.poster_path ?? null,
      media_type: it.media_type,
      vote_average: m.vote_average ?? null,
      year: m.year ?? "",
    };
    savedOrder.push(k);
  }
  return { saved, savedOrder };
}

/** Playlist entries → the item shape MediaCard and onSelect expect. */
export function playlistCards(items = [], meta = {}) {
  return items.map((it) => {
    const m = meta[it.media_key] || {};
    return {
      id: it.tmdb_id,
      media_key: it.media_key,
      media_type: it.media_type,
      title: m.title ?? null,
      name: m.title ?? null,
      poster_path: m.poster_path ?? null,
      vote_average: m.vote_average ?? null,
      year: m.year ?? "",
    };
  });
}

const sortItems = (items) =>
  [...items].sort(
    (a, b) =>
      a.ord - b.ord ||
      a.added - b.added ||
      a.media_key.localeCompare(b.media_key),
  );

/** Display metadata for an item as pages pass it around. */
function metaFromItem(item, mediaKey) {
  const info = parseMediaKey(mediaKey);
  return {
    media_key: mediaKey,
    tmdb_id: info.tmdb_id,
    media_type: info.media_type,
    title: item.title || item.name || undefined,
    poster_path: item.poster_path,
    year:
      item.year || (item.release_date || item.first_air_date || "").slice(0, 4),
    vote_average: item.vote_average,
  };
}

const emptyLibrary = () => ({
  profileId: null,
  watch: {},
  playlists: [],
  items: {},
  meta: {},
  saved: {},
  savedOrder: [],
  progress: {},
  watched: {},
  watchedTitles: [],
  history: [],
});

// ── Store ───────────────────────────────────────────────────────────────────

/**
 * @param backend  { call(op, ...args): Promise } — repo operations
 * @param opts.now clock for optimistic timestamps
 * @param opts.onError called with (error, op) when a write fails
 */
export function createLibraryStore(
  backend,
  { now = Date.now, onError = (e) => console.error("[library]", e) } = {},
) {
  return createStore((set, get) => {
    const persist = (op, ...args) =>
      Promise.resolve()
        .then(() => backend.call(op, ...args))
        .catch((e) => {
          onError(e, op);
          return null;
        });

    // ── internal state helpers ───────────────────────────────────────────

    const watchlistId = () =>
      get().profileId ? `wl_${get().profileId}` : null;
    const likedId = () => (get().profileId ? `liked_${get().profileId}` : null);
    // Follows (§16.3): "Notify me" titles, and liked series muted for news.
    const followId = () =>
      get().profileId ? `follow_${get().profileId}` : null;
    const muteId = () => (get().profileId ? `mute_${get().profileId}` : null);
    const inList = (id, item) => {
      const info = parseLegacyKey(savedKeyOf(item));
      if (!info || !id) return false;
      return (get().items[id] || []).some(
        (i) => i.media_key === info.media_key,
      );
    };
    const toggleIn = (id, item) => {
      const info = parseLegacyKey(savedKeyOf(item));
      if (!info || !id) return false;
      if (inList(id, item)) {
        get().removeFromPlaylist(id, info.media_key);
        return false;
      }
      get().addToPlaylist(id, item);
      return true;
    };

    function setWatchRow(row) {
      setWatch({ ...get().watch, [row.media_key]: row });
    }

    function setWatch(watch) {
      set({
        watch,
        progress: deriveProgress(watch),
        watched: deriveWatched(watch),
        watchedTitles: deriveWatchedTitles(watch),
        history: deriveHistory(watch, get().meta),
      });
    }

    /** Optimistically mutate a watch row, then persist and adopt the stored row. */
    function updateWatch(info, mutate, op, ...args) {
      const { profileId, watch } = get();
      if (!profileId) return Promise.resolve(null);
      const cur = watch[info.media_key];
      const row = cur
        ? { ...cur }
        : {
            profile_id: profileId,
            media_key: info.media_key,
            tmdb_id: info.tmdb_id,
            media_type: info.media_type,
            season: info.season,
            episode: info.episode,
            position_s: 0,
            duration_s: null,
            progress: 0,
            completed: 0,
            completed_at: 0,
            last_played: now(),
            play_count: 0,
            in_history: 0,
            position_at: 0,
          };
      if (mutate(row) === false) return Promise.resolve(cur);
      setWatchRow(row);
      return persist(op, profileId, ...args).then((stored) => {
        // Only adopt if nothing newer landed meanwhile and still same profile
        if (
          stored &&
          stored.media_key &&
          get().profileId === profileId &&
          get().watch[stored.media_key] === row
        ) {
          setWatchRow(stored);
        }
        return stored;
      });
    }

    /** Optimistically set/clear `completed` on many rows, persist in one call. */
    /**
     * @param item  optional title ({ id, media_type, title|name, poster_path })
     *              so the history row has a name and poster.
     */
    function markMany(keys, completed, item = null) {
      const { profileId, watch } = get();
      if (!profileId) return Promise.resolve([]);
      const t = now();
      // Marking something watched puts it in your history (unless history
      // is turned off), as playing it would.
      const enabled = storage.get(STORAGE_KEYS.HISTORY_ENABLED);
      const history = completed && !(enabled === 0 || enabled === false);
      const infos = [];
      const next = { ...watch };
      for (const key of keys) {
        const info = watchInfo(key);
        if (!info) continue;
        const cur = watch[info.media_key];
        const finished = !!cur && isFinished(cur);
        if (completed) {
          if (finished && (!history || cur.in_history)) continue;
        } else if (!cur?.completed) continue;
        if (completed && finished) {
          // Already watched, just missing from history.
          next[info.media_key] = { ...cur, in_history: 1, last_played: t };
          infos.push(info);
          continue;
        }
        const row = cur
          ? { ...cur }
          : {
              profile_id: profileId,
              media_key: info.media_key,
              tmdb_id: info.tmdb_id,
              media_type: info.media_type,
              season: info.season,
              episode: info.episode,
              position_s: 0,
              duration_s: null,
              progress: 0,
              completed: 0,
              completed_at: 0,
              last_played: t,
              play_count: 0,
              in_history: 0,
              position_at: 0,
            };
        row.completed = completed ? 1 : 0;
        row.completed_at = t;
        if (completed) {
          row.play_count += 1;
          row.position_s = 0;
          row.progress = 0;
          row.position_at = t;
          if (history) {
            row.in_history = 1;
            row.last_played = t;
          }
        }
        next[info.media_key] = row;
        infos.push(info);
      }
      if (!infos.length) return Promise.resolve([]);
      if (history && item?.id != null) {
        const type = mediaTypeOf(item);
        rememberMeta([metaFromItem(item, `${type}:${item.id}`)]);
      }
      setWatch(next);
      return persist("setCompletedMany", profileId, infos, completed, {
        history,
      }).then((stored) => {
        if (get().profileId !== profileId || !Array.isArray(stored)) {
          return stored;
        }
        const adopt = { ...get().watch };
        for (const r of stored) if (r?.media_key) adopt[r.media_key] = r;
        setWatch(adopt);
        return stored;
      });
    }

    function setItems(playlistId, items) {
      const all = { ...get().items, [playlistId]: sortItems(items) };
      const patch = { items: all };
      if (playlistId === watchlistId()) {
        Object.assign(patch, deriveSaved(all[playlistId], get().meta));
      }
      patch.playlists = get().playlists.map((p) =>
        p.id === playlistId ? { ...p, item_count: all[playlistId].length } : p,
      );
      set(patch);
    }

    function rememberMeta(entries) {
      const meta = { ...get().meta };
      const changed = [];
      for (const e of entries) {
        const prev = meta[e.media_key] || {};
        const next = { ...prev };
        for (const [k, v] of Object.entries(e)) {
          if (v !== undefined && v !== null && v !== "") next[k] = v;
        }
        meta[e.media_key] = next;
        changed.push(next);
      }
      set({
        meta,
        history: deriveHistory(get().watch, meta),
        ...deriveSaved(get().items[watchlistId()], meta),
      });
      persist("upsertMeta", changed);
    }

    return {
      ...emptyLibrary(),

      /** Replace state with a repo snapshot (profile load / switch). */
      hydrate(snap) {
        if (!snap) {
          set(emptyLibrary());
          return;
        }
        const watch = {};
        for (const w of snap.watch) watch[w.media_key] = w;
        const meta = {};
        for (const m of snap.meta) meta[m.media_key] = m;
        const items = {};
        for (const [id, list] of Object.entries(snap.items))
          items[id] = sortItems(list);
        const profileId = snap.profile.id;
        set({
          profileId,
          watch,
          meta,
          items,
          playlists: snap.playlists,
          progress: deriveProgress(watch),
          watched: deriveWatched(watch),
          watchedTitles: deriveWatchedTitles(watch),
          history: deriveHistory(watch, meta),
          ...deriveSaved(items[`wl_${profileId}`], meta),
        });
      },

      // ── Watchlist (upstream "saved") ───────────────────────────────────

      /** Adds or removes an item from the watchlist. Returns "added" | "removed". */
      toggleSave(item) {
        const info = parseLegacyKey(savedKeyOf(item));
        const wl = watchlistId();
        if (!info || !wl) return "removed";
        const items = get().items[wl] || [];
        if (items.some((i) => i.media_key === info.media_key)) {
          get().removeFromPlaylist(wl, info.media_key);
          return "removed";
        }
        get().addToPlaylist(wl, item);
        return "added";
      },

      // ── Liked (the "liked" rating; see utils/ratings.js) ───────────────

      /** The profile's Liked playlist id, or null before hydrate. */
      likedId,

      /** Whether `item` (a title; TV is series-level) is in Liked. */
      isLiked(item) {
        const info = parseLegacyKey(savedKeyOf(item));
        const id = likedId();
        if (!info || !id) return false;
        return (get().items[id] || []).some(
          (i) => i.media_key === info.media_key,
        );
      },

      /** Adds or removes `item` from Liked. Returns "liked" | "unliked". */
      toggleLike(item) {
        const info = parseLegacyKey(savedKeyOf(item));
        const id = likedId();
        if (!info || !id) return "unliked";
        if (get().isLiked(item)) {
          get().removeFromPlaylist(id, info.media_key);
          return "unliked";
        }
        get().addToPlaylist(id, item);
        return "liked";
      },

      // ── Follows (§16.3) ──────────────────────────────────────────────

      followId,
      muteId,
      /** Whether "Notify me" is on for `item` (an unreleased title). */
      isNotify: (item) => inList(followId(), item),
      /** Turns "Notify me" on / off. Returns whether it's now on. */
      toggleNotify: (item) => toggleIn(followId(), item),
      /** Whether a liked series' new-episode news is muted. */
      isMuted: (item) => inList(muteId(), item),
      /** Mutes / unmutes a liked series. Returns whether it's now muted. */
      toggleMute: (item) => toggleIn(muteId(), item),

      /** New order as legacy keys (drag-and-drop on the Library page). */
      reorderSaved(newOrder) {
        const wl = watchlistId();
        if (!wl) return;
        get().reorderPlaylist(
          wl,
          newOrder.map((k) => parseLegacyKey(k)?.media_key).filter(Boolean),
        );
      },

      // ── History / progress / watched ───────────────────────────────────

      addHistory(item) {
        const type = mediaTypeOf(item);
        const key =
          type === "tv"
            ? `tv_${item.id}_s${item.season}e${item.episode}`
            : `movie_${item.id}`;
        const info = watchInfo(key);
        if (!info) return;
        const enabled = storage.get(STORAGE_KEYS.HISTORY_ENABLED);
        const history = !(enabled === 0 || enabled === false);

        const showKey = `${type}:${item.id}`;
        const metaEntries = [metaFromItem(item, showKey)];
        if (type === "tv" && item.episodeName) {
          metaEntries.push({
            media_key: info.media_key,
            tmdb_id: info.tmdb_id,
            media_type: "tv",
            episode_name: item.episodeName,
          });
        }
        rememberMeta(metaEntries);

        return updateWatch(
          info,
          (row) => {
            row.last_played = now();
            if (history) row.in_history = 1;
          },
          "recordPlay",
          info,
          { history },
        );
      },

      removeHistory(item) {
        const type = item.media_type === "tv" ? "tv" : "movie";
        const key =
          type === "tv"
            ? `tv_${item.id}_s${item.season}e${item.episode}`
            : `movie_${item.id}`;
        const info = watchInfo(key);
        if (!info || !get().watch[info.media_key]?.in_history) return;
        return updateWatch(
          info,
          (row) => {
            row.in_history = 0;
          },
          "removeFromHistory",
          info.media_key,
        );
      },

      /** Undo for removeHistory. */
      restoreHistory(item) {
        const type = item.media_type === "tv" ? "tv" : "movie";
        const key =
          type === "tv"
            ? `tv_${item.id}_s${item.season}e${item.episode}`
            : `movie_${item.id}`;
        const info = watchInfo(key);
        const cur = info && get().watch[info.media_key];
        if (!cur || cur.in_history) return;
        return updateWatch(
          info,
          (row) => {
            row.in_history = 1;
          },
          "restoreToHistory",
          info.media_key,
        );
      },

      /**
       * @param key     legacy progress key
       * @param pct     0-100
       * @param detail  { seconds, duration } when the player knows them
       */
      saveProgress(key, pct, detail = {}) {
        const info = watchInfo(key);
        if (!info) return;
        const cur = get().watch[info.media_key];
        const seconds = Number.isFinite(detail.seconds)
          ? detail.seconds
          : undefined;
        if (cur && cur.progress === pct && seconds === undefined) return;
        const duration =
          Number.isFinite(detail.duration) && detail.duration > 0
            ? detail.duration
            : undefined;
        return updateWatch(
          info,
          (row) => {
            // Mirrors repo.saveProgress: credits after a finish aren't a
            // rewatch. (The stored row is adopted afterwards either way.)
            if (isFinished(row) && pct >= CREDITS_PCT) return false;
            const t = now();
            row.progress = pct;
            if (seconds !== undefined) row.position_s = seconds;
            else if (row.duration_s)
              row.position_s = (pct / 100) * row.duration_s;
            if (duration) row.duration_s = duration;
            row.last_played = t;
            row.position_at = t;
          },
          "saveProgress",
          info,
          { progress: pct, position_s: seconds, duration_s: duration },
        );
      },

      markWatched(key, item = null) {
        return get().markManyWatched([key], item);
      },

      /**
       * "Remove from Continue Watching" for these media keys (all of a
       * show's episode rows, or one movie). Playing it again brings it
       * back; `undo` clears the mark immediately (the undo toast).
       */
      dismissFromContinue(mediaKeys, undo = false) {
        const { profileId, watch } = get();
        if (!profileId) return Promise.resolve([]);
        const t = undo ? 0 : now();
        const next = { ...watch };
        const keys = [];
        for (const k of mediaKeys) {
          if (!watch[k]) continue;
          next[k] = { ...watch[k], dismissed_at: t };
          keys.push(k);
        }
        if (!keys.length) return Promise.resolve([]);
        setWatch(next);
        return persist("dismissFromContinue", profileId, keys, undo);
      },

      markUnwatched(key) {
        return get().markManyUnwatched([key]);
      },

      /** Mark several movies/episodes finished (a season, a whole show). */
      markManyWatched(keys, item = null) {
        return markMany(keys, true, item);
      },

      markManyUnwatched(keys) {
        return markMany(keys, false);
      },

      /** Saved resume position in seconds for a legacy key, or 0. */
      resumePositionOf(key) {
        const info = watchInfo(key);
        const w = info && get().watch[info.media_key];
        // A finished title starts over; a rewatch in progress resumes.
        return w && !isFinished(w) ? w.position_s || 0 : 0;
      },

      // ── Playlists ──────────────────────────────────────────────────────

      async createPlaylist(name) {
        const { profileId } = get();
        if (!profileId) return null;
        const pl = await persist("createPlaylist", profileId, name);
        if (pl && get().profileId === profileId) {
          set({
            playlists: [...get().playlists, { ...pl, item_count: 0 }],
            items: { ...get().items, [pl.id]: [] },
          });
        }
        return pl;
      },

      async renamePlaylist(id, name) {
        const pl = await persist("renamePlaylist", id, name);
        if (pl) {
          set({
            playlists: get().playlists.map((p) =>
              p.id === id ? { ...p, name: pl.name } : p,
            ),
          });
        }
        return pl;
      },

      deletePlaylist(id) {
        const pl = get().playlists.find((p) => p.id === id);
        if (!pl || pl.kind !== "user") return; // the built-in lists stay
        const items = { ...get().items };
        delete items[id];
        set({ playlists: get().playlists.filter((p) => p.id !== id), items });
        return persist("deletePlaylist", id);
      },

      /** `item` is a TMDB-ish object (id, media_type/first_air_date, title...). */
      addToPlaylist(playlistId, item) {
        const info = parseLegacyKey(savedKeyOf(item));
        if (!info) return;
        const items = get().items[playlistId] || [];
        if (items.some((i) => i.media_key === info.media_key)) return;
        rememberMeta([metaFromItem(item, info.media_key)]);
        const maxOrd = items.reduce((m, i) => Math.max(m, i.ord), 0);
        const optimistic = {
          playlist_id: playlistId,
          media_key: info.media_key,
          tmdb_id: info.tmdb_id,
          media_type: info.media_type,
          ord: Math.floor(maxOrd) + 1,
          added: now(),
        };
        setItems(playlistId, [...items, optimistic]);
        return persist("addItem", playlistId, info).then((stored) => {
          if (!stored) return null;
          const cur = get().items[playlistId] || [];
          if (cur.includes(optimistic)) {
            setItems(
              playlistId,
              cur.map((i) => (i === optimistic ? stored : i)),
            );
          }
          return stored;
        });
      },

      removeFromPlaylist(playlistId, mediaKey) {
        const items = get().items[playlistId] || [];
        if (!items.some((i) => i.media_key === mediaKey)) return;
        setItems(
          playlistId,
          items.filter((i) => i.media_key !== mediaKey),
        );
        return persist("removeItem", playlistId, mediaKey);
      },

      /** media_keys of a playlist in order (Watch Later when id is null). */
      playlistKeys(playlistId = null) {
        const id = playlistId || watchlistId();
        return (get().items[id] || []).map((i) => i.media_key);
      },

      /**
       * Undo for a removal: put `item` back at its old place.
       * @param keys  the playlist's media_keys before the removal
       */
      restoreToPlaylist(playlistId, item, keys) {
        const id = playlistId || watchlistId();
        if (!id) return Promise.resolve(null);
        return Promise.resolve(get().addToPlaylist(id, item)).then(() =>
          get().reorderPlaylist(id, keys),
        );
      },

      /** New order as media_keys. */
      reorderPlaylist(playlistId, orderedKeys) {
        const items = get().items[playlistId] || [];
        const byKey = new Map(items.map((i) => [i.media_key, i]));
        const ordered = orderedKeys.filter((k) => byKey.has(k));
        for (const i of items)
          if (!ordered.includes(i.media_key)) ordered.push(i.media_key);
        // Optimistic: provisional integer ords in the new order.
        setItems(
          playlistId,
          ordered.map((k, idx) => ({ ...byKey.get(k), ord: idx + 1 })),
        );
        return persist("reorderItems", playlistId, ordered).then((stored) => {
          if (Array.isArray(stored)) setItems(playlistId, stored);
          return stored;
        });
      },
    };
  });
}

// ── App singleton ───────────────────────────────────────────────────────────

const electronBackend = {
  call: (op, ...args) => {
    if (typeof window === "undefined" || !window.electron?.library) {
      return Promise.reject(new Error("library backend unavailable"));
    }
    return window.electron.library.call(op, ...args);
  },
};

export const libraryStore = createLibraryStore(electronBackend);

/** React hook: useLibrary((s) => s.progress) */
export const useLibrary = (selector) => useStore(libraryStore, selector);
