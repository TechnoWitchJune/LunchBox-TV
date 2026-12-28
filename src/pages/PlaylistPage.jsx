import { useMemo, useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import MediaCard from "../components/MediaCard";
import ReorderButtons, { moveItem } from "../components/ReorderButtons";
import { useLibrary, libraryStore, playlistCards } from "../store/library";
import { useDragReorder } from "../utils/useDragReorder";
import { toast } from "../utils/toast";

/**
 * One playlist: play order, rename, delete. Reorder mode is the app-wide
 * idiom (§17.5 WP7): Move up/down for the pad, drag for the mouse.
 * Removing a title or deleting the list can be undone from the toast.
 */
export default function PlaylistPage({
  id,
  onSelect,
  onBack,
  progress,
  watched,
}) {
  const { t } = useTranslation();
  const playlist = useLibrary((s) => s.playlists.find((p) => p.id === id));
  const items = useLibrary((s) => s.items[id]);
  const meta = useLibrary((s) => s.meta);
  const cards = useMemo(() => playlistCards(items, meta), [items, meta]);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const [reorder, setReorder] = useState(false);
  const keys = useMemo(() => cards.map((c) => c.media_key), [cards]);
  const commitOrder = useCallback(
    (next) => libraryStore.getState().reorderPlaylist(id, next),
    [id],
  );
  const dragProps = useDragReorder(keys, commitOrder, reorder);

  if (!playlist) {
    return (
      <div className="fade-in library-header">
        <div className="library-title">{t("playlists.notFound")}</div>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          {t("playlists.back")}
        </button>
      </div>
    );
  }

  const isWatchlist = playlist.kind === "watchlist";
  // System lists (Watch Later, Liked) can't be renamed or deleted.
  const isSystem = isWatchlist || playlist.kind === "liked";

  const removeItem = (item) => {
    const lib = libraryStore.getState();
    const before = lib.playlistKeys(id);
    lib.removeFromPlaylist(id, item.media_key);
    toast(t("actions.removedFromPlaylist"), {
      label: t("actions.undo"),
      run: () => libraryStore.getState().restoreToPlaylist(id, item, before),
    });
  };

  const deleteList = () => {
    const name = playlist.name;
    const snapshot = cards;
    libraryStore.getState().deletePlaylist(id);
    onBack();
    toast(t("playlists.deleted", { name }), {
      label: t("actions.undo"),
      run: async () => {
        const lib = libraryStore.getState();
        const pl = await lib.createPlaylist(name);
        if (!pl) return;
        for (const item of snapshot) await lib.addToPlaylist(pl.id, item);
      },
    });
  };

  const saveName = async () => {
    if (name.trim()) await libraryStore.getState().renamePlaylist(id, name);
    setRenaming(false);
  };

  return (
    <div className="fade-in">
      <div className="library-header playlist-header">
        {renaming ? (
          <div className="playlist-rename">
            <input
              className="apikey-input"
              autoFocus
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveName();
                if (e.key === "Escape") setRenaming(false);
                e.stopPropagation();
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={saveName}
            >
              {t("profiles.save")}
            </button>
          </div>
        ) : (
          <div className="library-title">
            {isWatchlist
              ? t("playlists.watchlist")
              : playlist.kind === "liked"
                ? t("playlists.liked")
                : playlist.name}
          </div>
        )}
        <div className="library-sub">
          {t("playlists.itemCount", { count: cards.length })}
        </div>
        {!isSystem && !renaming && (
          <div className="playlist-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setName(playlist.name);
                setRenaming(true);
              }}
            >
              {t("playlists.rename")}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              data-delete-playlist
              onClick={deleteList}
            >
              {t("playlists.delete")}
            </button>
          </div>
        )}
        {cards.length > 1 && !renaming && (
          <div className="playlist-actions">
            <button
              type="button"
              className={`btn ${reorder ? "btn-secondary btn-chosen" : "btn-secondary"} library-reorder-toggle`}
              aria-pressed={reorder}
              onClick={() => setReorder((r) => !r)}
            >
              {reorder ? t("library.reorderDone") : t("library.reorder")}
            </button>
          </div>
        )}
      </div>

      {cards.length === 0 ? (
        <div className="library-sub playlist-empty">{t("playlists.empty")}</div>
      ) : (
        <div className="cards-grid">
          {cards.map((item, idx) => {
            const pk = `${item.media_type}_${item.id}`;
            return (
              <div
                key={item.media_key}
                className={`library-tile playlist-entry${reorder ? " library-tile--reorder" : ""}`}
                {...dragProps(item.media_key, idx)}
              >
                <MediaCard
                  item={item}
                  surface="playlist"
                  qaExtra={{ playlistId: id }}
                  onClick={() => onSelect(item)}
                  progress={progress?.[pk] || 0}
                  watched={watched}
                />
                {reorder ? (
                  <ReorderButtons
                    index={idx}
                    count={cards.length}
                    label={item.title || ""}
                    onMove={(from, to) => commitOrder(moveItem(keys, from, to))}
                  />
                ) : (
                  <button
                    type="button"
                    className="library-remove"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeItem(item);
                    }}
                    aria-label={`${t("playlists.remove")}: ${item.title || ""}`}
                    title={t("playlists.remove")}
                  >
                    ✕
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
