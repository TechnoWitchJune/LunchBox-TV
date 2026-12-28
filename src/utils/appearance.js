import { THEME_TOKENS } from "./themeSchema";

// ── Accent colour presets & helpers ──────────────────────────────────────────
// Kept in a separate file so both App.jsx and SettingsPage.jsx can import
// without creating a circular dependency.

export const ACCENT_PRESETS = [
  {
    id: "red",
    label: "Red",
    color: "#e50914",
    color2: "#ff1a24",
    dim: "rgba(229,9,20,0.15)",
    glow: "0 0 30px rgba(229,9,20,0.3)",
  },
  {
    id: "blue",
    label: "Blue",
    color: "#2563eb",
    color2: "#3b82f6",
    dim: "rgba(37,99,235,0.15)",
    glow: "0 0 30px rgba(37,99,235,0.3)",
  },
  {
    id: "purple",
    label: "Purple",
    color: "#7c3aed",
    color2: "#8b5cf6",
    dim: "rgba(124,58,237,0.15)",
    glow: "0 0 30px rgba(124,58,237,0.3)",
  },
  {
    id: "green",
    label: "Green",
    color: "#059669",
    color2: "#10b981",
    dim: "rgba(5,150,105,0.15)",
    glow: "0 0 30px rgba(5,150,105,0.3)",
  },
  {
    id: "orange",
    label: "Orange",
    color: "#d97706",
    color2: "#f59e0b",
    dim: "rgba(217,119,6,0.15)",
    glow: "0 0 30px rgba(217,119,6,0.3)",
  },
  {
    id: "pink",
    label: "Pink",
    color: "#db2777",
    color2: "#ec4899",
    dim: "rgba(219,39,119,0.15)",
    glow: "0 0 30px rgba(219,39,119,0.3)",
  },
];

// ── Custom accent (any colour) ────────────────────────────────────────────────
// The accent setting holds a preset id ("red") or a hex colour ("#3fa9f5").

/** "#abc" / "abc" / "#AABBCC" → "#aabbcc", or null if it isn't a colour. */
export function normalizeHex(input) {
  let h = String(input || "")
    .trim()
    .replace(/^#/, "")
    .toLowerCase();
  if (/^[0-9a-f]{3}$/.test(h)) h = h.replace(/./g, (c) => c + c);
  return /^[0-9a-f]{6}$/.test(h) ? `#${h}` : null;
}

export function hexToRgb(hex) {
  const h = normalizeHex(hex);
  if (!h) return null;
  const n = parseInt(h.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

const toHex = (r, g, b) =>
  "#" +
  [r, g, b]
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

/** HSL (h 0-360, s/l 0-1) → "#rrggbb". */
export function hslToHex(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) =>
    l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return toHex(f(0) * 255, f(8) * 255, f(4) * 255);
}

/** The picker's colour grid: rows of lightness × columns of hue, then greys. */
export function colorGrid({
  hues = 12,
  rows = [0.3, 0.42, 0.5, 0.62, 0.74],
} = {}) {
  const grid = rows.map((l) =>
    Array.from({ length: hues }, (_, i) => hslToHex((360 / hues) * i, 0.85, l)),
  );
  grid.push(
    Array.from({ length: hues }, (_, i) => {
      const v = Math.round((255 * i) / (hues - 1));
      return toHex(v, v, v);
    }),
  );
  return grid;
}

/** A full accent (main, hover, dim, glow) from one colour. */
export function accentFromHex(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const { r, g, b } = rgb;
  const lift = (v) => v + (255 - v) * 0.15;
  return {
    id: "custom",
    color: normalizeHex(hex),
    color2: toHex(lift(r), lift(g), lift(b)),
    dim: `rgba(${r},${g},${b},0.15)`,
    glow: `0 0 30px rgba(${r},${g},${b},0.3)`,
  };
}

/** Preset id or hex → the accent's colours (falls back to the first preset). */
export function resolveAccent(value) {
  if (normalizeHex(value) && String(value).trim().startsWith("#"))
    return accentFromHex(value);
  return ACCENT_PRESETS.find((p) => p.id === value) ?? ACCENT_PRESETS[0];
}

export function applyAccentColor(value, { hover = null } = {}) {
  const preset = { ...resolveAccent(value) };
  const root = document.documentElement;
  if (hover) preset.color2 = hover;
  root.style.setProperty("--accent", preset.color);
  root.style.setProperty("--accent-hover", preset.color2);
  root.style.setProperty("--accent-dim", preset.dim);
  root.style.setProperty("--accent-glow", preset.glow);
}

// ── Theme presets ─────────────────────────────────────────────────────────────

/**
 * Each theme defines the background/surface/text CSS variables (the semantic
 * tokens, §10.3). The accent (--accent / --accent-hover / --accent-dim /
 * --accent-glow) comes from the accent setting via applyAccentColor, unless
 * a theme sets its own. User theme files: utils/userThemes.js.
 */
export const THEME_PRESETS = [
  {
    id: "dark",
    label: "LunchBox TV",
    description: "The default theme",
    vars: {
      "--bg": "#0a0a0a",
      "--surface": "#111111",
      "--surface2": "#1a1a1a",
      "--surface3": "#222222",
      "--border": "#2a2a2a",
      "--text": "#f0f0f0",
      "--text2": "#c0c0c0",
      "--text3": "#909090",
    },
  },
  {
    // High contrast (§10.3 built-in): pure black and white, visible borders
    // and a yellow focus ring, for bright rooms and low vision.
    id: "high-contrast",
    label: "High contrast",
    description: "Black and white with a yellow focus ring",
    vars: {
      "--bg": "#000000",
      "--surface": "#000000",
      "--surface2": "#0d0d0d",
      "--surface3": "#1a1a1a",
      "--border": "#ffffff",
      "--text": "#ffffff",
      "--text2": "#ffffff",
      "--text3": "#d9d9d9",
      "--focus-ring": "#ffd400",
    },
  },
  {
    id: "amoled",
    label: "AMOLED",
    description: "Very black :) (for OLED displays)",
    vars: {
      "--bg": "#000000",
      "--surface": "#080808",
      "--surface2": "#111111",
      "--surface3": "#181818",
      "--border": "#1f1f1f",
      "--text": "#ffffff",
      "--text2": "#cccccc",
      "--text3": "#888888",
    },
  },
  {
    id: "mocha",
    label: "Mocha",
    description: "Warm dark brown tones",
    vars: {
      "--bg": "#0e0b09",
      "--surface": "#1a1410",
      "--surface2": "#231c16",
      "--surface3": "#2e251d",
      "--border": "#3a2e24",
      "--text": "#f0e8df",
      "--text2": "#c4b09a",
      "--text3": "#8a7060",
    },
  },
  {
    id: "slate",
    label: "Slate",
    description: "Cool blue-grey tones",
    vars: {
      "--bg": "#0d1117",
      "--surface": "#161b22",
      "--surface2": "#1f2937",
      "--surface3": "#273344",
      "--border": "#30363d",
      "--text": "#e6edf3",
      "--text2": "#8b949e",
      "--text3": "#6e7681",
    },
  },
  {
    id: "light",
    label: "Light",
    description: "Very white (basic light theme)",
    vars: {
      "--bg": "#ebebed",
      "--surface": "#f8f8fa",
      "--surface2": "#eeeef0",
      "--surface3": "#e2e2e5",
      "--border": "#c8c8cc",
      "--text": "#111113",
      "--text2": "#3a3a40",
      "--text3": "#6b6b74",
    },
  },
  {
    id: "custom",
    label: "Custom",
    description: "Your own colours",
    vars: null,
  },
];

/** Default custom theme vars (used when user first opens the custom editor). */
export const DEFAULT_CUSTOM_VARS = {
  "--bg": "#0a0a0a",
  "--surface": "#111111",
  "--surface2": "#1a1a1a",
  "--surface3": "#222222",
  "--border": "#2a2a2a",
  "--text": "#f0f0f0",
  "--text2": "#c0c0c0",
  "--text3": "#909090",
};

/**
 * Apply a theme by id.
 * @param {string} themeId  - id from THEME_PRESETS
 * @param {object|null} customVars - only used when themeId === "custom"
 */
/** Every non-accent property a theme may set; cleared on each apply. */
const THEMED_PROPS = Object.values(THEME_TOKENS).filter(
  (p) => !p.startsWith("--accent"),
);

/** A user theme's colours → vars: only what it sets, over the default. */
function userThemeVars(colors) {
  const vars = { ...THEME_PRESETS[0].vars };
  for (const [k, v] of Object.entries(colors || {})) vars[THEME_TOKENS[k]] = v;
  return vars;
}

/**
 * The CSS variables for a theme id: a built-in, "custom", or "user:<file>"
 * (pass its parsed `{ colors }` as userTheme; null if it isn't loaded).
 */
export function themeVarsFor(themeId, customVars = null, userTheme = null) {
  if (themeId === "custom") return customVars ?? DEFAULT_CUSTOM_VARS;
  if (String(themeId).startsWith("user:"))
    return userTheme ? userThemeVars(userTheme.colors) : null;
  return (THEME_PRESETS.find((t) => t.id === themeId) ?? THEME_PRESETS[0]).vars;
}

/**
 * Apply a theme.
 * @param {string} themeId - a THEME_PRESETS id, "custom" or "user:<file>"
 * @param {object|null} customVars - only used when themeId === "custom"
 * @param {object} [opts]
 * @param {string} [opts.accent] - the accent setting; applied unless the
 *   theme sets its own accent
 * @param {object} [opts.userTheme] - the parsed user theme ({ colors })
 */
export function applyTheme(themeId, customVars = null, opts = {}) {
  const vars =
    themeVarsFor(themeId, customVars, opts.userTheme) ?? THEME_PRESETS[0].vars;
  const root = document.documentElement;
  for (const prop of THEMED_PROPS) root.style.removeProperty(prop);
  for (const [prop, value] of Object.entries(vars)) {
    if (!prop.startsWith("--accent")) root.style.setProperty(prop, value);
  }
  document.body?.classList.toggle(
    "theme-high-contrast",
    themeId === "high-contrast",
  );
  if (vars["--accent"])
    applyAccentColor(vars["--accent"], { hover: vars["--accent-hover"] });
  else if (opts.accent !== undefined) applyAccentColor(opts.accent);
}
