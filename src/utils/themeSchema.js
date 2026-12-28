// ── Theme files (§10.3) ──────────────────────────────────────────────────────
// A theme is data: a JSON file of colour tokens, parsed and validated here and
// applied as custom properties on :root. Pure (no DOM, no storage) so it can
// be unit-tested. Never eval a theme: JSON.parse, a whitelist of tokens, hex
// colours only, and a background image that's a bare file name inside
// userData/backgrounds (the main process resolves and re-checks it).
//
//   {
//     "name": "Ocean",
//     "colors": { "bg": "#0b1320", "surface": "#111c2e", "accent": "#3fa9f5" },
//     "background": { "image": "ocean.jpg", "dim": 0.65 }
//   }
//
// or, instead of a picture, a two-colour gradient (angle in degrees, `mid` the
// % along it where the colours meet):
//     "background": { "gradient": { "from": "#0b1d3a", "to": "#0e6b7a",
//                                   "angle": 135, "mid": 50 }, "dim": 0.2 }
//
// Colours a theme leaves out inherit from the default theme.

/** JSON key → CSS custom property. Anything else in a theme is ignored. */
export const THEME_TOKENS = {
  bg: "--bg",
  surface: "--surface",
  surface2: "--surface2",
  surface3: "--surface3",
  border: "--border",
  text: "--text",
  text2: "--text2",
  text3: "--text3",
  accent: "--accent",
  "accent-hover": "--accent-hover",
  "focus-ring": "--focus-ring",
  rating: "--gold",
};

/** The default (LunchBox TV dark) colours, by token. */
export const DEFAULT_COLORS = {
  bg: "#0a0a0a",
  surface: "#111111",
  surface2: "#1a1a1a",
  surface3: "#222222",
  border: "#2a2a2a",
  text: "#f0f0f0",
  text2: "#c0c0c0",
  text3: "#909090",
  accent: "#e50914",
  rating: "#c8a84b",
};

export const MAX_THEME_BYTES = 64 * 1024;
export const DIM_MIN = 0.4;
export const DIM_MAX = 0.9;
export const DIM_DEFAULT = 0.6;
const NAME_MAX = 40;
const IMAGE_RE = /^[A-Za-z0-9_][A-Za-z0-9 _.-]{0,99}\.(jpe?g|png|webp|avif)$/i;

// WCAG 2.x thresholds.
export const AA_TEXT = 4.5;
export const AA_UI = 3;

/** "#abc" / "#AABBCC" → "#aabbcc"; anything else → null. */
export function hexColor(v) {
  if (typeof v !== "string") return null;
  let h = v.trim().toLowerCase();
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(h)) return null;
  if (h.length === 4) h = "#" + [...h.slice(1)].map((c) => c + c).join("");
  return h;
}

const rgbOf = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** WCAG relative luminance of a hex colour (0 black – 1 white). */
export function luminance(hex) {
  const [r, g, b] = rgbOf(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio (1–21). */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `top` at `alpha` over `under` (sRGB blend, as the browser composites). */
export function blend(top, alpha, under) {
  const t = rgbOf(top);
  const u = rgbOf(under);
  return (
    "#" +
    t
      .map((v, i) =>
        Math.round(v * alpha + u[i] * (1 - alpha))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

/**
 * Contrast of a full colour set. `errors` make a theme unusable (body text
 * below AA); `warnings` are shown but the theme still applies.
 */
export function checkContrast(colors) {
  const c = { ...DEFAULT_COLORS, ...colors };
  // No focus-ring of its own: the ring is the accent.
  c["focus-ring"] ||= c.accent;
  const errors = [];
  const warnings = [];
  const need = (list, fg, bg, min, what) => {
    const r = contrast(c[fg], c[bg]);
    if (r < min)
      list.push(
        `${what}: ${fg} on ${bg} is ${r.toFixed(2)}:1 (needs ${min}:1)`,
      );
  };
  for (const s of ["bg", "surface", "surface2"])
    need(errors, "text", s, AA_TEXT, "Text");
  need(warnings, "text2", "surface", AA_TEXT, "Secondary text");
  need(warnings, "text3", "surface", AA_UI, "Dim text");
  need(warnings, "accent", "bg", AA_UI, "Accent");
  need(warnings, "focus-ring", "bg", AA_UI, "Focus ring");
  return { errors, warnings };
}

/**
 * The scrim over a background (§10.3, mandatory). Raise `dim` until text
 * reads at AA over every colour in `under` (default: the worst case for a
 * photo, all white or all black), up to DIM_MAX. Returns { dim, ok }; ok is
 * false if even DIM_MAX isn't enough. `min` is the lowest dim allowed.
 */
export function safeDim(
  colors,
  dim = DIM_DEFAULT,
  { under = ["#ffffff", "#000000"], min = DIM_MIN } = {},
) {
  const c = { ...DEFAULT_COLORS, ...colors };
  const passes = (d) =>
    under.every((img) => contrast(c.text, blend(c.bg, d, img)) >= AA_TEXT);
  let d = clampDim(dim, min);
  while (!passes(d) && d < DIM_MAX) d = Math.min(DIM_MAX, d + 0.05);
  d = Math.round(d * 100) / 100;
  return { dim: d, ok: passes(d) };
}

export function clampDim(v, min = DIM_MIN) {
  const n = Number(v);
  if (!Number.isFinite(n)) return Math.max(min, DIM_DEFAULT);
  return Math.min(DIM_MAX, Math.max(min, n));
}

// ── Gradient backgrounds ─────────────────────────────────────────────────────
// Their colours are known, so the scrim only has to cover those (it can go
// down to 0), not a worst-case photo.

export const GRADIENT_DIM_MIN = 0;
export const GRADIENT_DIM_DEFAULT = 0.2;
export const MID_MIN = 5;
export const MID_MAX = 95;

/** Built-in gradients (names: settings.appearance.gradients.<id>). */
export const GRADIENT_PRESETS = [
  { id: "midnight", from: "#0f2027", to: "#2c5364", angle: 160, mid: 50 },
  { id: "ocean", from: "#0b1d3a", to: "#0e6b7a", angle: 135, mid: 50 },
  { id: "forest", from: "#0b1f14", to: "#2f5d3a", angle: 180, mid: 55 },
  { id: "dusk", from: "#1f1c2c", to: "#6b2d5c", angle: 135, mid: 45 },
  { id: "ember", from: "#1a0a0a", to: "#7a2e12", angle: 200, mid: 60 },
  { id: "aurora", from: "#0d1b2a", to: "#1b6b5a", angle: 45, mid: 40 },
];

/** A whole number of degrees in 0–359. */
export const normAngle = (v) =>
  ((Math.round(Number(v) || 0) % 360) + 360) % 360;
export const clampMid = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(MID_MAX, Math.max(MID_MIN, n)) : 50;
};

/** A validated gradient { from, to, angle, mid }, or null. */
export function parseGradient(g) {
  if (!g || typeof g !== "object" || Array.isArray(g)) return null;
  const from = hexColor(g.from);
  const to = hexColor(g.to);
  if (!from || !to) return null;
  return {
    from,
    to,
    angle: normAngle(g.angle ?? 180),
    mid: clampMid(g.mid ?? 50),
  };
}

/** The CSS for a parsed gradient (`mid` is a colour hint: where they meet). */
export const gradientCss = (g) =>
  `linear-gradient(${g.angle}deg, ${g.from}, ${g.mid}%, ${g.to})`;

/** Colours along the gradient, for the contrast check. */
export const gradientSamples = (g) =>
  [0, 0.25, 0.5, 0.75, 1].map((t) => blend(g.to, t, g.from));

/** safeDim for a gradient: only its own colours, dim may go to 0. */
export const gradientDim = (colors, g, dim = GRADIENT_DIM_DEFAULT) =>
  safeDim(colors, dim, { under: gradientSamples(g), min: GRADIENT_DIM_MIN });

/** A background file name the main process may load, or null. */
export function backgroundName(v) {
  return typeof v === "string" && IMAGE_RE.test(v) && !v.includes("..")
    ? v
    : null;
}

const cleanName = (v) =>
  typeof v === "string"
    ? [...v]
        .filter((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127)
        .join("")
        .trim()
        .slice(0, NAME_MAX)
    : "";

/**
 * Parse a theme file. Never throws.
 * → { ok, theme: { name, colors, background }, errors, warnings }
 * `colors` holds only what the file set (validated); apply over the defaults.
 */
export function parseTheme(text, fileName = "theme.json") {
  const errors = [];
  const warnings = [];
  const fail = (msg) => ({
    ok: false,
    theme: null,
    errors: [...errors, msg],
    warnings,
  });
  if (typeof text !== "string") return fail("Not a text file");
  if (text.length > MAX_THEME_BYTES) return fail("File is too large (64 KB)");
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return fail(`Not valid JSON: ${e.message}`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return fail("A theme must be a JSON object");

  for (const k of Object.keys(raw))
    if (!["name", "colors", "background"].includes(k))
      warnings.push(`Ignored unknown key "${k}"`);

  const colors = {};
  const rawColors = raw.colors ?? {};
  if (!rawColors || typeof rawColors !== "object" || Array.isArray(rawColors))
    return fail(`"colors" must be an object`);
  for (const [k, v] of Object.entries(rawColors)) {
    if (!Object.prototype.hasOwnProperty.call(THEME_TOKENS, k)) {
      warnings.push(`Ignored unknown colour "${k}"`);
      continue;
    }
    const hex = hexColor(v);
    if (!hex) warnings.push(`Ignored "${k}": not a #rrggbb colour`);
    else colors[k] = hex;
  }

  let background = null;
  if (raw.background != null) {
    const b = raw.background;
    if (typeof b !== "object" || Array.isArray(b)) {
      warnings.push(`Ignored "background": must be an object`);
    } else {
      const gradient = b.gradient != null ? parseGradient(b.gradient) : null;
      const image = b.gradient == null ? backgroundName(b.image) : null;
      if (b.gradient != null && !gradient)
        warnings.push(
          `Ignored background gradient: needs "from" and "to" as #rrggbb colours`,
        );
      else if (gradient)
        background = {
          gradient,
          dim: clampDim(b.dim ?? GRADIENT_DIM_DEFAULT, GRADIENT_DIM_MIN),
        };
      else if (!image)
        warnings.push(
          `Ignored background image: use a file name in the backgrounds folder (.jpg .png .webp .avif)`,
        );
      else background = { image, dim: clampDim(b.dim ?? DIM_DEFAULT) };
    }
  }

  const contrastResult = checkContrast(colors);
  errors.push(...contrastResult.errors);
  warnings.push(...contrastResult.warnings);
  if (background) {
    const s = background.gradient
      ? gradientDim(colors, background.gradient, background.dim)
      : safeDim(colors, background.dim);
    if (!s.ok) {
      warnings.push(
        "Background removed: text can't be made readable over it with this theme's colours",
      );
      background = null;
    } else if (s.dim > background.dim) {
      warnings.push(`Background dim raised to ${s.dim} so text stays readable`);
      background.dim = s.dim;
    }
  }

  const name =
    cleanName(raw.name) || cleanName(fileName.replace(/\.json$/i, ""));
  return {
    ok: errors.length === 0,
    theme: { name, colors, background },
    errors,
    warnings,
  };
}

/** Theme colours → CSS custom properties (over the defaults). */
export function themeVars(colors) {
  const c = { ...DEFAULT_COLORS, ...colors };
  const vars = {};
  for (const [k, prop] of Object.entries(THEME_TOKENS))
    if (c[k]) vars[prop] = c[k];
  return vars;
}
