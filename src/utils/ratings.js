// Taste ratings (design §16.2), in one place.
//
// Today the only rating is "liked", and it *is* membership of the profile's
// system "Liked" playlist (id `liked_<profileId>`): one source of truth that
// already syncs, backs up and merges like any playlist. The details-page
// Add to Library button and quick action both toggle it (the list is shown
// as Library › All; "Liked" is its internal name).
//
// When the planned like / neutral / dislike system lands, neutral and
// disliked live in their own `media_rating` table, and these rules keep the
// two in step:
//   - liking a title removes any neutral/disliked rating and adds it to Liked
//   - rating a title neutral or disliked removes it from Liked
//   - ratingsFor() merges both sources; Liked membership wins a tie
// Ratings are per title, not per episode, so a TV rating uses the series key.

/** The ratings key of a title: "movie_603", "tv_1396" (matches titleKey). */
export const ratingKey = (mediaType, id) =>
  `${mediaType === "tv" ? "tv" : "movie"}_${id}`;

/**
 * `{ ratingKey: "liked" | "neutral" | "disliked" }` from the Liked playlist's
 * items (and, later, the stored neutral/disliked ratings).
 */
export function ratingsFor(likedItems = [], stored = {}) {
  const out = { ...stored };
  for (const i of likedItems) out[ratingKey(i.media_type, i.tmdb_id)] = "liked";
  return out;
}
