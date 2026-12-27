// ── Applying the appearance: theme, accent, background (§10.3) ───────────────
// One entry point, applyAppearance(), used at startup, by Settings (live
// preview and save) and on hot reload when a file in userData/themes or
// userData/backgrounds changes.
//
// User themes are loaded from the main process (window.electron.themes) and
// parsed by utils/themeSchema.js. The last applied user theme's colours are
// cached in localStorage so startup doesn't flash the default theme while
// the files load.

import { useSyncExternalStore } from "react";
import { storage, STORAGE_KEYS } from "./storage";
import { applyTheme, themeVarsFor } from "./appearance";
import {
  parseTheme,
  safeDim,
  gradientDim,
  gradientCss,
  parseGradient,
  THEME_TOKENS,
  DIM_DEFAULT,
} from "./themeSchema";

const api = () =>
  typeof window !== "undefined" ? window.electron?.themes : null;

// ── User theme files ─────────────────────────────────────────────────────────

let state = { loaded: false, themes: [] };
const subs = new Set();
const emit = () => subs.forEach((fn) => fn());

/** Read and parse every file in userData/themes. */
export async function loadUserThemes() {
  let files = [];
  try {
    files = (await api()?.list()) || [];
  } catch {
    files = [];
  }
  const themes = files.map(({ file, text, error }) => {
    const r = error
      ? { ok: false, theme: null, errors: [error], warnings: [] }
      : parseTheme(text, file);
    return {
      id: `user:${file}`,
      file,
      name: r.theme?.name || file.replace(/\.json$/i, ""),
      ...r,
    };
  });
  state = { loaded: true, themes };
  emit();
  return themes;
}

export function userThemeById(id) {
  return state.themes.find((t) => t.id === id) || null;
}

export function useUserThemes() {
  return useSyncExternalStore(
    (fn) => (subs.add(fn), () => subs.delete(fn)),
    () => state,
  );
}

// ── Background (image or gradient) + scrim ───────────────────────────────────

let bgToken = 0;
let bgUrl = null;
const NO_BG = {
  image: null,
  gradient: null,
  dim: DIM_DEFAULT,
  raised: false,
  error: null,
};
let bgState = NO_BG;
const bgSubs = new Set();
const setBg = (next) => {
  bgState = next;
  bgSubs.forEach((fn) => fn());
};

/** What's on screen now: { image, gradient, dim, raised, error }. */
export function useBackgroundState() {
  return useSyncExternalStore(
    (fn) => (bgSubs.add(fn), () => bgSubs.delete(fn)),
    () => bgState,
  );
}

function clearBackground() {
  const root = document.documentElement;
  root.style.removeProperty("--app-bg-image");
  document.body?.classList.remove("has-app-bg");
  if (bgUrl) URL.revokeObjectURL(bgUrl);
  bgUrl = null;
}

/** A gradient: no file to load, and the scrim only covers its colours. */
function showGradient(g, want, colors) {
  const { dim, ok } = gradientDim(colors, g, want);
  if (!ok) {
    clearBackground();
    setBg({ ...NO_BG, gradient: g, dim, error: "unreadable" });
    return;
  }
  clearBackground();
  const root = document.documentElement;
  root.style.setProperty("--app-bg-dim", String(dim));
  root.style.setProperty("--app-bg-image", gradientCss(g));
  document.body?.classList.add("has-app-bg");
  setBg({ ...NO_BG, gradient: g, dim, raised: dim > want + 1e-9 });
}

/**
 * Show `bg` ({ image, dim } or { gradient, dim }) behind the app with the
 * scrim, or nothing. The dim is raised if needed so `colors`' text stays
 * readable (safeDim / gradientDim).
 */
export async function applyBackground(bg, colors) {
  const token = ++bgToken;
  const gradient = bg?.gradient ? parseGradient(bg.gradient) : null;
  if (gradient) {
    showGradient(gradient, bg.dim ?? 0, colors);
    return;
  }
  if (!bg?.image || !api()) {
    clearBackground();
    setBg(NO_BG);
    return;
  }
  const want = bg.dim ?? DIM_DEFAULT;
  const { dim, ok } = safeDim(colors, want);
  if (!ok) {
    clearBackground();
    setBg({ ...NO_BG, image: bg.image, dim, error: "unreadable" });
    return;
  }
  document.documentElement.style.setProperty("--app-bg-dim", String(dim));
  let r;
  try {
    r = await api().readBackground(bg.image);
  } catch (e) {
    r = { ok: false, error: e.message };
  }
  if (token !== bgToken) return; // a newer call won
  if (!r?.ok) {
    clearBackground();
    setBg({ ...NO_BG, image: bg.image, dim, error: r?.error || "missing" });
    return;
  }
  const url = URL.createObjectURL(new Blob([r.data], { type: r.mime }));
  if (bgUrl) URL.revokeObjectURL(bgUrl);
  bgUrl = url;
  document.documentElement.style.setProperty("--app-bg-image", `url("${url}")`);
  document.body?.classList.add("has-app-bg");
  setBg({ ...NO_BG, image: bg.image, dim, raised: dim > want + 1e-9 });
}

// ── Everything together ──────────────────────────────────────────────────────

const PROP_TO_TOKEN = Object.fromEntries(
  Object.entries(THEME_TOKENS).map(([k, p]) => [p, k]),
);
const tokensOf = (vars) => {
  const out = {};
  for (const [p, v] of Object.entries(vars || {}))
    if (PROP_TO_TOKEN[p]) out[PROP_TO_TOKEN[p]] = v;
  return out;
};

/** The saved appearance settings. */
export function savedAppearance() {
  return {
    accent: storage.get(STORAGE_KEYS.ACCENT_COLOR) || "red",
    theme: storage.get(STORAGE_KEYS.THEME) || "dark",
    customVars: storage.get(STORAGE_KEYS.CUSTOM_THEME_VARS) || null,
    background: storage.get(STORAGE_KEYS.APP_BACKGROUND) || null,
  };
}

/**
 * The user theme to use for `id`: the loaded file if it's valid, else the
 * startup cache (files not loaded yet), else null (falls back to default).
 */
function resolveUserTheme(id) {
  const t = userThemeById(id);
  if (t) return t.ok ? t.theme : null;
  if (state.loaded) return null;
  const cache = storage.get(STORAGE_KEYS.USER_THEME_CACHE);
  return cache?.id === id ? cache.theme : null;
}

/**
 * Apply theme + accent + background. Defaults to the saved settings; Settings
 * passes its unsaved state for the live preview.
 */
export function applyAppearance(a = savedAppearance()) {
  const theme = a.theme || "dark";
  const isUser = theme.startsWith("user:");
  const userTheme = isUser ? resolveUserTheme(theme) : null;
  const id = isUser && !userTheme ? "dark" : theme;
  applyTheme(id, a.customVars, { accent: a.accent, userTheme });
  if (isUser && userTheme && state.loaded)
    storage.set(STORAGE_KEYS.USER_THEME_CACHE, { id: theme, theme: userTheme });

  // Your own background wins; otherwise the theme's.
  const own = a.background?.image || a.background?.gradient;
  const bg = own ? a.background : userTheme?.background || null;
  const colors = tokensOf(themeVarsFor(id, a.customVars, userTheme));
  applyBackground(bg, colors);
  // The window paints this before the app does on the next launch (WP8).
  if (/^#[0-9a-f]{6}$/i.test(colors.bg || ""))
    window.electron?.setWindowBackground?.(colors.bg);
}

/** Load user themes, re-apply, and keep doing so when the files change. */
export function installThemeRuntime() {
  applyAppearance();
  if (!api()) return () => {};
  loadUserThemes().then(() => applyAppearance());
  return api().onChanged(async () => {
    await loadUserThemes();
    window.dispatchEvent(new CustomEvent("lbx:themes-changed"));
    applyAppearance();
  });
}
