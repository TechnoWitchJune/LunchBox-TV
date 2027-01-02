// An actor page (feedback.md): opened from a title's cast list. Their photo
// and details (TMDB /person/{id}), then everything they're in, newest first
// (/person/{id}/combined_credits, utils/personCredits.js), each card opening
// its details page. Restricted titles are marked as everywhere else.
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import MediaCard from "../components/MediaCard";
import BackToTop from "../components/search/BackToTop";
import { tmdbFetch, imgUrl } from "../utils/api";
import { useRatings, getRatingForItem } from "../utils/useRatings";
import { isRestricted } from "../utils/ageRating";
import { personCredits, ageFrom } from "../utils/personCredits";

// Longer than this and the biography folds to a few lines, with More.
const BIO_FOLD = 420;

function formatDate(iso, lang) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  if (!m) return null;
  try {
    return new Intl.DateTimeFormat(lang, {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  } catch {
    return iso;
  }
}

export default function PersonPage({
  person,
  apiKey,
  offline,
  watched,
  onSelect,
}) {
  const { t, i18n } = useTranslation();
  const id = person.id;
  const [info, setInfo] = useState(null);
  const [credits, setCredits] = useState(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [bioOpen, setBioOpen] = useState(false);

  useEffect(() => {
    if (!apiKey || offline) return;
    let live = true;
    setError(false);
    Promise.all([
      tmdbFetch(`/person/${id}`, apiKey),
      tmdbFetch(`/person/${id}/combined_credits`, apiKey),
    ])
      .then(([p, c]) => {
        if (!live) return;
        setInfo(p || {});
        setCredits(personCredits(c));
      })
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [id, apiKey, offline, attempt]);

  const items = useMemo(() => (credits || []).map((e) => e.item), [credits]);
  const { ratingsMap, ageLimitSetting } = useRatings(items);

  const name = info?.name || person.name || "";
  const photo = info?.profile_path || person.profile_path;
  const bio = (info?.biography || "").trim();
  const long = bio.length > BIO_FOLD;
  const lang = i18n.language;
  const born = formatDate(info?.birthday, lang);
  const died = formatDate(info?.deathday, lang);
  const age = info?.birthday
    ? ageFrom(info.birthday, info.deathday || null)
    : null;

  const facts = [
    info?.known_for_department &&
      t("person.knownFor", { dept: info.known_for_department }),
    born &&
      (info?.place_of_birth
        ? t("person.bornIn", { date: born, place: info.place_of_birth })
        : t("person.born", { date: born })),
    died && t("person.died", { date: died }),
    age != null &&
      (died ? t("person.agedAtDeath", { age }) : t("person.age", { age })),
  ].filter(Boolean);

  return (
    <div className="fade-in person-page" data-person-page={id}>
      <div className="person-hero" data-focus-shelf="top">
        <div className="person-photo">
          {photo ? (
            <img src={imgUrl(photo, "w342")} alt="" />
          ) : (
            <span>{(name || "?").slice(0, 1)}</span>
          )}
        </div>
        <div className="person-info">
          <h1 className="person-name">{name}</h1>
          {facts.length > 0 && (
            <ul className="person-facts">
              {facts.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}
          {bio && (
            <p
              className={`person-bio${long && !bioOpen ? " person-bio--folded" : ""}`}
            >
              {bio}
            </p>
          )}
          {long && (
            <button
              type="button"
              className="btn btn-secondary person-bio-more"
              onClick={() => setBioOpen((v) => !v)}
              aria-expanded={bioOpen}
            >
              {bioOpen ? t("person.less") : t("person.more")}
            </button>
          )}
        </div>
      </div>

      {offline && !credits ? (
        <div className="home-state-card" role="status" data-state="offline">
          <div className="home-state-text">{t("person.offline")}</div>
        </div>
      ) : error ? (
        <div className="home-error-card" role="alert">
          <span>{t("person.error")}</span>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t("home.offline.retry")}
          </button>
        </div>
      ) : !credits ? (
        <div className="loader">
          <div className="spinner" />
        </div>
      ) : credits.length === 0 ? (
        <div className="search-empty">
          <span>{t("person.noCredits")}</span>
        </div>
      ) : (
        <>
          <div className="section-title person-credits-title">
            {t("person.credits", { count: credits.length })}
          </div>
          <BackToTop />
          <div className="cards-grid person-grid">
            {credits.map(({ item, roles }, i) => {
              const r = getRatingForItem(item, ratingsMap);
              const year = (
                item.release_date ||
                item.first_air_date ||
                ""
              ).slice(0, 4);
              const caption =
                [year, roles.join(", ")].filter(Boolean).join(" · ") ||
                undefined;
              return (
                <div
                  key={`${item.media_type}_${item.id}`}
                  className="person-credit"
                  {...(i === 0 ? { "data-focus-initial": "" } : {})}
                >
                  <MediaCard
                    item={item}
                    onClick={() => onSelect(item)}
                    watched={watched}
                    ageRating={r.cert}
                    restricted={isRestricted(r.minAge, ageLimitSetting)}
                    caption={caption}
                    surface="search"
                  />
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
