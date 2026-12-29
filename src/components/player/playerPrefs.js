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
