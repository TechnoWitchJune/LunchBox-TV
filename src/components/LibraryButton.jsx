import { useTranslation } from "react-i18next";
import { useLibrary, libraryStore } from "../store/library";
import {
  LibraryAddIcon,
  LibraryAddedIcon,
  BellIcon,
  BellFillIcon,
} from "./Icons";
import { isUnreleased } from "../utils/follow";
import { toast } from "../utils/toast";

/**
 * Details-page **Add to Library**: a book tilting onto a shelf, shelved
 * (filled) once the title is in your Library. Your Library is the profile's
 * system list with id `liked_<profileId>` (kept from when it was "Liked"; see
 * utils/ratings.js), shown as Library › All. TV is series-level. Adding a
 * series also follows it for new episodes (§16.3).
 *
 * Not out yet (a Coming Soon movie, a series that hasn't premiered): it's
 * **Notify me** (a bell) instead, which follows the title until it's out.
 * `details`: the page's TMDB details, if loaded.
 */
export default function LibraryButton({ item, mediaType, details = null }) {
  const full = { ...item, media_type: mediaType };
  if (isUnreleased(full, details)) return <NotifyButton item={full} />;
  return <AddToLibrary item={full} mediaType={mediaType} />;
}

function AddToLibrary({ item, mediaType }) {
  const { t } = useTranslation();
  const key = `${mediaType}:${item.id}`;
  const inLibrary = useLibrary((s) =>
    (s.items[s.likedId()] || []).some((i) => i.media_key === key),
  );
  const label = inLibrary
    ? t("actions.libraryRemove")
    : t("actions.libraryAdd");
  return (
    <button
      type="button"
      className={`btn btn-secondary btn-library${inLibrary ? " is-on" : ""}`}
      data-library-add
      aria-pressed={inLibrary}
      aria-label={label}
      title={label}
      onClick={() => {
        const now = libraryStore.getState().toggleLike(item);
        toast(
          now === "liked"
            ? t("actions.addedLibrary")
            : t("actions.removedLibrary"),
        );
      }}
    >
      {inLibrary ? <LibraryAddedIcon /> : <LibraryAddIcon />}
    </button>
  );
}

function NotifyButton({ item }) {
  const { t } = useTranslation();
  const key = `${item.media_type === "tv" ? "tv" : "movie"}:${item.id}`;
  const on = useLibrary((s) =>
    (s.items[s.followId()] || []).some((i) => i.media_key === key),
  );
  const label = on ? t("actions.notifyRemove") : t("actions.notifyAdd");
  return (
    <button
      type="button"
      className={`btn btn-secondary btn-library btn-notify${on ? " is-on" : ""}`}
      data-notify
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={() => {
        const now = libraryStore.getState().toggleNotify(item);
        toast(now ? t("actions.notifyOn") : t("actions.notifyOff"));
      }}
    >
      {on ? <BellFillIcon /> : <BellIcon />}
    </button>
  );
}
