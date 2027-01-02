// How many title cards fit in a row, 5–9 (Settings › Appearance, this
// device). It replaced the "Compact card grid" switch (feedback.md): Home's
// shelves show exactly this many; the other card grids (Library, Search,
// See all) shrink their cards to match. html gets --cards-per-row, and
// data-cards-dense from 7 up (smaller card text and gaps).

import { storage, STORAGE_KEYS } from "./storage";

export const CARDS_PER_ROW_MIN = 5;
export const CARDS_PER_ROW_MAX = 9;
export const CARDS_PER_ROW_DEFAULT = 5;
const DENSE_FROM = 7;
/** What the old "Compact card grid" switch showed, near enough. */
const LEGACY_COMPACT = 7;

export function clampCardsPerRow(n) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return CARDS_PER_ROW_DEFAULT;
  return Math.min(CARDS_PER_ROW_MAX, Math.max(CARDS_PER_ROW_MIN, v));
}

export function loadCardsPerRow() {
  const v = storage.get(STORAGE_KEYS.CARDS_PER_ROW);
  if (v != null) return clampCardsPerRow(v);
  const compact = storage.get(STORAGE_KEYS.COMPACT_MODE);
  return compact && compact !== "0" ? LEGACY_COMPACT : CARDS_PER_ROW_DEFAULT;
}

export function applyCardsPerRow(n, root = document.documentElement) {
  const v = clampCardsPerRow(n);
  root.style.setProperty("--cards-per-row", String(v));
  root.toggleAttribute("data-cards-dense", v >= DENSE_FROM);
  return v;
}
