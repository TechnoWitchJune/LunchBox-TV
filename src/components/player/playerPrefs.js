// ── Our player's preferences (Phase 4 WP7) ────────────────────────────────────
// Read from storage at use; Settings fires "lbx:player-prefs" on a change so
// an open player picks it up.

import { storage, STORAGE_KEYS } from "../../utils/storage";

export const SUB_SIZES = { s: 1.6, m: 2.2, l: 2.9, xl: 3.8 }; // vh
export const SUB_COLORS = { white: "#ffffff", yellow: "#ffe14d" };
export const SUB_STYLE_DEFAULT = {
  size: "m",
  color: "white",
  background: "shadow", // "none" | "shadow" | "box"
  position: "bottom", // "bottom" | "raised"
};

export function readSubStyle() {
  const s = storage.get(STORAGE_KEYS.PLAYER_SUB_STYLE) || {};
  return {
    size: s.size in SUB_SIZES ? s.size : SUB_STYLE_DEFAULT.size,
    color: s.color in SUB_COLORS ? s.color : SUB_STYLE_DEFAULT.color,
    background: ["none", "shadow", "box"].includes(s.background)
      ? s.background
      : SUB_STYLE_DEFAULT.background,
    position: ["bottom", "raised"].includes(s.position)
      ? s.position
      : SUB_STYLE_DEFAULT.position,
  };
}

export function saveSubStyle(patch) {
  storage.set(STORAGE_KEYS.PLAYER_SUB_STYLE, { ...readSubStyle(), ...patch });
  window.dispatchEvent(new Event("lbx:player-prefs"));
}

/** Inline style for the subtitle box; `ui`: the controls are showing. */
export function subStyleCss(s, ui = false) {
  const lift = s.position === "raised" ? 22 : 8;
  return {
    fontSize: `${SUB_SIZES[s.size]}vh`,
    color: SUB_COLORS[s.color],
    bottom: `${ui ? Math.max(lift, 20) : lift}vh`,
    "--sub-bg": s.background === "box" ? "rgba(0,0,0,0.72)" : "transparent",
    textShadow:
      s.background === "none"
        ? "none"
        : "0 0 0.25em #000, 0 0 0.12em #000, 0.06em 0.06em 0.1em #000",
  };
}

/**
 * "Always start with subtitles" (a profile setting): the language to turn
 * on when a video starts, the profile's subtitle language. null when off.
 */
export function alwaysSubsLang() {
  if (!storage.get(STORAGE_KEYS.PLAYER_SUBS_ALWAYS)) return null;
  return storage.get(STORAGE_KEYS.SUBTITLE_LANG) || "en";
}

// Streams label their tracks with two- or three-letter codes (ISO 639-1 / -2).
const LANG_ALIASES = {
  ar: ["ara"],
  cs: ["cze", "ces"],
  da: ["dan"],
  de: ["ger", "deu"],
  es: ["spa"],
  fr: ["fre", "fra"],
  hu: ["hun"],
  it: ["ita"],
  ja: ["jpn"],
  ko: ["kor"],
  nl: ["dut", "nld"],
  pl: ["pol"],
  pt: ["por"],
  ru: ["rus"],
  sv: ["swe"],
  tr: ["tur"],
  zh: ["chi", "zho"],
};

/** Does a track's language tag ("en", "eng", "en-US", "ger") mean `want` ("en", "zh-CN")? */
export function langMatches(trackLang, want) {
  const tag = String(trackLang || "").toLowerCase();
  const base = String(want || "")
    .toLowerCase()
    .split("-")[0];
  if (!tag || !base) return false;
  if (tag.startsWith(base)) return true;
  const head = tag.split(/[-_]/)[0];
  return (LANG_ALIASES[base] || []).includes(head);
}

const LANG_NAMES = {
  en: "english",
  es: "spanish|espanol",
  fr: "french|francais",
  de: "german|deutsch",
  it: "italian",
  pt: "portuguese",
  ja: "japanese",
  ko: "korean",
  zh: "chinese",
  ru: "russian",
  ar: "arabic",
  nl: "dutch",
  pl: "polish",
  tr: "turkish",
  sv: "swedish",
};

/**
 * A captured subtitle file's language, from its URL ("…/eng-2.vtt",
 * "English.vtt", "?lang=en"), or null when it doesn't say.
 */
export function guessSubLang(url) {
  let path = String(url || "");
  try {
    const u = new URL(path);
    path = decodeURIComponent(u.pathname + " " + u.search).toLowerCase();
  } catch {
    path = path.toLowerCase();
  }
  for (const [code, names] of Object.entries(LANG_NAMES))
    if (new RegExp(`(^|[^a-z])(${names})([^a-z]|$)`).test(path)) return code;
  const tokens = path.split(/[^a-z]+/).filter(Boolean);
  for (const tok of tokens.slice().reverse()) {
    if (tok.length === 2 && LANG_NAMES[tok]) return tok;
    for (const [code, alias] of Object.entries(LANG_ALIASES))
      if (alias.includes(tok)) return code;
    if (tok === "eng") return "en";
  }
  return null;
}

/** Default quality → the height Auto may reach (0 = no cap). Device-level. */
export function qualityCap() {
  const q = storage.get(STORAGE_KEYS.PLAYER_QUALITY) || "auto";
  if (q === "720") return 720;
  if (q === "1080") return 1080;
  return 0;
}

/** "Still watching?" after this many autoplayed episodes (0 = off). */
export function stillWatchingAfter() {
  const v = storage.get(STORAGE_KEYS.STILL_WATCHING_AFTER);
  if (v === 0 || v === "0") return 0;
  const n = Number(v);
  return [2, 3, 5].includes(n) ? n : 3;
}
