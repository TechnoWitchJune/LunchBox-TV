// Inputs for the home page's "Recommended" row (design §8.4).
//
// Taste comes from the profile's whole watch record, weighted in ONE place
// (`tasteWeight`) so explicit ratings (§16.2) can replace the inference
// later as a local change:
//   - completion: finished titles count fully, a show more the more of it
//     you've watched, a half-watched movie about half;
//   - recency: weight halves every HALF_LIFE (old favourites still count);
//   - something you gave up on and removed from Continue Watching counts
//     little;
//   - your Library (the "liked" rating, utils/ratings.js) drives it: a
//     title in it outweighs anything inferred from history (1.5 against at
//     most 1.2), and a non-empty Library shows the row on its own;
//   - ratings, once they exist: neutral = 0.3, disliked = 0,
//     and a disliked title is ignored entirely: never a seed, never
//     suggested. It doesn't penalise similar titles (§16.2).
// The heaviest titles seed the row; their suggestions are merged by score
// (see pagedFeed `weightedMerge`), so a title several of your favourites
// point at comes first.

const DAY = 24 * 60 * 60 * 1000;
export const HALF_LIFE_MS = 45 * DAY;
export const RATING_WEIGHT = { liked: 1.5, neutral: 0.3, disliked: 0 };
const DISMISSED_FACTOR = 0.3;

/** Series-level title key: "movie_603", "tv_1396". */
export const titleKey = (type, id) => `${type === "tv" ? "tv" : "movie"}_${id}`;

/**
 * Taste weight of one title from its watch_state rows (one per movie, one
 * per episode). 0 means "not a taste signal".
 * @param rows    watch rows for this title
 * @param rating  "liked" | "neutral" | "disliked" | undefined
 */
export function tasteWeight(rows, { now = Date.now(), rating } = {}) {
  if (rating === "disliked") return 0;
  if (rating && RATING_WEIGHT[rating] != null) return RATING_WEIGHT[rating];
  // History is what this is built on: a row counts only while it's in
  // history *and* actually watched — finished, or part-way through. Removed
  // from history, or marked unwatched (which leaves 0% progress), it stops
  // counting at once.
  const live = rows.filter(
    (w) => w.in_history && (w.completed || (w.progress || 0) > 0),
  );
  if (!live.length) return 0;
  const isTV = live[0].media_type === "tv";
  const finished = live.filter((w) => w.completed).length;
  const best = Math.max(
    ...live.map((w) => (w.completed ? 100 : w.progress || 0)),
  );
  let completion;
  if (isTV) {
    // One finished episode is a taste; a dozen is a favourite.
    completion = finished
      ? Math.min(1, 0.5 + 0.05 * finished)
      : (best / 100) * 0.5;
  } else {
    completion = finished ? 1 : best / 100;
  }
  const last = Math.max(
    ...live.map((w) => Math.max(w.last_played || 0, w.completed_at || 0)),
  );
  const recency = Math.pow(0.5, Math.max(0, now - last) / HALF_LIFE_MS);
  const rewatched = live.some((w) => (w.play_count || 0) > 1) ? 1.2 : 1;
  const gaveUp =
    !finished && live.every((w) => w.dismissed_at > w.last_played)
      ? DISMISSED_FACTOR
      : 1;
  return completion * recency * rewatched * gaveUp;
}

/**
 * @param watch    store.watch: { [media_key]: watch_state row }
 * @param ratings  { "movie_603": "liked" | "neutral" | "disliked" } (§16.2;
 *                 empty until ratings exist)
 * @returns { seeds: [{ id, media_type, weight }...] heaviest first,
 *            exclude: Set<"type_id"> never suggested }
 */
export function recommendationInputs(
  watch = {},
  { count = 5, now = Date.now(), ratings = {} } = {},
) {
  const byTitle = new Map();
  for (const w of Object.values(watch)) {
    if (!w || w.tmdb_id == null) continue;
    const k = titleKey(w.media_type, w.tmdb_id);
    if (!byTitle.has(k)) byTitle.set(k, []);
    byTitle.get(k).push(w);
  }
  const weighted = [];
  // The row exists while something in history is watched or your Library
  // has something in it (user requests 2026-12-26, 2026-12-27).
  for (const [k, rows] of byTitle) {
    const base = tasteWeight(rows, { now });
    const weight = ratings[k]
      ? tasteWeight(rows, { now, rating: ratings[k] })
      : base;
    if (weight > 0)
      weighted.push({
        id: rows[0].tmdb_id,
        media_type: rows[0].media_type === "tv" ? "tv" : "movie",
        weight,
      });
  }
  // Library titles you never watched here seed alongside the watched ones.
  for (const [k, rating] of Object.entries(ratings)) {
    if (byTitle.has(k) || !(RATING_WEIGHT[rating] > 0)) continue;
    const [type, id] = k.split("_");
    weighted.push({
      id: Number(id),
      media_type: type,
      weight: RATING_WEIGHT[rating],
    });
  }
  weighted.sort((a, b) => b.weight - a.weight);

  // Never suggest what's in your history or marked watched, nor anything
  // rated (liked titles are known; disliked ones are unwanted). A title you
  // removed from history and never finished can come back.
  const exclude = new Set(Object.keys(ratings));
  for (const [k, rows] of byTitle)
    if (rows.some((w) => w.in_history || w.completed)) exclude.add(k);
  return { seeds: weighted.slice(0, count), exclude };
}
