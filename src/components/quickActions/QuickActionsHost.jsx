import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQuickActions, quickActionsStore } from "../../store/quickActions";
import { useLibrary, libraryStore } from "../../store/library";
import {
  titleActions,
  trailerKeyOf,
  mediaTypeOfItem,
} from "../../utils/titleActions";
import {
  seriesAction,
  episodeRows,
  airedEpisodes,
} from "../../utils/primaryAction";
import { withIntent } from "../../utils/intent";
import { tmdbFetch } from "../../utils/api";
import { isElectron } from "../../utils/storage";
import QuickActionsMenu from "./QuickActionsMenu";
import PlaylistPicker from "./PlaylistPicker";
import TrailerModal from "../TrailerModal";
import { isUnreleased } from "../../utils/follow";

export const DELETE_DOWNLOAD_EVENT = "lunchbox:delete-download";

const detailsCache = new Map();
function fetchDetails(type, id, apiKey) {
  const k = `${type}:${id}`;
  if (!detailsCache.has(k)) {
    detailsCache.set(
      k,
      tmdbFetch(
        `/${type}/${id}?append_to_response=videos&include_video_language=en,null`,
        apiKey,
      ).catch((e) => {
        detailsCache.delete(k);
        throw e;
      }),
    );
  }
  return detailsCache.get(k);
}

/**
 * The app's single quick-actions menu (design §17.5 WP1). Mounted once in
 * App; opened through store/quickActions (see ./triggers.js).
 */
export default function QuickActionsHost({
  apiKey,
  navigate,
  toggleSave,
  showToast,
}) {
  const { t } = useTranslation();
  const open = useQuickActions((s) => s.open);
  const watch = useLibrary((s) => s.watch);
  const saved = useLibrary((s) => s.saved);
  const likedItems = useLibrary((s) => s.items[s.likedId()]);
  const notifyItems = useLibrary((s) => s.items[s.followId()]);
  const [details, setDetails] = useState(null);
  const [trailer, setTrailer] = useState(null); // { key, title }

  const item = open?.item;
  const type = item ? mediaTypeOfItem(item) : null;
  const close = () => quickActionsStore.getState().close();

  // Details (trailer, series episode list) load in the background; the menu
  // shows at once and gains "Watch trailer" when they arrive.
  useEffect(() => {
    setDetails(null);
    if (!item || !apiKey) return;
    let live = true;
    fetchDetails(type, item.id, apiKey)
      .then((d) => live && setDetails(d))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [item, type, apiKey]);

  const groups = useMemo(() => {
    if (!open) return [];
    const reasons = {
      restricted: t("actions.reasonRestricted"),
      unreleased: t("actions.reasonUnreleased"),
    };
    return titleActions(item, {
      surface: open.surface,
      watch,
      saved,
      notify: (notifyItems || []).some(
        (i) => i.media_key === `${type}:${item.id}`,
      ),
      liked: (likedItems || []).some(
        (i) => i.media_key === `${type}:${item.id}`,
      ),
      details,
      restricted: !!open.extra?.restricted,
      unreleased: isUnreleased({ ...item, media_type: type }, details),
      canDownload: isElectron,
      downloaded: !!open.extra?.downloadId,
    }).map((g) =>
      g.map((a) => ({
        ...a,
        label: t(`actions.${a.label}`),
        hint: a.reason ? reasons[a.reason] : undefined,
        submenu:
          a.id === "addToPlaylist"
            ? () => <PlaylistPicker item={{ ...item, media_type: type }} />
            : undefined,
      })),
    );
  }, [open, item, type, watch, saved, likedItems, notifyItems, details, t]);

  const run = async (id) => {
    const lib = libraryStore.getState();
    const full = { ...item, media_type: type };
    const page = type === "tv" ? "tv" : "movie";
    close();
    switch (id) {
      case "play":
        return navigate(page, withIntent(full, { action: "play" }));
      case "startOver": {
        if (type === "movie") {
          lib.saveProgress(`movie_${item.id}`, 0, { seconds: 0 });
          return navigate(page, withIntent(full, { action: "play" }));
        }
        const a = seriesAction(lib.watch, item.id);
        if (a.season != null)
          lib.saveProgress(`tv_${item.id}_s${a.season}e${a.episode}`, 0, {
            seconds: 0,
          });
        return navigate(
          page,
          withIntent(full, {
            action: "play",
            season: a.season,
            episode: a.episode,
          }),
        );
      }
      case "details":
        return navigate(page, full);
      case "trailer": {
        const key = trailerKeyOf(details);
        if (key) setTrailer({ key, title: item.title || item.name });
        return;
      }
      case "download":
        return navigate(page, withIntent(full, { action: "download" }));
      case "deleteDownload":
        window.dispatchEvent(
          new CustomEvent(DELETE_DOWNLOAD_EVENT, {
            detail: { id: open.extra.downloadId },
          }),
        );
        return;
      case "watchLaterAdd":
      case "watchLaterRemove":
        return toggleSave(full);
      case "libraryAdd":
        lib.toggleLike(full);
        return showToast(t("actions.addedLibrary"));
      case "notifyAdd":
        lib.toggleNotify(full);
        return showToast(t("actions.notifyOn"));
      case "notifyRemove": {
        const before = lib.playlistKeys(lib.followId());
        lib.toggleNotify(full);
        return showToast(t("actions.notifyOff"), {
          label: t("actions.undo"),
          run: () =>
            libraryStore
              .getState()
              .restoreToPlaylist(lib.followId(), full, before),
        });
      }
      case "libraryRemove": {
        const before = lib.playlistKeys(lib.likedId());
        lib.toggleLike(full);
        return showToast(t("actions.removedLibrary"), {
          label: t("actions.undo"),
          run: () =>
            libraryStore
              .getState()
              .restoreToPlaylist(lib.likedId(), full, before),
        });
      }
      case "markWatched": {
        if (type === "movie") return lib.markWatched(`movie_${item.id}`, full);
        let d = details;
        try {
          d = d || (await fetchDetails("tv", item.id, apiKey));
        } catch {
          return showToast(t("actions.failed"));
        }
        lib.markManyWatched(
          airedEpisodes(d).map(
            (e) => `tv_${item.id}_s${e.season}e${e.episode}`,
          ),
          full,
        );
        return showToast(t("actions.seriesMarkedWatched"));
      }
      case "markUnwatched": {
        if (type === "movie") return lib.markUnwatched(`movie_${item.id}`);
        lib.markManyUnwatched(
          episodeRows(lib.watch, item.id)
            .filter((w) => w.completed)
            .map((w) => `tv_${item.id}_s${w.season}e${w.episode}`),
        );
        return;
      }
      case "dismissContinue": {
        const keys =
          type === "movie"
            ? [`movie:${item.id}`]
            : episodeRows(lib.watch, item.id).map((w) => w.media_key);
        lib.dismissFromContinue(keys);
        return showToast(t("actions.dismissedContinue"), {
          label: t("actions.undo"),
          run: () => libraryStore.getState().dismissFromContinue(keys, true),
        });
      }
      case "removeHistory": {
        lib.removeHistory(full);
        return showToast(t("actions.removedHistory"), {
          label: t("actions.undo"),
          run: () => libraryStore.getState().restoreHistory(full),
        });
      }
      case "removeFromPlaylist": {
        const pid = open.extra?.playlistId;
        if (!pid) return;
        const mk = type === "tv" ? `tv:${item.id}` : `movie:${item.id}`;
        const prev = (lib.items[pid] || []).find((i) => i.media_key === mk);
        const before = lib.playlistKeys(pid);
        lib.removeFromPlaylist(pid, mk);
        return showToast(t("actions.removedFromPlaylist"), {
          label: t("actions.undo"),
          run: () =>
            prev &&
            libraryStore.getState().restoreToPlaylist(pid, full, before),
        });
      }
      default:
        return;
    }
  };

  return (
    <>
      {open && (
        <QuickActionsMenu
          key={`${type}:${item.id}:${open.surface}`}
          anchor={open.anchor}
          title={item.title || item.name}
          groups={groups}
          onSelect={run}
          onClose={close}
          returnFocus={open.returnFocus}
        />
      )}
      {trailer && (
        <TrailerModal
          trailerKey={trailer.key}
          title={trailer.title}
          onClose={() => setTrailer(null)}
        />
      )}
    </>
  );
}
