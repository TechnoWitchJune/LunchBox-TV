// Library → New Episodes (design §16.3): what's new from what you follow
// (liked series, "Notify me" titles), what's coming up, and the follows
// themselves (mute a liked series; stop notifying for a Notify-me title).
import { useTranslation } from "react-i18next";
import MediaCard from "../MediaCard";
import { imgUrl } from "../../utils/api";
import { withIntent } from "../../utils/intent";
import { dayOf, daysSince, newsKeys, setDismissed } from "../../utils/follow";
import { updateFollowState } from "../../store/follow";
import { useLibrary, libraryStore } from "../../store/library";
import { toast } from "../../utils/toast";
import { BellOffIcon, BellIcon } from "../Icons";

const EMPTY = [];
const typeOf = (key) => (key.startsWith("tv:") ? "tv" : "movie");

/** A title card's item from a follow entry (TMDB summary, else library meta). */
const asItem = (e, meta) => {
  const m = meta[e.media_key] || {};
  const title = e.title || m.title || "";
  return {
    id: e.tmdb_id,
    media_type: e.media_type,
    title,
    name: title,
    poster_path: e.poster_path || m.poster_path || null,
  };
};

export default function NewEpisodesPanel({
  news,
  sort = "recent",
  filter = "all",
  onSelect,
  watched,
}) {
  const { t, i18n } = useTranslation();
  const meta = useLibrary((s) => s.meta);
  const liked = useLibrary((s) => s.items[s.likedId()] || EMPTY);
  const mute = useLibrary((s) => s.items[s.muteId()] || EMPTY);
  const lang = i18n.language;

  const date = (d) =>
    d
      ? new Date(dayOf(d)).toLocaleDateString(lang, {
          month: "short",
          day: "numeric",
          ...(new Date(dayOf(d)).getFullYear() !== new Date().getFullYear() && {
            year: "numeric",
          }),
        })
      : t("library.news.tba");
  const ago = (d) => {
    const days = daysSince(d);
    return days <= 0
      ? t("library.news.today")
      : days === 1
        ? t("library.news.yesterday")
        : t("library.news.daysAgo", { count: days });
  };
  const code = (s, e) => t("actions.episodeCode", { s, e });

  const shown = (list) => {
    const out =
      filter === "all"
        ? [...list]
        : list.filter((e) => e.media_type === filter);
    if (sort === "title")
      out.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
    return out;
  };
  const fresh = shown(news.fresh);
  const upcoming = shown(news.upcoming);

  const dismiss = (entry) => {
    const keys = newsKeys([entry]);
    updateFollowState((s) => setDismissed(s, keys, true));
    toast(t("library.news.removed"), {
      label: t("actions.undo"),
      run: () => updateFollowState((s) => setDismissed(s, keys, false)),
    });
  };

  // Following: every followed title, plus liked series that are muted.
  const muted = new Set(mute.map((i) => i.media_key));
  const following = [
    ...news.followed,
    ...liked
      .filter((i) => i.media_type === "tv" && muted.has(i.media_key))
      .map((i) => ({ ...i, via: "liked", muted: true })),
  ].map((f) => ({
    ...f,
    ...asItem({ ...f, ...(news.info[f.media_key] || {}) }, meta),
  }));
  following.sort((a, b) => (a.title || "").localeCompare(b.title || ""));

  const toggleFollow = (f) => {
    const lib = libraryStore.getState();
    const item = { id: f.tmdb_id, media_type: f.media_type, title: f.title };
    if (f.via === "notify") {
      const before = lib.playlistKeys(lib.followId());
      lib.toggleNotify(item);
      toast(t("actions.notifyOff"), {
        label: t("actions.undo"),
        run: () =>
          libraryStore
            .getState()
            .restoreToPlaylist(lib.followId(), item, before),
      });
    } else {
      const now = lib.toggleMute(item);
      toast(
        now ? t("library.news.mutedToast") : t("library.news.unmutedToast"),
      );
    }
  };

  return (
    <div className="news-panel">
      <section className="news-section" data-news="new">
        <h3 className="news-section-title">{t("library.news.new")}</h3>
        {fresh.length ? (
          <div className="cards-grid">
            {fresh.map((e) => {
              const item = asItem(e, meta);
              const first = e.episodes?.[0];
              const more = (e.episodes?.length || 1) - 1;
              const caption = first
                ? [
                    code(first.season, first.episode),
                    ago(first.airDate),
                    more > 0 ? t("library.news.more", { count: more }) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : t("library.news.nowAvailable");
              return (
                <div
                  key={e.media_key}
                  className="library-tile"
                  data-news-item={e.media_key}
                >
                  <MediaCard
                    item={item}
                    surface="news"
                    caption={caption}
                    watched={watched}
                    onClick={() =>
                      onSelect(
                        first
                          ? withIntent(item, {
                              action: "play",
                              season: first.season,
                              episode: first.episode,
                            })
                          : withIntent(item, { action: "play" }),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="library-remove"
                    aria-label={`${t("library.news.remove")}: ${item.title}`}
                    title={t("library.news.remove")}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      dismiss(e);
                    }}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="news-empty">
            {news.followed.length
              ? t("library.news.emptyNew")
              : t("library.news.emptyFollowing")}
          </p>
        )}
      </section>

      {upcoming.length > 0 && (
        <section className="news-section" data-news="upcoming">
          <h3 className="news-section-title">{t("library.news.upcoming")}</h3>
          <div className="cards-grid">
            {upcoming.map((e) => {
              const item = asItem(e, meta);
              const caption =
                e.media_type === "tv" && e.season != null
                  ? t("library.news.episodeOn", {
                      code: code(e.season, e.episode),
                      date: date(e.airDate),
                    })
                  : t("library.news.releases", { date: date(e.airDate) });
              return (
                <div
                  key={e.media_key}
                  className="library-tile"
                  data-news-item={e.media_key}
                >
                  <MediaCard
                    item={item}
                    surface="news"
                    caption={caption}
                    watched={watched}
                    onClick={() => onSelect(item)}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {following.length > 0 && (
        <section className="news-section" data-news="following">
          <h3 className="news-section-title">{t("library.news.following")}</h3>
          <div className="history-rows">
            {following.map((f) => (
              <div
                key={f.media_key}
                className={`history-row follow-row${f.muted ? " is-muted" : ""}`}
                role="button"
                tabIndex={0}
                data-follow={f.media_key}
                onClick={() => onSelect(asItem(f, meta))}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" && ev.target === ev.currentTarget)
                    onSelect(asItem(f, meta));
                }}
              >
                <div className="history-thumb">
                  {f.poster_path && (
                    <img src={imgUrl(f.poster_path, "w92")} alt="" />
                  )}
                </div>
                <div style={{ flex: 1 }}>
                  <div className="history-row-title">{f.title}</div>
                  <div className="history-row-meta">
                    {f.via === "notify"
                      ? t("library.news.viaNotify")
                      : f.muted
                        ? t("library.news.viaMuted")
                        : t("library.news.viaLiked")}
                  </div>
                </div>
                <span
                  className={`search-result-type ${typeOf(f.media_key) === "tv" ? "type-tv" : "type-movie"}`}
                >
                  {typeOf(f.media_key) === "tv"
                    ? t("common.series")
                    : t("common.movie")}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary follow-row-btn"
                  data-follow-toggle
                  onClick={(ev) => {
                    ev.stopPropagation();
                    toggleFollow(f);
                  }}
                >
                  {f.via === "notify" ? (
                    <>
                      <BellOffIcon /> {t("actions.notifyRemove")}
                    </>
                  ) : f.muted ? (
                    <>
                      <BellIcon /> {t("library.news.unmute")}
                    </>
                  ) : (
                    <>
                      <BellOffIcon /> {t("library.news.mute")}
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
