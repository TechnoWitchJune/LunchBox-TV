// The quick-actions model (design §17.5 WP1): what the menu for one title
// offers on one surface. Pure; the QuickActions host renders the groups and
// runs the chosen id.
//
//   titleActions(item, ctx) → [[action, …], …]   (groups, empty ones dropped)
//   action = { id, label, disabled?, reason?, submenu? }
//
// `label` is an i18n key under `actions.`; the host translates.
//
// ctx:
//   surface      "home" | "continue" | "history" | "playlist" | "watchLater"
//                | "downloads" | "search" | "library"
//   watch        library store `watch` (media_key → row)
//   saved        library store `saved` (legacy key → card) — Watch Later
//   liked        the title is in the Liked playlist
//   notify       "Notify me" is on (only offered, in place of Like, when
//                the title is unreleased: §16.3)
//   details      TMDB details if loaded (videos appended): trailer + series
//                watched state; optional
//   restricted   age-restricted for this profile
//   unreleased   not out yet
//   canDownload  downloads are possible here (desktop app)
//   downloaded   on the Downloads surface: the download exists

import { isFinished } from "../store/library";
import {
  movieAction,
  seriesAction,
  episodeRows,
  airedEpisodes,
  isResumable,
} from "./primaryAction";

export const mediaTypeOfItem = (item) =>
  item.media_type || (item.first_air_date || item.name ? "tv" : "movie");

/** A YouTube trailer key from details with `videos` appended, else null. */
export function trailerKeyOf(details) {
  const vids = details?.videos?.results || [];
  const yt = vids.filter((v) => v.site === "YouTube");
  const pick =
    yt.find((v) => v.type === "Trailer" && v.official) ||
    yt.find((v) => v.type === "Trailer") ||
    yt.find((v) => v.type === "Teaser");
  return pick?.key ?? null;
}

/**
 * Whether the whole series counts as watched: with details, every aired
 * episode finished; without, some finished and none started since.
 */
export function isSeriesWatched(watch, id, details) {
  const rows = episodeRows(watch, id);
  if (!rows.length) return false;
  if (details) {
    const aired = airedEpisodes(details);
    if (!aired.length) return false;
    const done = new Set(
      rows.filter(isFinished).map((w) => `${w.season}:${w.episode}`),
    );
    return aired.every((a) => done.has(`${a.season}:${a.episode}`));
  }
  return isFinished(rows[0]) && !rows.some(isResumable);
}

export function titleActions(item, ctx = {}) {
  const {
    surface = "home",
    watch = {},
    saved = {},
    liked = false,
    notify = false,
    details = null,
    restricted = false,
    unreleased = false,
    canDownload = false,
    downloaded = false,
  } = ctx;
  const type = mediaTypeOfItem(item);
  const primary =
    type === "tv" ? seriesAction(watch, item.id) : movieAction(watch, item.id);
  const inProgress = primary.kind === "resume";
  const blocked = restricted ? "restricted" : unreleased ? "unreleased" : null;

  const play = [
    {
      id: "play",
      label: inProgress ? "resume" : "play",
      ...(blocked && { disabled: true, reason: blocked }),
    },
  ];
  if (inProgress && !blocked)
    play.push({ id: "startOver", label: "startOver" });
  play.push({ id: "details", label: "details" });
  if (trailerKeyOf(details)) play.push({ id: "trailer", label: "trailer" });
  if (surface === "downloads" && downloaded) {
    play.push({ id: "deleteDownload", label: "deleteDownload" });
  } else if (canDownload && !blocked && surface !== "downloads") {
    play.push({ id: "download", label: "download" });
  }

  const isSaved = !!saved[`${type}_${item.id}`];
  const lists = [
    isSaved
      ? { id: "watchLaterRemove", label: "watchLaterRemove" }
      : { id: "watchLaterAdd", label: "watchLaterAdd" },
    // Not out yet: Notify me in place of 👍 (§16.3).
    unreleased
      ? notify
        ? { id: "notifyRemove", label: "notifyRemove" }
        : { id: "notifyAdd", label: "notifyAdd" }
      : liked
        ? { id: "libraryRemove", label: "libraryRemove" }
        : { id: "libraryAdd", label: "libraryAdd" },
    { id: "addToPlaylist", label: "addToPlaylist", submenu: true },
  ];

  const watched =
    type === "tv"
      ? isSeriesWatched(watch, item.id, details)
      : !!watch[`movie:${item.id}`]?.completed;
  const progress = [
    watched
      ? { id: "markUnwatched", label: "markUnwatched" }
      : {
          id: "markWatched",
          label: "markWatched",
          ...(unreleased && { disabled: true, reason: "unreleased" }),
        },
  ];
  if (surface === "continue")
    progress.push({ id: "dismissContinue", label: "dismissContinue" });
  if (surface === "history")
    progress.push({ id: "removeHistory", label: "removeHistory" });
  if (surface === "playlist")
    progress.push({ id: "removeFromPlaylist", label: "removeFromPlaylist" });

  return [play, lists, progress].filter((g) => g.length);
}
