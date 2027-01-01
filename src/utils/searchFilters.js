// The full search page's model (§17.5 WP6, reworked 2026-12-27): one state,
// a registry of filters, a registry of sorts, and a planner that turns them
// into TMDB requests plus whatever has to happen on our side. Pure, tested.
//
//   state = { query, type, filters: { [filterId]: value }, sort }
//   type  = "all" | "movie" | "tv" | "anime" | "person"
//
// Every filter and sort can be combined with every other one, and the grid
// shows something with none at all (popular titles of the type).
//
// What TMDB can do decides *where* each piece runs:
//   /discover/{movie,tv}   no text query; filters (genres, dates, rating,
//                          language, …) and sort_by on the server
//   /search/{movie,tv}     a text query; only a year param; relevance order
//   /person/{id}/*_credits one complete list per type (not paged)
// The planner picks the source (person → credits, text → search, else
// discover), sends what that source understands, and runs every other
// filter's `match` on the results. What discover did is trusted, not
// re-checked: its date filter uses a movie's *primary* release date, which
// can differ from the release_date in the results.
//
// Adding a filter = one FILTERS entry (+ its UI kind and strings):
//   id, kind      "multi" | "year" | "choice" | "toggle" | "person"
//   types         which title types it applies to (default both)
//   active(v)     is it set?
//   discover(v, type) → query string | "" | false (false = no title of this
//                       type can match: that type's source is dropped)
//   search(v, type)   → query string for /search (optional)
//   match(item, v, ctx) → boolean, on our side (always)
// Adding a sort = one SORTS entry: id, discover(type), compare(a, b).
import { isAnimeContent } from "./api";

export const SEARCH_TYPES = ["all", "movie", "tv", "anime", "person"];
const ANIMATION = 16;

/** The title types a type tab covers. */
export const typesOf = (type) =>
  type === "movie" || type === "tv"
    ? [type]
    : type === "person"
      ? []
      : ["movie", "tv"];

const dateOf = (i) => i.release_date || i.first_air_date || "";
const yearOf = (i) => Number(dateOf(i).slice(0, 4)) || null;
const titleOf = (i) => i.title || i.name || "";
const today = () => new Date().toISOString().slice(0, 10);
const dateField = (type) =>
  type === "tv" ? "first_air_date" : "primary_release_date";
const typeOfItem = (i) => (i.media_type === "tv" ? "tv" : "movie");

// TMDB's TV genres fold some movie genres together; a merged chip maps both.
const TV_ALIASES = {
  Action: 10759, // Action & Adventure
  Adventure: 10759,
  "Science Fiction": 10765, // Sci-Fi & Fantasy
  Fantasy: 10765,
  War: 10768, // War & Politics
};

/**
 * Genre options for a type tab: movie and TV lists merged by name, each with
 * its id per type ({ name, ids: { movie?, tv? } }). Aliases let "Action"
 * also find TV's "Action & Adventure".
 */
export function genreOptions(type, lists = {}) {
  const types = typesOf(type);
  const byName = new Map();
  for (const t of types)
    for (const g of lists[t] || []) {
      const chip = byName.get(g.name) || { name: g.name, ids: {} };
      chip.ids[t] = g.id;
      byName.set(g.name, chip);
    }
  if (types.includes("tv") && types.includes("movie"))
    for (const [name, tvId] of Object.entries(TV_ALIASES)) {
      const chip = byName.get(name);
      if (chip && chip.ids.movie != null && chip.ids.tv == null)
        chip.ids.tv = tvId;
    }
  let out = [...byName.values()];
  // Merged TV-only names that an alias already covers would be duplicates.
  if (types.length > 1)
    out = out.filter(
      (c) =>
        c.ids.movie != null || !Object.values(TV_ALIASES).includes(c.ids.tv),
    );
  // Anime is animation already.
  if (type === "anime")
    out = out.filter(
      (c) => c.ids.movie !== ANIMATION && c.ids.tv !== ANIMATION,
    );
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export const RATING_STEPS = [6, 7, 8];
export const LANGUAGES = ["en", "ja", "ko", "fr", "es", "de", "it", "zh", "hi"];
export const DECADES = [2020, 2010, 2000, 1990, 1980, 1970];

export const FILTERS = [
  {
    id: "person",
    kind: "person", // set from the People tab or a person tile
    active: (v) => !!v?.id,
    discover: () => "", // never discover: a person plans as credits
    match: () => true, // credits are that person's titles already
  },
  {
    id: "genres",
    kind: "multi",
    active: (v) => Array.isArray(v) && v.length > 0,
    discover: (v, type) => {
      const ids = v.map((g) => g.ids?.[type]);
      if (ids.some((id) => id == null)) return false;
      return `with_genres=${[...new Set(ids)].sort((a, b) => a - b).join(",")}`;
    },
    match: (item, v) => {
      const have = item.genre_ids || (item.genres || []).map((g) => g.id);
      const t = typeOfItem(item);
      return v.every((g) => g.ids?.[t] != null && have.includes(g.ids[t]));
    },
  },
  {
    id: "year",
    kind: "year", // { from?, to? }
    active: (v) => !!(v && (v.from || v.to)),
    discover: (v, type) =>
      [
        v.from && `${dateField(type)}.gte=${v.from}-01-01`,
        v.to && `${dateField(type)}.lte=${v.to}-12-31`,
      ]
        .filter(Boolean)
        .join("&"),
    search: (v, type) =>
      v.from && v.from === v.to
        ? `${type === "tv" ? "first_air_date_year" : "primary_release_year"}=${v.from}`
        : "",
    match: (item, v) => {
      const y = yearOf(item);
      if (y == null) return false;
      return (!v.from || y >= v.from) && (!v.to || y <= v.to);
    },
  },
  {
    id: "rating",
    kind: "choice", // minimum ★
    options: RATING_STEPS,
    active: (v) => Number(v) > 0,
    discover: (v) => `vote_average.gte=${v}&vote_count.gte=50`,
    match: (item, v) => (item.vote_average || 0) >= v,
  },
  {
    id: "language",
    kind: "choice", // original language
    options: LANGUAGES,
    active: (v) => !!v,
    discover: (v) => `with_original_language=${v}`,
    match: (item, v) => item.original_language === v,
  },
  {
    id: "hideWatched",
    kind: "toggle", // ours only: TMDB doesn't know what you watched
    active: (v) => !!v,
    discover: () => "",
    match: (item, _v, ctx) =>
      !ctx?.watched?.has(`${typeOfItem(item)}_${item.id}`),
  },
];
export const filterById = Object.fromEntries(FILTERS.map((f) => [f.id, f]));

export const SORTS = [
  {
    id: "relevance",
    queryOnly: true,
    discover: () => "sort_by=popularity.desc",
    compare: null,
  },
  {
    id: "popular",
    discover: () => "sort_by=popularity.desc",
    compare: (a, b) => (b.popularity || 0) - (a.popularity || 0),
  },
  {
    id: "rating",
    discover: (type) =>
      `sort_by=vote_average.desc&vote_count.gte=${type === "tv" ? 100 : 200}`,
    // Too few votes and a rating says little: those sink.
    compare: (a, b) =>
      ((b.vote_count || 0) >= 20) - ((a.vote_count || 0) >= 20) ||
      (b.vote_average || 0) - (a.vote_average || 0),
  },
  {
    id: "newest",
    discover: (type, now) =>
      `sort_by=${dateField(type)}.desc&${dateField(type)}.lte=${now}`,
    compare: (a, b) =>
      !dateOf(a) - !dateOf(b) || dateOf(b).localeCompare(dateOf(a)),
  },
  {
    id: "oldest",
    discover: (type) => `sort_by=${dateField(type)}.asc&vote_count.gte=50`,
    compare: (a, b) =>
      !dateOf(a) - !dateOf(b) || dateOf(a).localeCompare(dateOf(b)),
  },
  {
    id: "title",
    discover: (type) =>
      `sort_by=${type === "tv" ? "name" : "title"}.asc&vote_count.gte=50`,
    compare: (a, b) => titleOf(a).localeCompare(titleOf(b)),
  },
];
export const sortById = Object.fromEntries(SORTS.map((s) => [s.id, s]));

/**
 * Join query-string pieces into one: with_genres lists merge (AND), a
 * repeated vote_count.gte keeps the strictest, anything else repeated keeps
 * the first. Order of first appearance is kept.
 */
export function mergeParams(parts) {
  const out = new Map();
  for (const p of parts.filter(Boolean))
    for (const kv of p.split("&")) {
      const at = kv.indexOf("=");
      const k = kv.slice(0, at);
      const v = kv.slice(at + 1);
      if (!out.has(k)) out.set(k, v);
      else if (k === "with_genres") out.set(k, `${out.get(k)},${v}`);
      else if (k === "vote_count.gte")
        out.set(k, String(Math.max(Number(out.get(k)), Number(v))));
    }
  if (out.has("with_genres"))
    out.set(
      "with_genres",
      [...new Set(out.get("with_genres").split(",").map(Number))]
        .sort((a, b) => a - b)
        .join(","),
    );
  return [...out].map(([k, v]) => `${k}=${v}`);
}

/** The active filters of a state, as [def, value] pairs. */
export const activeFilters = (filters = {}) =>
  FILTERS.filter((f) => f.active(filters[f.id])).map((f) => [f, filters[f.id]]);

/** The sort that actually applies (no "best match" without a query). */
export function effectiveSort(state) {
  const hasText = !!String(state.query || "").trim();
  const s = sortById[state.sort] ? state.sort : "relevance";
  if (s === "relevance" && (!hasText || state.filters?.person?.id))
    return "popular";
  return s;
}

/**
 * Plan a search.
 * @returns {
 *   mode: "people" | "credits" | "search" | "discover",
 *   sources: [{ media_type, paths }],   for usePagedFeed
 *   key: string,                        restart the feed when it changes
 *   sort: sort id,
 *   keep(item, ctx) → boolean           our-side filter for the grid
 * }
 */
export function planSearch(state, { now = today() } = {}) {
  const q = String(state.query || "").trim();
  const type = state.type || "all";
  const filters = state.filters || {};
  const sort = effectiveSort(state);
  const active = activeFilters(filters);
  const enc = encodeURIComponent(q);

  if (type === "person") {
    const sources = [
      {
        media_type: "person",
        paths: [q ? `/search/person?query=${enc}` : "/person/popular"],
      },
    ];
    return {
      mode: "people",
      sources,
      key: JSON.stringify(sources),
      sort,
      keep: () => true,
    };
  }

  const types = typesOf(type);
  const anime = type === "anime";
  const words = q.toLowerCase();
  const person = filters.person;
  let mode;
  let sources;
  if (person?.id) {
    // A person's credits are one complete list per type: everything else
    // (types, genres, text, …) is applied to it here.
    mode = "credits";
    sources = types.map((t) => ({
      media_type: t,
      paths: [`/person/${person.id}/${t}_credits`],
    }));
  } else if (q) {
    mode = "search";
    sources = types.map((t) => {
      const extra = active
        .map(([f, v]) => f.search?.(v, t))
        .filter(Boolean)
        .join("&");
      return {
        media_type: t,
        paths: [`/search/${t}?query=${enc}${extra ? `&${extra}` : ""}`],
      };
    });
  } else {
    mode = "discover";
    sources = [];
    for (const t of types) {
      const parts = active.map(([f, v]) => f.discover(v, t));
      if (parts.includes(false)) continue; // nothing of this type can match
      if (anime)
        parts.push(`with_genres=${ANIMATION}`, "with_original_language=ja");
      parts.push(sortById[sort].discover(t, now));
      const params = mergeParams(parts);
      sources.push({
        media_type: t,
        paths: [`/discover/${t}?${params.join("&")}`],
      });
    }
  }

  // Filters discover applied itself (a non-empty param) aren't re-checked.
  const ours =
    mode === "discover"
      ? active.filter(([f, v]) => !types.some((t) => f.discover(v, t)))
      : active;
  const keep = (item, ctx) =>
    (mode === "discover" || !anime || isAnimeContent(item)) &&
    (mode !== "credits" ||
      !words ||
      titleOf(item).toLowerCase().includes(words)) &&
    ours.every(([f, v]) => f.match(item, v, ctx));
  return { mode, sources, key: JSON.stringify(sources), sort, keep };
}

/** Sort loaded results; "relevance" keeps the source's order. Stable. */
export function sortResults(items, sort) {
  const cmp = sortById[sort]?.compare;
  return cmp ? [...items].sort(cmp) : items;
}

/**
 * A list we already have (a Home row's See all page, feedback.md): the
 * search page's type tabs, text, filters and sorts, all on our side. The
 * person filter needs TMDB, so it's ignored here. "row" keeps the row's
 * own order.
 */
export const ROW_TYPES = ["all", "movie", "tv", "anime"];
export const ROW_SORTS = [
  "row",
  "popular",
  "rating",
  "newest",
  "oldest",
  "title",
];

export function filterLoaded(items, state = {}, ctx = {}) {
  const type = ROW_TYPES.includes(state.type) ? state.type : "all";
  const types = typesOf(type);
  const words = String(state.query || "")
    .trim()
    .toLowerCase();
  const active = activeFilters(state.filters).filter(
    ([f]) => f.id !== "person",
  );
  const kept = items.filter(
    (i) =>
      types.includes(typeOfItem(i)) &&
      (type !== "anime" || isAnimeContent(i)) &&
      (!words || titleOf(i).toLowerCase().includes(words)) &&
      active.every(([f, v]) => f.match(i, v, ctx)),
  );
  return sortResults(kept, state.sort);
}
