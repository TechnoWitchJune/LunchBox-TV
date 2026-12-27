import { useTranslation } from "react-i18next";
import { useLibrary, libraryStore } from "../store/library";
import { ThumbUpIcon, ThumbUpFillIcon } from "./Icons";

/**
 * Details-page thumbs up: outline when not liked, filled when the title is in
 * the profile's Liked playlist (see utils/ratings.js). TV is series-level.
 */
export default function LikeButton({ item, mediaType }) {
  const { t } = useTranslation();
  const key = `${mediaType}:${item.id}`;
  const liked = useLibrary((s) =>
    (s.items[s.likedId()] || []).some((i) => i.media_key === key),
  );
  const label = liked ? t("actions.likeRemove") : t("actions.likeAdd");
  return (
    <button
      type="button"
      className={`btn btn-secondary btn-like${liked ? " is-liked" : ""}`}
      data-like
      aria-pressed={liked}
      aria-label={label}
      title={label}
      onClick={() =>
        libraryStore.getState().toggleLike({ ...item, media_type: mediaType })
      }
    >
      {liked ? <ThumbUpFillIcon /> : <ThumbUpIcon />}
    </button>
  );
}
