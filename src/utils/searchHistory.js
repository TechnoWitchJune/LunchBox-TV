// Recent searches and the last query, shared by the search pop-up and the
// full search page (§17.5 WP6: "the last query persists").
import { storage } from "./storage";

const HISTORY_KEY = "searchHistory";
const LAST_KEY = "searchLastQuery";
export const MAX_HISTORY = 12;

export const loadHistory = () => storage.get(HISTORY_KEY) || [];
export const saveHistory = (h) => storage.set(HISTORY_KEY, h);

/** Pure: put `term` first, drop duplicates, cap the list. */
export function pushHistory(history, term) {
  const trimmed = String(term || "").trim();
  if (!trimmed) return history;
  return [trimmed, ...history.filter((h) => h !== trimmed)].slice(
    0,
    MAX_HISTORY,
  );
}

export const loadLastQuery = () => storage.get(LAST_KEY) || "";
export const saveLastQuery = (q) => storage.set(LAST_KEY, String(q || ""));
