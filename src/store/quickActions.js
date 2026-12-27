// Which title's quick-actions menu is open (design §17.5 WP1). One menu for
// the whole app; QuickActionsHost renders it.
//
// open = { item, surface, extra, anchor: { x, y }, returnFocus }

import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";

export const quickActionsStore = createStore((set) => ({
  open: null,
  show(target) {
    set({ open: target });
  },
  close() {
    set({ open: null });
  },
}));

export const useQuickActions = (selector) =>
  useStore(quickActionsStore, selector);
