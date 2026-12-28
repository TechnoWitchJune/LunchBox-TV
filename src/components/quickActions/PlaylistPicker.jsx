import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLibrary, libraryStore, savedKeyOf } from "../../store/library";
import { legacyToMediaKey } from "../../utils/mediaKey";
import { toast } from "../../utils/toast";

/**
 * Toggle a title in each of the profile's playlists, or create a new one
 * with it in. Used by "Add to playlist…" in the quick-actions menu and the
 * details pages. Watch Later has its own toggle, so it isn't listed.
 */
export default function PlaylistPicker({ item, itemClass = "qa-item" }) {
  const { t } = useTranslation();
  const playlists = useLibrary((s) => s.playlists);
  const items = useLibrary((s) => s.items);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  const mediaKey = legacyToMediaKey(savedKeyOf(item));
  // Watch Later and Liked have their own toggles.
  const userLists = playlists.filter(
    (p) => p.kind === "user", // not the built-in lists (§16.3 adds hidden ones)
  );
  const inList = (id) =>
    (items[id] || []).some((i) => i.media_key === mediaKey);

  const toggle = (pl) => {
    const lib = libraryStore.getState();
    if (inList(pl.id)) {
      const before = lib.playlistKeys(pl.id);
      lib.removeFromPlaylist(pl.id, mediaKey);
      toast(t("actions.removedFromPlaylist"), {
        label: t("actions.undo"),
        run: () =>
          libraryStore.getState().restoreToPlaylist(pl.id, item, before),
      });
    } else lib.addToPlaylist(pl.id, item);
  };

  const create = async () => {
    const clean = name.trim();
    if (!clean) return;
    const pl = await libraryStore.getState().createPlaylist(clean);
    if (pl) libraryStore.getState().addToPlaylist(pl.id, item);
    setName("");
    setCreating(false);
  };

  if (!mediaKey) return null;
  return (
    <div className="playlist-picker" role="group">
      {userLists.length === 0 && !creating && (
        <div className="add-to-list-empty">{t("playlists.none")}</div>
      )}
      {userLists.map((pl) => (
        <button
          key={pl.id}
          type="button"
          role="menuitemcheckbox"
          aria-checked={inList(pl.id)}
          className={itemClass}
          onClick={() => toggle(pl)}
        >
          <span className="add-to-list-check">{inList(pl.id) ? "✓" : ""}</span>
          {pl.name}
        </button>
      ))}
      {creating ? (
        <div className="add-to-list-new">
          <input
            className="apikey-input"
            autoFocus
            maxLength={80}
            placeholder={t("playlists.namePlaceholder")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") create();
              if (e.key !== "Escape" && e.key !== "Tab") e.stopPropagation();
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={create}
            disabled={!name.trim()}
          >
            {t("playlists.create")}
          </button>
        </div>
      ) : (
        <button
          type="button"
          className={`${itemClass} add-to-list-create`}
          onClick={() => setCreating(true)}
        >
          + {t("playlists.newList")}
        </button>
      )}
    </div>
  );
}
