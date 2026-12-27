import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import MediaCard from "../components/MediaCard";
import { useLibrary, libraryStore, playlistCards } from "../store/library";

/**
 * One playlist: play order, rename, delete. Reordering uses explicit
 * move buttons rather than drag-and-drop so it works with a controller.
 */
export default function PlaylistPage({
  id,
  onSelect,
  onBack,
  progress,
  watched,
  onMarkWatched,
  onMarkUnwatched,
}) {
  const { t } = useTranslation();
  const playlist = useLibrary((s) => s.playlists.find((p) => p.id === id));
  const items = useLibrary((s) => s.items[id]);
  const meta = useLibrary((s) => s.meta);
  const cards = useMemo(() => playlistCards(items, meta), [items, meta]);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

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
  const keys = cards.map((c) => c.media_key);
  const move = (idx, delta) => {
    const to = idx + delta;
    if (to < 0 || to >= keys.length) return;
    const next = [...keys];
    [next[idx], next[to]] = [next[to], next[idx]];
    libraryStore.getState().reorderPlaylist(id, next);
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
            {isWatchlist ? t("playlists.watchlist") : playlist.name}
          </div>
        )}
        <div className="library-sub">
          {t("playlists.itemCount", { count: cards.length })}
        </div>
        {!isWatchlist && !renaming && (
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
            {confirmDelete ? (
              <>
                <span className="playlist-confirm">
                  {t("playlists.deleteConfirm", { name: playlist.name })}
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    libraryStore.getState().deletePlaylist(id);
                    onBack();
                  }}
                >
                  {t("playlists.delete")}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setConfirmDelete(false)}
                >
                  {t("profiles.cancel")}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmDelete(true)}
              >
                {t("playlists.delete")}
              </button>
            )}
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
              <div key={item.media_key} className="playlist-entry">
                <MediaCard
                  item={item}
                  onClick={() => onSelect(item)}
                  progress={progress?.[pk] || 0}
                  watched={watched}
                  onMarkWatched={onMarkWatched}
                  onMarkUnwatched={onMarkUnwatched}
                />
                <div className="playlist-entry-controls">
                  <button
                    type="button"
                    className="playlist-entry-btn"
                    onClick={() => move(idx, -1)}
                    disabled={idx === 0}
                    aria-label={t("playlists.moveUp")}
                    title={t("playlists.moveUp")}
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    className="playlist-entry-btn"
                    onClick={() =>
                      libraryStore
                        .getState()
                        .removeFromPlaylist(id, item.media_key)
                    }
                    aria-label={t("playlists.remove")}
                    title={t("playlists.remove")}
                  >
                    ✕
                  </button>
                  <button
                    type="button"
                    className="playlist-entry-btn"
                    onClick={() => move(idx, 1)}
                    disabled={idx === cards.length - 1}
                    aria-label={t("playlists.moveDown")}
                    title={t("playlists.moveDown")}
                  >
                    ▶
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
