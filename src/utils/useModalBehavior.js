// Every modal (§17.5 WP8): Esc closes it, and focus goes back to whatever
// opened it. Modals stack: Esc only closes the top one.
import { useEffect, useRef } from "react";

const stack = [];

/** @returns true while some modal using this hook is open (for tests). */
export const modalOpen = () => stack.length > 0;

export function useModalBehavior(onClose, { enabled = true } = {}) {
  const ref = useRef(onClose);
  ref.current = onClose;

  useEffect(() => {
    if (!enabled) return;
    const opener = document.activeElement;
    const token = {};
    stack.push(token);
    const onKey = (e) => {
      if (e.key !== "Escape" || stack[stack.length - 1] !== token) return;
      if (!ref.current) return;
      // Capture phase: before the page's and App's own Esc handling.
      e.preventDefault();
      e.stopImmediatePropagation();
      ref.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      const i = stack.indexOf(token);
      if (i >= 0) stack.splice(i, 1);
      // After React commits (the opener may re-render or be the new focus).
      setTimeout(() => {
        if (
          opener &&
          opener !== document.body &&
          opener.isConnected &&
          typeof opener.focus === "function" &&
          (document.activeElement === document.body ||
            !document.activeElement?.isConnected)
        ) {
          opener.focus({ preventScroll: true });
        }
      }, 0);
    };
  }, [enabled]);
}
