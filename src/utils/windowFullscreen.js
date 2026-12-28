// ── Fullscreen (Settings → Appearance → Fullscreen, and F11) ────────────────
// The main process owns the window and the saved choice (src/ipc/windowPrefs.js);
// this mirrors its state for React and keeps html[data-app-fullscreen] set
// while the window is fullscreen (the Windows / Linux title bar hides then).

import { useSyncExternalStore } from "react";

const api = () => (typeof window !== "undefined" ? window.electron : null);

// pref: the saved choice · active: the window is fullscreen right now ·
// forcedWindowed: LUNCHBOX_WINDOWED=1 for this run
let state = { pref: true, active: false, forcedWindowed: false };
const subs = new Set();
const set = (next) => {
  if (!next) return;
  state = { ...state, ...next };
  document.documentElement.toggleAttribute("data-app-fullscreen", state.active);
  subs.forEach((fn) => fn());
};

export function useWindowFullscreen() {
  return useSyncExternalStore(
    (fn) => (subs.add(fn), () => subs.delete(fn)),
    () => state,
  );
}

/** Save the choice and apply it now. */
export async function setFullscreen(on) {
  const r = await api()?.setFullscreen?.(!!on);
  set(r || { pref: !!on, active: !!on });
}

/** F11: switch, and remember it (the setting follows). */
export const toggleFullscreen = () => setFullscreen(!state.active);

/** Read the state, follow changes, and handle F11. Returns a cleanup. */
export function installFullscreen() {
  const a = api();
  if (!a?.getFullscreen) return () => {};
  a.getFullscreen().then(set);
  const off = a.onFullscreenChanged?.(set);
  const onKey = (e) => {
    if (e.key !== "F11" || e.repeat) return;
    e.preventDefault();
    e.stopPropagation();
    toggleFullscreen();
  };
  window.addEventListener("keydown", onKey, true);
  return () => {
    off?.();
    window.removeEventListener("keydown", onKey, true);
  };
}
