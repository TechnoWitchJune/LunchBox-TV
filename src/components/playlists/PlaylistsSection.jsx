import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLibrary, libraryStore } from "../../store/library";
import { imgUrl } from "../../utils/api";
import { FilmIcon } from "../Icons";

/** Library page: the profile's own playlists, plus "New playlist". */
export default function PlaylistsSection({
  onOpen,
  sort = "manual",
  showTitle = true,
}) {
  const { t } = useTranslation();
  const playlists = useLibrary((s) => s.playlists);
  const items = useLibrary((s) => s.items);
  const meta = useLibrary((s) => s.meta);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  // Liked stays first; the rest sort.
  const liked = playlists.filter((p) => p.kind === "liked");
  const userLists = playlists.filter((p) => p.kind === "user");
  if (sort === "name")
    userLists.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  else if (sort === "size")
    userLists.sort(
      (a, b) => (items[b.id] || []).length - (items[a.id] || []).length,
    );

  const create = async () => {
    const clean = name.trim();
    if (!clean) return;
    const pl = await libraryStore.getState().createPlaylist(clean);
    setName("");
    setCreating(false);
    if (pl) onOpen(pl.id);
  };

  return (
    <div className="library-section">
      {showTitle && (
        <div className="library-section-title">{t("playlists.title")}</div>
      )}
      <div className="playlist-tiles">
        {[...liked, ...userLists].map((pl) => {
          const list = items[pl.id] || [];
          const posters = list
            .map((i) => meta[i.media_key]?.poster_path)
            .filter(Boolean)
            .slice(0, 4);
          return (
            <button
              key={pl.id}
              type="button"
              className="playlist-tile"
              data-playlist-kind={pl.kind}
              onClick={() => onOpen(pl.id)}
            >
              <span
                className={`playlist-tile-art playlist-tile-art-${Math.max(1, posters.length)}`}
              >
                {posters.length ? (
                  posters.map((p) => (
                    <img key={p} src={imgUrl(p, "w200")} alt="" />
                  ))
                ) : (
                  <span className="playlist-tile-empty">
                    <FilmIcon />
                  </span>
                )}
              </span>
              <span className="playlist-tile-name">
                {pl.kind === "liked" ? t("playlists.liked") : pl.name}
              </span>
              <span className="playlist-tile-count">
                {t("playlists.itemCount", { count: list.length })}
              </span>
            </button>
          );
        })}
        {creating ? (
          <div className="playlist-tile playlist-tile-form">
            <input
              className="apikey-input"
              autoFocus
              maxLength={80}
              placeholder={t("playlists.namePlaceholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") create();
                if (e.key === "Escape") setCreating(false);
                e.stopPropagation();
              }}
            />
            <div className="playlist-tile-form-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={create}
                disabled={!name.trim()}
              >
                {t("playlists.create")}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setCreating(false)}
              >
                {t("profiles.cancel")}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="playlist-tile playlist-tile-new"
            onClick={() => setCreating(true)}
          >
            <span className="playlist-tile-art playlist-tile-art-1">
              <span className="playlist-tile-empty">+</span>
            </span>
            <span className="playlist-tile-name">{t("playlists.newList")}</span>
          </button>
        )}
      </div>
    </div>
  );
}
