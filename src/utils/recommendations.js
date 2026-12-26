// Inputs for the home page's "Recommended" row (design §8.4 — the full
// weighted taste vector comes later; keep the inputs in one place so it's a
// local change).
//
// Seeds: what this profile played or finished recently. Titles marked
// watched without playing them here (seen elsewhere) count too, as does a
// show with any finished episode. Exclusions: everything played or watched.

const DAY = 24 * 60 * 60 * 1000;
export const SEED_WINDOW_MS = 30 * DAY;

const keyOf = (x) => `${x.media_type || "movie"}_${x.id}`;

/**
 * @param history        [{ id, media_type, watchedAt, ... }]  (store.history)
 * @param watchedTitles  [{ id, media_type, watchedAt }]       (store.watchedTitles)
 * @returns { seeds: [...up to `count`, newest first], exclude: Set<"type_id"> }
 */
export function recommendationInputs(
  history = [],
  watchedTitles = [],
  { count = 5, now = Date.now() } = {},
) {
  const since = now - SEED_WINDOW_MS;
  const candidates = [...history, ...watchedTitles]
    .filter((h) => h && h.id != null && h.watchedAt > since)
    .sort((a, b) => b.watchedAt - a.watchedAt);
  const seen = new Set();
  const seeds = [];
  for (const item of candidates) {
    const k = keyOf(item);
    if (seen.has(k)) continue;
    seen.add(k);
    seeds.push(item);
    if (seeds.length >= count) break;
  }
  const exclude = new Set([...history, ...watchedTitles].map(keyOf));
  return { seeds, exclude };
}
