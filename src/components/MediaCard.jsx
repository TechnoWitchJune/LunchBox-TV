import { memo } from "react";
import { useTranslation } from "react-i18next";
import { imgUrl, isAnimeContent } from "../utils/api";
import {
  PlayIcon,
  FilmIcon,
  TVIcon,
  WatchedIcon,
  RatingShieldIcon,
  RatingLockIcon,
} from "./Icons";
import { qaProps } from "./quickActions/triggers";

const MediaCard = memo(function MediaCard({
  item,
  onClick,
  progress,
  watched,
  ageRating,
  restricted,
  surface = "home",
  qaExtra,
  // Replaces the year/type line (e.g. "S1:E2 · 23 min left").
  caption,
}) {
  const { t } = useTranslation();
  const title = item.title || item.name;
  const year = (item.release_date || item.first_air_date || "").slice(0, 4);
  const isTV = item.media_type === "tv";
  const isAnime = isAnimeContent(item);

  // Unreleased detection
  const rawDate = item.release_date || item.first_air_date;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const isUnreleased = rawDate ? new Date(rawDate) > today : false;

  // Build watched key for TV cards from Continue Watching we get season/episode
  const watchedKey = isTV
    ? item.season != null && item.episode != null
      ? `tv_${item.id}_s${item.season}e${item.episode}`
      : `tv_${item.id}`
    : `movie_${item.id}`;

  const isWatched = !!watched?.[watchedKey];

  return (
    <div
      className={`card${isWatched ? " ep-watched" : ""}${isUnreleased ? " card--unreleased" : ""}`}
      role="button"
      tabIndex={0}
      data-focus-key={watchedKey}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) onClick?.(e);
      }}
      {...qaProps(item, surface, { restricted, ...qaExtra })}
    >
      <div className="card-poster">
        {item.poster_path ? (
          <img
            src={imgUrl(item.poster_path, "w342")}
            alt={title}
            loading="lazy"
          />
        ) : (
          <div className="no-poster">
            {isTV ? <TVIcon /> : <FilmIcon />}
            <span style={{ fontSize: "0.625rem", color: "var(--text3)" }}>
              {t("mediaCard.noImage")}
            </span>
          </div>
        )}
        {ageRating && (
          <div
            className={`card-age-badge${restricted ? " card-age-badge--restricted" : ""}`}
          >
            {restricted ? (
              <RatingLockIcon size={9} />
            ) : (
              <RatingShieldIcon size={9} />
            )}
            {ageRating}
          </div>
        )}

        <div className="card-overlay">
          {isUnreleased ? (
            <div className="card-unreleased-overlay">
              <span className="card-unreleased-label">
                {t("mediaCard.unreleased")}
              </span>
            </div>
          ) : (
            <div className="card-play">
              <PlayIcon />
            </div>
          )}
        </div>
        {!isUnreleased && progress > 0 && !isWatched && (
          <div className="card-progress">
            <div
              className="card-progress-fill"
              style={{ width: `${Math.min(progress, 100)}%` }}
            />
          </div>
        )}
        {!isUnreleased && isWatched && (
          <div className="card-watched-badge">
            <WatchedIcon size={26} />
          </div>
        )}
      </div>
      <div className="card-info">
        <div className="card-title" title={title}>
          {title}
        </div>
        <div className="card-year">
          {caption
            ? caption
            : isTV && item.season != null && item.episode != null
              ? `S${item.season}E${item.episode}${item.episodeName ? ` · ${item.episodeName}` : ""}`
              : `${year} · ${isTV ? t("common.series") : t("common.movie")}`}
        </div>
      </div>
      {item.newEpisode && (
        <span className="card-new-badge">{t("home.newEpisodeBadge")}</span>
      )}
      <span
        className={`card-badge${isUnreleased ? " card-badge--unreleased" : ""}${isAnime && !isUnreleased ? " card-badge--anime" : ""}`}
      >
        {isUnreleased
          ? t("mediaCard.badgeSoon")
          : isAnime
            ? t("mediaCard.badgeAnime")
            : isTV
              ? t("mediaCard.badgeTV")
              : t("mediaCard.badgeHD")}
      </span>
    </div>
  );
});
export default MediaCard;
