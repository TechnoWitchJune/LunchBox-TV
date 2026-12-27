// Settings layout (§17.5 WP4): two views ("profile" = This profile, "all" =
// All profiles) sharing one list of task categories. A category with nothing
// in a view is left out of that view's rail. Scopes of the keys themselves
// are unchanged (settingsScope.js).

export const SCOPES = ["profile", "all"];

export const CATEGORIES = [
  { id: "profile", scopes: ["profile"] },
  { id: "kids", scopes: ["profile"] },
  { id: "playback", scopes: ["profile", "all"] },
  { id: "subtitles", scopes: ["profile", "all"] },
  { id: "home", scopes: ["profile"] },
  { id: "appearance", scopes: ["profile", "all"] },
  { id: "controller", scopes: ["all"] },
  { id: "language", scopes: ["profile", "all"] },
  { id: "notifications", scopes: ["profile", "all"] },
  { id: "downloads", scopes: ["all"] },
  { id: "sources", scopes: ["all"] },
  { id: "backup", scopes: ["all"] },
  { id: "about", scopes: ["all"] },
];

export const catsFor = (scope) =>
  CATEGORIES.filter((c) => c.scopes.includes(scope)).map((c) => c.id);

/** `cat` if the view has it, else the view's first category. */
export const firstCat = (scope, cat) => {
  const cats = catsFor(scope);
  return cats.includes(cat) ? cat : cats[0];
};

// Old single-page section names (deep links from dialogs) → new places.
const LEGACY = {
  profile: ["profile", "profile"],
  content: ["profile", "kids"],
  playback: ["profile", "playback"],
  subtitles: ["all", "subtitles"], // dialogs link here for provider keys
  interface: ["profile", "home"],
  library: ["profile", "home"],
  notifications: ["profile", "notifications"],
  updates: ["all", "about"],
  general: ["all", "about"],
  appearance: ["all", "appearance"],
  player: ["all", "playback"],
  subtitleProviders: ["all", "subtitles"],
  downloads: ["all", "downloads"],
  storage: ["all", "downloads"],
  discordRpc: ["all", "sources"],
  backup: ["all", "backup"],
};

/**
 * The view Settings opens on. Deep links are `settings/<scope>/<category>`
 * (route params { scope, category }) or a legacy `section`; with neither it
 * is always This profile.
 */
export function resolveView(scope, category, section) {
  if (SCOPES.includes(scope)) return { scope, cat: firstCat(scope, category) };
  if (section && LEGACY[section]) {
    const [sc, cat] = LEGACY[section];
    return { scope: sc, cat };
  }
  return { scope: "profile", cat: firstCat("profile", category) };
}

/** Parse "settings/all/downloads" style paths. */
export function parseSettingsPath(path) {
  const [head, scope, category] = String(path || "").split("/");
  if (head !== "settings") return null;
  return resolveView(scope, category);
}
