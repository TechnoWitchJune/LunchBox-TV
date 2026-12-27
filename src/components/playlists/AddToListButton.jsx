import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLibrary, libraryStore, savedKeyOf } from "../../store/library";
import { legacyToMediaKey } from "../../utils/mediaKey";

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
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const ref = useRef(null);

  const mediaKey = legacyToMediaKey(savedKeyOf(item));
  const userLists = playlists.filter((p) => p.kind !== "watchlist");
  const inList = (id) =>
    (items[id] || []).some((i) => i.media_key === mediaKey);
  const count = userLists.filter((p) => inList(p.id)).length;

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = (pl) => {
    const lib = libraryStore.getState();
    if (inList(pl.id)) lib.removeFromPlaylist(pl.id, mediaKey);
    else lib.addToPlaylist(pl.id, item);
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
          : t("playlists.addToList")}
      </button>
      {open && (
        <div className="add-to-list-menu" role="menu">
          {userLists.length === 0 && !creating && (
            <div className="add-to-list-empty">{t("playlists.none")}</div>
          )}
          {userLists.map((pl) => (
            <button
              key={pl.id}
              type="button"
              role="menuitemcheckbox"
              aria-checked={inList(pl.id)}
              className="add-to-list-item"
              onClick={() => toggle(pl)}
            >
              <span className="add-to-list-check">
                {inList(pl.id) ? "✓" : ""}
              </span>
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
                  e.stopPropagation();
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
              className="add-to-list-item add-to-list-create"
              onClick={() => setCreating(true)}
            >
              + {t("playlists.newList")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
