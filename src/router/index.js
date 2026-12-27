// ── Router: an in-memory route stack ──────────────────────────────────────────
// The app loads from file:// and has no URLs worth deep-linking, so this is a
// plain stack, not a URL router. It preserves upstream's navigation semantics
// exactly: navigate() always pushes (even "back" buttons that go home), back()
// pops, and "can go back" means there's something under the current route.
//
// Each entry carries a unique `key` so per-route state (focus/scroll restore
// for the controller UI, Phase 2) can be keyed to a specific visit rather
// than to a page name.

import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";

let nextKey = 1;
const entry = (name, params = null) => ({ name, params, key: nextKey++ });

export function createRouter(initialName = "home") {
  return createStore((set, get) => ({
    stack: [entry(initialName)],

    navigate(name, params = null) {
      set({ stack: [...get().stack, entry(name, params)] });
    },

    /** Pops the current route. Returns false if already at the root. */
    back() {
      const { stack } = get();
      if (stack.length <= 1) return false;
      set({ stack: stack.slice(0, -1) });
      return true;
    },
  }));
}

export const current = (s) => s.stack[s.stack.length - 1];
export const canGoBack = (s) => s.stack.length > 1;

let router = null;
/** Creates the app router once. Called before first render (needs storage). */
export function initRouter(initialName) {
  if (!router) router = createRouter(initialName);
  return router;
}
/** Replaces the router, e.g. on profile switch (the app remounts with it). */
export function resetRouter(initialName) {
  router = createRouter(initialName);
  return router;
}
export const getRouter = () => {
  if (!router) throw new Error("initRouter() must be called first");
  return router;
};

export const useRouter = (selector) => useStore(getRouter(), selector);
export const useRoute = () => useRouter(current);
export const useCanGoBack = () => useRouter(canGoBack);
