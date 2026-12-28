// Taste signal for recommendations, in one place.
//
// The only rating is "liked", and it *is* membership of the profile's
// system "Liked" playlist (id `liked_<profileId>`): one source of truth that
// already syncs, backs up and merges like any playlist. The details-page
// Add to Library button and quick action both toggle it (the list is shown
// as Library › All; "Liked" is its internal name).
//
// The like / neutral / dislike ratings of design §16.2 are not being built
// (decided 2026-12-27): your Library is the taste signal. `stored` below is
// a leftover from that plan and is always empty.
// Ratings are per title, not per episode, so a TV rating uses the series key.

/** The ratings key of a title: "movie_603", "tv_1396" (matches titleKey). */
export const ratingKey = (mediaType, id) =>
  `${mediaType === "tv" ? "tv" : "movie"}_${id}`;

/**
 * `{ ratingKey: "liked" | "neutral" | "disliked" }` from the Liked playlist's
 * items (`stored`: unused since §16.2 was dropped).
 */
export function ratingsFor(likedItems = [], stored = {}) {
  const out = { ...stored };
  for (const i of likedItems) out[ratingKey(i.media_type, i.tmdb_id)] = "liked";
  return out;
}
