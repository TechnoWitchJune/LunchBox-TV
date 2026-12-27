import { useEffect, useRef } from "react";

export const TAB_STEP_EVENT = "lunchbox:tab-step"; // detail: { dir: 1 | -1 } — LB/RB, Ctrl+Tab

/** Calls step(+1 | -1) on LB/RB (TAB_STEP_EVENT) and Ctrl+Tab / Ctrl+Shift+Tab. */
export function useTabStep(step) {
  const ref = useRef(step);
  ref.current = step;
  useEffect(() => {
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
      window.removeEventListener(TAB_STEP_EVENT, onTab);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
}
