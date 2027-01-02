// An actor page's filmography (feedback.md, cast lists → actor pages), from
// TMDB /person/{id}/combined_credits: every movie and show they're in or
// worked on, once each, newest first.
//
// Left out: adult titles, and talk / news shows (genres 10767, 10763): guest
// spots as themselves, which would bury the roles. Undated titles (announced,
// not yet scheduled) go last.

const SKIP_GENRES = new Set([10767, 10763]);

// Credit-only fields, not part of the title itself (the card and the details
// page get a plain movie / show item).
const CREDIT_FIELDS = [
  "character",
  "job",
  "department",
  "credit_id",
  "order",
  "episode_count",
  "first_credit_air_date",
];

const dateOf = (c) => c.release_date || c.first_air_date || "";

export function personCredits(data) {
  const byKey = new Map();
  for (const c of [...(data?.cast || []), ...(data?.crew || [])]) {
    if (!c || c.adult) continue;
    if (c.media_type !== "movie" && c.media_type !== "tv") continue;
    if ((c.genre_ids || []).some((g) => SKIP_GENRES.has(g))) continue;
    const key = `${c.media_type}_${c.id}`;
    const role = (c.character || c.job || "").trim();
    const have = byKey.get(key);
    if (have) {
      if (role && !have.roles.includes(role)) have.roles.push(role);
      continue;
    }
    const item = { ...c };
    for (const f of CREDIT_FIELDS) delete item[f];
    byKey.set(key, { item, roles: role ? [role] : [] });
  }
  return [...byKey.values()].sort((a, b) => {
    const da = dateOf(a.item);
    const db = dateOf(b.item);
    if (!da !== !db) return da ? -1 : 1;
    return (
      db.localeCompare(da) ||
      (b.item.popularity || 0) - (a.item.popularity || 0)
    );
  });
}

/** Age in whole years on `on` (default today) from TMDB "YYYY-MM-DD" dates. */
export function ageFrom(birthday, on = null) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthday || "");
  if (!m) return null;
  const end = on ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(on) : null;
  if (on && !end) return null;
  const now = new Date();
  const [y, mo, d] = end
    ? [+end[1], +end[2], +end[3]]
    : [now.getFullYear(), now.getMonth() + 1, now.getDate()];
  let age = y - +m[1];
  if (mo < +m[2] || (mo === +m[2] && d < +m[3])) age--;
  return age >= 0 ? age : null;
}
