// ── Source definitions → the player's source list (Phase 4 WP1) ───────────────
// The sources live as data in `sources/sources.json` (and, once signed
// updates are on, a newer copy the main process downloads and verifies:
// src/ipc/sourceDefs.js). This turns one validated bundle into the shape the
// app has always used (`PLAYER_SOURCES` in api.js), so callers don't change.
//
// The main process validates every bundle before it gets here (known fields,
// https base URLs, templates that start at {base}); this side only fills
// placeholders, never runs anything from the data.

const fill = (template, vars) =>
  template.replace(/\{([a-zA-Z]+)\}/g, (m, name) => {
    if (name === "base") return vars.base;
    const v = vars[name];
    return v == null ? m : encodeURIComponent(String(v));
  });

/** One bundle record → a PLAYER_SOURCES entry. */
export function toPlayerSource(def) {
  const t = def.templates || {};
  const q = def.query_params || {};
  const e = def.embed || {};
  const base = String(def.base_url || "").replace(/\/+$/, "");
  const src = {
    id: def.id,
    label: def.label,
    tag: def.tag ?? null,
    note: def.note ?? null,
    docs: def.docs ?? null,
    baseUrl: base,
    supportsProgress: !!e.supports_progress,
    progressViaFrames: !!e.progress_via_frames,
    skipResetGuard: !!e.skip_reset_guard,
    cleanUserAgent: !!def.clean_user_agent,
    needsIntercept: !!e.needs_intercept,
    popupStubHosts: e.popup_stub_hosts || [],
    colorParam: q.color?.param ?? null,
    colorWithHash: !!q.color?.with_hash,
    langParam: q.lang?.param ?? null,
    params: { ...(q.fixed || {}) },
    movieUrl: (id) => fill(t.movie, { base, id }),
  };
  if (def.id_space === "imdb" || def.id_space === "kinopoisk") {
    src.idType = def.id_space;
  }
  if (e.movie_only) src.movieOnly = true;
  if (e.async) src.async = true;
  if (t.tv && !e.movie_only) {
    src.tvUrl = (id, season, episode, ids) =>
      t.tv_ids && ids?.seasonId && ids?.episodeId
        ? fill(t.tv_ids, {
            base,
            id,
            seasonId: ids.seasonId,
            episodeId: ids.episodeId,
          })
        : fill(t.tv, { base, id, season, episode });
  }
  if (t.anime && e.anime_route) {
    src.supportsAnime = true;
    src.animeUrl = (anilistId, episode, lang) =>
      fill(t.anime, { base, anilistId, episode, lang });
  }
  return src;
}

/** A bundle → `PLAYER_SOURCES`-shaped list, in bundle order. */
export const buildPlayerSources = (bundle) =>
  (bundle?.sources || []).map(toPlayerSource);

/** The bundle's recipe sites (FMHY sites searched by URL pattern, F3). */
export const buildRecipeSites = (bundle) =>
  (bundle?.recipes || []).map(toPlayerSource);

/** Sources that need the main-process fullscreen intercept. */
export const interceptIds = (sources) =>
  sources.filter((s) => s.needsIntercept).map((s) => s.id);
