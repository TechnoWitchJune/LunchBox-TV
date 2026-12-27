// Library tabs (§17.5 WP7): which tabs, how each can be sorted and filtered,
// and the per-profile memory of those choices.
import { storage, STORAGE_KEYS } from "./storage";

export const LIBRARY_TABS = [
  "watchLater",
  "continue",
  "history",
  "playlists",
  "downloaded",
];

/** Sort options per tab; the first is the default. */
export const TAB_SORTS = {
  // Watch Later keeps the long-standing `librarySort` values (Settings too).
  watchLater: ["manual", "title", "rating", "year"],
  continue: ["recent", "title"],
  history: ["recent", "oldest", "title"],
  playlists: ["manual", "name", "size"],
  downloaded: ["recent", "title"],
};

export const FILTERS = ["all", "movie", "tv"];
/** Tabs whose items have a movie/series type to filter on. */
export const FILTERABLE = new Set([
  "watchLater",
  "continue",
  "history",
  "downloaded",
]);

const TAB_KEY = "libraryTab";
const VIEW_KEY = "libraryView";

export function loadTab() {
  const t = storage.get(TAB_KEY);
  return LIBRARY_TABS.includes(t) ? t : LIBRARY_TABS[0];
}
export const saveTab = (tab) => storage.set(TAB_KEY, tab);

/** { sort, filter } for a tab, validated, with defaults. */
export function loadView(tab) {
  const all = storage.get(VIEW_KEY) || {};
  const v = all[tab] || {};
  const sort =
    tab === "watchLater"
      ? storage.get(STORAGE_KEYS.LIBRARY_SORT) || "manual"
      : v.sort;
  return {
    sort: TAB_SORTS[tab].includes(sort) ? sort : TAB_SORTS[tab][0],
    filter: FILTERS.includes(v.filter) ? v.filter : "all",
  };
}

export function saveView(tab, view) {
  const all = storage.get(VIEW_KEY) || {};
  storage.set(VIEW_KEY, { ...all, [tab]: view });
  if (tab === "watchLater") {
    // Same setting as Settings → Home & library → Watch Later order.
    storage.set(STORAGE_KEYS.LIBRARY_SORT, view.sort);
    window.dispatchEvent(
      new CustomEvent("streambert:library-sort-changed", { detail: view.sort }),
    );
  }
}

const titleOf = (i) => i.title || i.name || "";
const typeOf = (i) => ((i.media_type || i.mediaType) === "tv" ? "tv" : "movie");

/**
 * Pure: filter then sort a tab's items. Watch Later arrives already sorted
 * (App applies `librarySort` for every surface), so only filtered here.
 */
export function applyView(items, tab, { sort, filter } = {}) {
  let out =
    FILTERABLE.has(tab) && filter && filter !== "all"
      ? items.filter((i) => typeOf(i) === filter)
      : [...items];
  const byTitle = (a, b) => titleOf(a).localeCompare(titleOf(b));
  const when = (i) => i.watchedAt || i.completedAt || i.updated || 0;
  switch (tab === "watchLater" ? "keep" : sort) {
    case "title":
    case "name":
      out.sort(byTitle);
      break;
    case "recent":
      out.sort((a, b) => when(b) - when(a));
      break;
    case "oldest":
      out.sort((a, b) => when(a) - when(b));
      break;
    case "size":
      out.sort((a, b) => (b.count || 0) - (a.count || 0));
      break;
    default:
      break;
  }
  return out;
}
