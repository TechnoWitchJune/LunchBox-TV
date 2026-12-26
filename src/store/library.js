// ── Library store: watchlist, history, progress, watched ──────────────────────
// Replaces five useState hooks in App.jsx whose persistence was welded into
// functional setState updaters (design §3.2 / §8.2). Here every action reads
// current state with get(), computes the next value, sets it, then persists —
// so there is exactly one writer and no stale-closure hazards.
//
// Phase 1 swaps `storage` (localStorage today) for the library.db repository
// without touching callers. Storage keys are unchanged from upstream.

import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import { storage as defaultStorage, STORAGE_KEYS } from "../utils/storage";

export const HISTORY_LIMIT = 100;

export const mediaTypeOf = (item) =>
  item.media_type || (item.first_air_date ? "tv" : "movie");

export const savedKeyOf = (item) => `${mediaTypeOf(item)}_${item.id}`;

const sameHistoryEntry = (h, e) => {
  if (h.id !== e.id || h.media_type !== e.media_type) return false;
  if (e.media_type === "tv")
    return h.season === e.season && h.episode === e.episode;
  return true;
};

export function createLibraryStore(storage = defaultStorage, now = Date.now) {
  return createStore((set, get) => ({
    saved: storage.get(STORAGE_KEYS.SAVED) || {},
    // Separate order array for drag-and-drop reordering (null = insertion order)
    savedOrder: storage.get(STORAGE_KEYS.SAVED_ORDER) || null,
    progress: storage.get(STORAGE_KEYS.WATCH_PROGRESS) || {},
    history: storage.get(STORAGE_KEYS.HISTORY) || [],
    watched: storage.get(STORAGE_KEYS.WATCHED) || {},

    /** Adds or removes an item from the watchlist. Returns "added" | "removed". */
    toggleSave(item) {
      const id = savedKeyOf(item);
      const { saved, savedOrder } = get();
      const currentOrder = savedOrder || Object.keys(saved);
      const next = { ...saved };
      let nextOrder;
      let result;
      if (saved[id]) {
        delete next[id];
        nextOrder = currentOrder.filter((k) => k !== id);
        result = "removed";
      } else {
        next[id] = {
          id: item.id,
          title: item.title || item.name,
          poster_path: item.poster_path,
          media_type: mediaTypeOf(item),
          vote_average: item.vote_average,
          year: (item.release_date || item.first_air_date || "").slice(0, 4),
        };
        nextOrder = [...currentOrder, id];
        result = "added";
      }
      set({ saved: next, savedOrder: nextOrder });
      storage.set(STORAGE_KEYS.SAVED_ORDER, nextOrder);
      storage.set(STORAGE_KEYS.SAVED, next);
      return result;
    },

    reorderSaved(newOrder) {
      set({ savedOrder: newOrder });
      storage.set(STORAGE_KEYS.SAVED_ORDER, newOrder);
    },

    addHistory(item) {
      // Respect the "disable watch history" setting
      const enabled = storage.get(STORAGE_KEYS.HISTORY_ENABLED);
      if (enabled === 0 || enabled === false) return;
      const entry = {
        id: item.id,
        title: item.title || item.name,
        poster_path: item.poster_path,
        media_type: mediaTypeOf(item),
        watchedAt: now(),
        // Numbers, so the progress key always matches exactly
        season: item.season != null ? Number(item.season) : null,
        episode: item.episode != null ? Number(item.episode) : null,
        episodeName: item.episodeName || null,
      };
      // TV dedupes per episode; movies per id + media type.
      const next = [
        entry,
        ...get().history.filter((h) => !sameHistoryEntry(h, entry)),
      ].slice(0, HISTORY_LIMIT);
      set({ history: next });
      storage.set(STORAGE_KEYS.HISTORY, next);
    },

    removeHistory(item) {
      const next = get().history.filter((h) => !sameHistoryEntry(h, item));
      set({ history: next });
      storage.set(STORAGE_KEYS.HISTORY, next);
    },

    saveProgress(key, pct) {
      const prev = get().progress;
      if (prev[key] === pct) return; // no change, skip the write
      const next = { ...prev, [key]: pct };
      set({ progress: next });
      storage.set(STORAGE_KEYS.WATCH_PROGRESS, next);
    },

    markWatched(key) {
      const next = { ...get().watched, [key]: true };
      set({ watched: next });
      storage.set(STORAGE_KEYS.WATCHED, next);
    },

    markUnwatched(key) {
      const next = { ...get().watched };
      delete next[key];
      set({ watched: next });
      storage.set(STORAGE_KEYS.WATCHED, next);
    },
  }));
}

export const libraryStore = createLibraryStore();

/** React hook: useLibrary((s) => s.progress) */
export const useLibrary = (selector) => useStore(libraryStore, selector);
