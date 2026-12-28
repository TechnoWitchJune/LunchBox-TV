// Follows (design §16.3), app-wide: check TMDB for news at startup and every
// few hours, announce what's new in one toast (each item once), and offer
// to like a show once you've caught up with it.
import { useEffect, useRef } from "react";
import i18n from "../i18n";
import { tmdbFetch } from "./api";
import { storage, STORAGE_KEYS } from "./storage";
import { toast } from "./toast";
import {
  CHECK_EVERY_MS,
  getFollowInfo,
  getFollowState,
  refreshFollows,
  updateFollowState,
  useFollowed,
} from "../store/follow";
import { libraryStore, useLibrary } from "../store/library";
import { sessionStore } from "../store/session";
import {
  SEEN_PCT,
  followNews,
  followedTitles,
  markAnnounced,
  markAsked,
  newsToastText,
  unannounced,
  wasAsked,
} from "./follow";

const t = (k, o) => i18n.t(k, o);

function currentFollowed() {
  const s = libraryStore.getState();
  return followedTitles({
    liked: s.items[s.likedId()] || [],
    notify: s.items[s.followId()] || [],
    mute: s.items[s.muteId()] || [],
  });
}

function announce(onOpenNews) {
  const followed = currentFollowed();
  const { fresh } = followNews(
    followed,
    getFollowInfo(),
    libraryStore.getState().watch,
    getFollowState(),
  );
  const todo = unannounced(fresh, getFollowState());
  if (!todo.length) return;
  updateFollowState((s) => markAnnounced(s, todo));
  toast(newsToastText(todo, t), {
    label: t("library.news.view"),
    run: onOpenNews,
  });
  // The OS notification too, if that setting is on (it's on by default).
  const pref = storage.get(STORAGE_KEYS.NOTIFY_NEW_EPISODE);
  if (pref !== false && pref !== 0 && window.electron?.showNotification) {
    window.electron.showNotification({
      title: t("app.notify.newEpisodesTitle"),
      body: newsToastText(todo, t),
      silent: false,
    });
  }
}

const isKid = () => {
  const s = sessionStore.getState();
  return !!s.profiles?.find((p) => p.id === s.activeProfileId)?.is_kid;
};

export function useFollowChecks({ apiKey, ready, offline, onOpenNews }) {
  const followed = useFollowed();
  const followedKey = followed.map((f) => f.media_key).join(",");
  const profileId = useLibrary((s) => s.profileId);
  const openRef = useRef(onOpenNews);
  openRef.current = onOpenNews;

  // Check (startup, a few seconds in; then every few hours), then announce.
  useEffect(() => {
    if (!ready || !apiKey || offline || !profileId) return;
    let cancelled = false;
    const run = () =>
      refreshFollows(currentFollowed(), apiKey)
        .catch(() => {})
        .then(() => {
          if (!cancelled) announce(() => openRef.current?.());
        });
    const first = setTimeout(run, 1500);
    const every = setInterval(run, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(every);
    };
  }, [ready, apiKey, offline, profileId, followedKey]);

  // Caught up with a show you haven't liked (its latest aired episode, 75%
  // watched): offer once to like it, so its new episodes reach you.
  useEffect(() => {
    if (!apiKey) return;
    return libraryStore.subscribe((s, prev) => {
      if (s.watch === prev.watch || s.profileId !== prev.profileId) return;
      for (const [key, w] of Object.entries(s.watch)) {
        if (w.media_type !== "tv" || w.season == null) continue;
        const was = prev.watch[key];
        const seen = (r) => !!r && (!!r.completed || r.progress >= SEEN_PCT);
        if (!seen(w) || seen(was)) continue;
        suggestLike(w, apiKey);
      }
    });
  }, [apiKey]);
}

async function suggestLike(w, apiKey) {
  const lib = libraryStore.getState();
  const showKey = `tv:${w.tmdb_id}`;
  const show = { id: w.tmdb_id, media_type: "tv" };
  if (isKid() || lib.isLiked(show) || wasAsked(getFollowState(), showKey))
    return;
  let d;
  try {
    d = await tmdbFetch(`/tv/${w.tmdb_id}`, apiKey);
  } catch {
    return;
  }
  const last = d?.last_episode_to_air;
  if (
    !last ||
    last.season_number !== w.season ||
    last.episode_number !== w.episode
  )
    return;
  if (wasAsked(getFollowState(), showKey)) return;
  updateFollowState((s) => markAsked(s, showKey));
  const title = d.name || lib.meta[showKey]?.title || "";
  toast(t("library.news.suggestLike", { title }), {
    label: t("library.news.like"),
    run: () => {
      const now = libraryStore.getState();
      if (!now.isLiked(show))
        now.toggleLike({ ...show, name: title, poster_path: d.poster_path });
    },
  });
}
