import { useCallback, useEffect, useMemo } from "react";
import { useDialog } from "../utils/useDialog";
import { useTranslation } from "react-i18next";
import { imgUrl } from "../utils/api";
import { getRouter, current } from "../router";

// Back from an actor page reopens the cast list it was opened from, on
// that visit of the details page only (router entry key): a fresh visit to
// the same title starts closed.
let reopenFor = null;
const visitKey = () => {
  try {
    return current(getRouter().getState())?.key ?? null;
  } catch {
    return null;
  }
};
/** Should this details page open with its cast list showing? */
export const castReopens = () => reopenFor !== null && reopenFor === visitKey();
const markReopen = () => (reopenFor = visitKey());
const clearReopen = () => (reopenFor = null);

const normalizeCastPerson = (person) => {
  if (Array.isArray(person.roles)) {
    return {
      ...person,
      characterList: person.roles.map((r) => r.character).filter(Boolean),
    };
  }

  return {
    ...person,
    characterList: person.character ? [person.character] : [],
  };
};

const normalizeCrewPerson = (person) => {
  if (Array.isArray(person.jobs)) {
    return {
      ...person,
      jobList: person.jobs.map((j) => j.job),
    };
  }

  return {
    ...person,
    jobList: person.job ? [person.job] : [],
  };
};

// Keep the first entry per person id (crew can list one person many times).
const dedupeById = (people) => {
  const seen = new Set();
  return people.filter((p) => {
    if (seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
};

const getDirectors = (crew) =>
  dedupeById(
    crew
      .map(normalizeCrewPerson)
      .filter((person) => person.jobList.includes("Director")),
  );

const getWriters = (crew) => {
  const writerJobs = ["Screenplay", "Writer", "Story", "Novel"];
  return dedupeById(
    crew
      .map(normalizeCrewPerson)
      .filter((person) =>
        person.jobList.some((job) => writerJobs.includes(job)),
      ),
  );
};

function PersonCard({ person, section, onPick }) {
  const subtitle =
    person.characterList?.join(", ") || person.jobList?.join(", ") || "";

  return (
    <button
      type="button"
      className="cast-person"
      data-focus-key={`cast-${section}-${person.id}`}
      onClick={() => onPick(person)}
    >
      {person.profile_path ? (
        <img
          src={imgUrl(person.profile_path, "w185")}
          alt={person.name}
          className="cast-person-photo"
          loading="lazy"
        />
      ) : (
        <div className="cast-person-photo cast-person-photo--fallback">
          {person.name?.[0] ?? "?"}
        </div>
      )}
      <div className="cast-person-name">{person.name}</div>
      <div className="cast-person-character">{subtitle}</div>
    </button>
  );
}

function Section({ id, title, people, limit, onPick }) {
  if (!people.length) return null;
  return (
    <div className="cast-section">
      <div className="cast-section-title">{title}</div>
      <div className="cast-grid">
        {people.slice(0, limit).map((person) => (
          <PersonCard
            key={person.id}
            person={person}
            section={id}
            onPick={onPick}
          />
        ))}
      </div>
    </div>
  );
}

export default function CastModal({
  onClose: close,
  onOpenPerson,
  cast = [],
  crew = [],
  creators = [],
  title,
}) {
  const onClose = useCallback(() => {
    clearReopen();
    close();
  }, [close]);
  const dialogRef = useDialog(onClose);
  const { t } = useTranslation();
  useEffect(() => {
    const handler = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  // Lock body scroll while the modal is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const directors = useMemo(() => getDirectors(crew), [crew]);
  const writers = useMemo(() => getWriters(crew), [crew]);
  const normalizedCast = useMemo(
    () => dedupeById(cast.map(normalizeCastPerson)),
    [cast],
  );

  // A person opens their actor page; Back comes back to this list.
  const pick = (person) => {
    if (!onOpenPerson) return;
    markReopen();
    close();
    onOpenPerson({
      id: person.id,
      name: person.name,
      profile_path: person.profile_path || null,
    });
  };

  return (
    <div ref={dialogRef} className="cast-overlay" onClick={onClose}>
      <div
        className="cast-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("cast.ariaLabel", { title })}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cast-modal-header">
          <span className="cast-modal-title">{t("cast.title", { title })}</span>
          <button
            className="cast-close-btn"
            onClick={onClose}
            aria-label={t("common.close")}
          >
            ✕
          </button>
        </div>

        <div className="cast-modal-body">
          <Section
            id="creators"
            onPick={pick}
            title={t("cast.creators")}
            people={creators}
            limit={4}
          />
          <Section
            id="directors"
            onPick={pick}
            title={t("cast.directors")}
            people={directors}
            limit={4}
          />
          <Section
            id="writers"
            onPick={pick}
            title={t("cast.writers")}
            people={writers}
            limit={4}
          />
          {normalizedCast.length > 0 ? (
            <Section
              id="cast"
              onPick={pick}
              title={t("cast.cast")}
              people={normalizedCast}
              limit={20}
            />
          ) : (
            <div className="cast-empty">{t("cast.empty")}</div>
          )}
        </div>
      </div>
    </div>
  );
}
