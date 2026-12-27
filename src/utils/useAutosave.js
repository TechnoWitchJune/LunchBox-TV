// Settings autosave (§17.5 WP4): run `save` shortly after `deps` change,
// never on mount, and not while `skip` (e.g. values still loading). The
// values present when `skip` turns false become the baseline, so loading
// saved values doesn't count as a change.
import { useEffect, useRef } from "react";

export const SETTINGS_SAVED_EVENT = "lunchbox:settings-saved";

/** Tell the settings page to show its quiet "Saved" toast. */
export function notifySaved() {
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent(SETTINGS_SAVED_EVENT));
}

/**
 * Pure decision step. state: { baseline: string|null }.
 * Returns "reset" | "baseline" | "same" | "save".
 */
export function autosaveStep(state, key, skip) {
  if (skip) {
    state.baseline = null;
    return "reset";
  }
  if (state.baseline === null) {
    state.baseline = key;
    return "baseline";
  }
  return state.baseline === key ? "same" : "save";
}

export function useAutosave(save, deps, { delay = 400, skip = false } = {}) {
  const saveRef = useRef(save);
  saveRef.current = save;
  const state = useRef({ baseline: null });
  const key = JSON.stringify(deps);

  useEffect(() => {
    if (autosaveStep(state.current, key, skip) !== "save") return;
    const tid = setTimeout(() => {
      state.current.baseline = key;
      saveRef.current();
    }, delay);
    return () => clearTimeout(tid);
  }, [key, skip, delay]);
}
