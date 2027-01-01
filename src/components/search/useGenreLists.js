import { useEffect, useState } from "react";
import { tmdbFetch } from "../../utils/api";

/** TMDB's movie and TV genre lists (cached by tmdbFetch), for FilterBar. */
export function useGenreLists(apiKey, live) {
  const [lists, setLists] = useState({ movie: [], tv: [] });
  useEffect(() => {
    if (!live) return;
    let on = true;
    Promise.all(
      ["movie", "tv"].map((gt) =>
        tmdbFetch(`/genre/${gt}/list`, apiKey)
          .then((d) => d.genres || [])
          .catch(() => []),
      ),
    ).then(([movie, tv]) => on && setLists({ movie, tv }));
    return () => {
      on = false;
    };
  }, [apiKey, live]);
  return lists;
}
