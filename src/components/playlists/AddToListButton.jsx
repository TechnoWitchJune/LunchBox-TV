import { useEffect, useRef, useState } from "react";
import { useDialog } from "../../utils/useDialog";
import { useTranslation } from "react-i18next";
import { useLibrary, savedKeyOf } from "../../store/library";
import { legacyToMediaKey } from "../../utils/mediaKey";
import PlaylistPicker from "../quickActions/PlaylistPicker";

/**
 * "Add to list" on a title's detail page: toggle membership in each of the
 * profile's playlists, or create a new one with the title in it. The
 * watchlist has its own Save button, so it isn't listed here.
 */
export default function AddToListButton({ item }) {
  const { t } = useTranslation();
  const playlists = useLibrary((s) => s.playlists);
  const items = useLibrary((s) => s.items);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  const mediaKey = legacyToMediaKey(savedKeyOf(item));
  // Watch Later and Liked have their own toggles.
  const userLists = playlists.filter(
    (p) => p.kind === "user", // not the built-in lists (§16.3 adds hidden ones)
  );
  const inList = (id) =>
    (items[id] || []).some((i) => i.media_key === mediaKey);
  const count = userLists.filter((p) => inList(p.id)).length;

  // The dropdown is a dialog while open: Esc / B close it (focus goes back
  // to the button) and the pad stays inside it.
  const menuRef = useDialog(() => setOpen(false), {
    enabled: open,
    zIndex: false,
  });
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  if (!mediaKey) return null;
  return (
    <div className="add-to-list" ref={ref}>
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        ☰{" "}
        {count > 0
          ? t("playlists.inLists", { count })
          : t("actions.addToPlaylist")}
      </button>
      {open && (
        <div ref={menuRef} className="add-to-list-menu" role="menu">
          <PlaylistPicker item={item} itemClass="add-to-list-item" />
        </div>
      )}
    </div>
  );
}
