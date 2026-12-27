// The one obvious thing to do with a title (design §17.5 WP2): Play, Resume,
// Play next, Watch again. Pure: callers pass the profile's watch rows
// (library store `watch`, keyed by media_key) and, for a series, TMDB details
// when they have them.
//
//   movieAction(watch, id)                  → { kind, seconds?, minutesLeft? }
//   seriesAction(watch, id, details?)       → { kind, season, episode, ... }
//
// kind: "play" | "resume" | "playNext" | "watchAgain"
//
// Without details a series can only say play / resume (the quick-actions
// menu's short labels); the details page passes details and gets the exact
// episode.

import { isFinished } from "../store/library";

const minutesLeft = (w) =>
  w.duration_s > 0 && w.position_s > 0
    ? Math.max(1, Math.ceil((w.duration_s - w.position_s) / 60))
    : null;

/** Watching it now: a resume position not yet finished (rewatches too). */
export const isResumable = (w) => !!w && w.position_s > 0 && !isFinished(w);

export function movieAction(watch, id) {
  const w = watch?.[`movie:${id}`];
  if (isResumable(w)) {
    return {
      kind: "resume",
      seconds: w.position_s,
      minutesLeft: minutesLeft(w),
    };
  }
  if (isFinished(w)) return { kind: "watchAgain" };
  return { kind: "play" };
}

/** A show's episode rows, newest-played first. */
export function episodeRows(watch, id) {
  return Object.values(watch || {})
    .filter(
      (w) =>
        w.media_type === "tv" && w.tmdb_id === Number(id) && w.season != null,
    )
    .sort(
      (a, b) =>
        Math.max(b.last_played || 0, b.completed_at || 0) -
        Math.max(a.last_played || 0, a.completed_at || 0),
    );
}

/**
 * Aired regular episodes in order, from TMDB details: [{season, episode}].
 * Specials (season 0) are skipped; stops at last_episode_to_air when known.
 */
export function airedEpisodes(details) {
  const seasons = (details?.seasons || [])
    .filter((s) => s.season_number > 0 && s.episode_count > 0)
    .sort((a, b) => a.season_number - b.season_number);
  const last = details?.last_episode_to_air;
  const out = [];
  for (const s of seasons) {
    for (let e = 1; e <= s.episode_count; e++) {
      if (
        last &&
        (s.season_number > last.season_number ||
          (s.season_number === last.season_number && e > last.episode_number))
      ) {
        return out;
      }
      out.push({ season: s.season_number, episode: e });
    }
  }
  return out;
}

const cmp = (a, b) => a.season - b.season || a.episode - b.episode;

export function seriesAction(watch, id, details = null) {
  const rows = episodeRows(watch, id);
  const latest = rows[0];
  const aired = details ? airedEpisodes(details) : null;
  const first = aired?.[0] || { season: 1, episode: 1 };

  if (!latest) return { kind: "play", ...first };

  if (isResumable(latest)) {
    return {
      kind: "resume",
      season: latest.season,
      episode: latest.episode,
      seconds: latest.position_s,
      minutesLeft: minutesLeft(latest),
    };
  }

  // Without details we can't see where seasons end; let the page decide.
  if (!aired) return { kind: "play", season: null, episode: null };

  const done = new Set(
    rows.filter((w) => isFinished(w)).map((w) => `${w.season}:${w.episode}`),
  );
  const unwatched = (ep) => !done.has(`${ep.season}:${ep.episode}`);

  // The next unwatched episode after the one played last…
  const next = aired.find((ep) => cmp(ep, latest) > 0 && unwatched(ep));
  if (next) return { kind: "playNext", ...next };
  // …else the first one still unwatched (caught up, but skipped some)…
  const gap = aired.find(unwatched);
  if (gap) return { kind: "play", ...gap };
  // …else everything aired is watched.
  return { kind: "watchAgain", ...first };
}

/**
 * Button label. `short` is for menus: just Play / Resume (§17.5 WP1).
 * Long: "Play S1:E1", "Resume S1:E2 · 23 min left", "Play next: S1:E3",
 * "Resume · 42 min left", "Watch again".
 */
export function actionLabel(action, t, { short = false } = {}) {
  const resume = action.kind === "resume";
  if (short) return resume ? t("actions.resume") : t("actions.play");
  const ep =
    action.season != null
      ? t("actions.episodeCode", { s: action.season, e: action.episode })
      : null;
  const left =
    action.minutesLeft != null
      ? t("actions.minutesLeft", { count: action.minutesLeft })
      : null;
  switch (action.kind) {
    case "resume":
      return [ep ? `${t("actions.resume")} ${ep}` : t("actions.resume"), left]
        .filter(Boolean)
        .join(" · ");
    case "playNext":
      return t("actions.playNext", { ep });
    case "watchAgain":
      return t("actions.watchAgain");
    default:
      return ep ? `${t("actions.play")} ${ep}` : t("actions.play");
  }
}
