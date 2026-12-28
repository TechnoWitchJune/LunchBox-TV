import { useEffect, useRef } from "react";

export const TAB_STEP_EVENT = "lunchbox:tab-step"; // detail: { dir: 1 | -1 } — LB/RB, Ctrl+Tab

let active = 0;
const subs = new Set();
const notify = () => subs.forEach((f) => f());
/** True while a page with tabs (useTabStep) is showing: the hint bar's LB/RB. */
export const tabStepActive = () => active > 0;
export function subscribeTabStep(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

/** Calls step(+1 | -1) on LB/RB (TAB_STEP_EVENT) and Ctrl+Tab / Ctrl+Shift+Tab.
 *  `enabled` false: the page has no tabs right now (e.g. a single season). */
export function useTabStep(step, enabled = true) {
  const ref = useRef(step);
  ref.current = step;
  useEffect(() => {
    if (!enabled) return;
    active++;
    notify();
    const onTab = (e) => ref.current(e.detail?.dir === -1 ? -1 : 1);
    const onKey = (e) => {
      if (e.ctrlKey && e.key === "Tab") {
        e.preventDefault();
        ref.current(e.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener(TAB_STEP_EVENT, onTab);
    window.addEventListener("keydown", onKey);
    return () => {
      active--;
      notify();
      window.removeEventListener(TAB_STEP_EVENT, onTab);
      window.removeEventListener("keydown", onKey);
    };
  }, [enabled]);
}
