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

export function deriveProgress(watch) {
  const out = {};
  for (const w of Object.values(watch)) {
    const k = mediaToLegacyKey(w.media_key);
    if (k) out[k] = w.progress;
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

    function setWatchRow(row) {
      const watch = { ...get().watch, [row.media_key]: row };
      set({
        watch,
        progress: deriveProgress(watch),
        watched: deriveWatched(watch),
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
            last_played: now(),
            play_count: 0,
            in_history: 0,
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
            row.progress = pct;
            if (seconds !== undefined) row.position_s = seconds;
            else if (row.duration_s)
              row.position_s = (pct / 100) * row.duration_s;
            if (duration) row.duration_s = duration;
            row.last_played = now();
          },
          "saveProgress",
          info,
          { progress: pct, position_s: seconds, duration_s: duration },
        );
      },

      markWatched(key) {
        const info = watchInfo(key);
        if (!info) return;
        return updateWatch(
          info,
          (row) => {
            if (row.completed) return false;
            row.completed = 1;
            row.play_count += 1;
          },
          "setCompleted",
          info,
          true,
        );
      },

      markUnwatched(key) {
        const info = watchInfo(key);
        if (!info || !get().watch[info.media_key]?.completed) return;
        return updateWatch(
          info,
          (row) => {
            row.completed = 0;
          },
          "setCompleted",
          info,
          false,
        );
      },

      /** Saved resume position in seconds for a legacy key, or 0. */
      resumePositionOf(key) {
        const info = watchInfo(key);
        const w = info && get().watch[info.media_key];
        return w && !w.completed ? w.position_s || 0 : 0;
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
        if (!pl || pl.kind === "watchlist") return;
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
