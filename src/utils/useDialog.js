// ── Dialog primitive (Phase 2 WP3, design §9.2) ──────────────────────────────
// One hook for every modal, pop-up menu and pop-over:
//
//   const ref = useDialog(onClose);
//   return <div ref={ref} className="modal-backdrop">…</div>;
//
// Attach `ref` to the dialog's outermost element (the backdrop, or the
// pop-over itself). While open it:
//   - stacks: newest on top, with its own z-index (dialogStack.dialogZ);
//   - Esc and controller B close the top dialog only;
//   - traps Tab inside it, and confines the controller ring to it;
//   - moves focus in: [data-autofocus], else the first control that isn't a
//     close button. The ring follows when the controller is in use;
//   - gives focus back (DOM focus and the ring) to whatever opened it.
//
// Options: enabled (default true), returnFocus (an element; default: what
// had focus at open), autoFocus (default true), zIndex (default true: set
// the stack z-index on the root), onPadButton (i => true if it handled
// controller button i while this is the top dialog; e.g. the OSK's X/Y),
// onEdge (dir => called when a D-pad move finds nothing further inside it),
// onPadDirection (dir => true if it handled a D-pad / stick direction while
// this is the top dialog, before the ring moves; e.g. the player seeking
// while its controls are hidden).

import { useCallback, useEffect, useRef } from "react";
import { pushDialog, isTopDialog, dialogDepth, dialogZ } from "./dialogStack";
import {
  getGamepadFocus,
  setGamepadFocus,
  focusableIn,
  snapshotFocus,
  restoreFocus,
  ringActive,
} from "./focusEngine";
import { getInputDevice } from "./inputDevice";

function firstControl(root) {
  const auto = root.querySelector("[data-autofocus]");
  if (auto && focusableIn(root).includes(auto)) return auto;
  const all = focusableIn(root);
  return (
    all.find((el) => !el.closest("[data-gamepad-close]")) || all[0] || null
  );
}

export function useDialog(
  onClose,
  {
    enabled = true,
    returnFocus = null,
    autoFocus = true,
    zIndex = true,
    onPadButton = null,
    onEdge = null,
    onPadDirection = null,
  } = {},
) {
  const padRef = useRef(onPadButton);
  padRef.current = onPadButton;
  const edgeRef = useRef(onEdge);
  edgeRef.current = onEdge;
  const dirRef = useRef(onPadDirection);
  dirRef.current = onPadDirection;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const rootRef = useRef(null);
  const returnRef = useRef(returnFocus);
  returnRef.current = returnFocus;
  const entryRef = useRef(null);

  useEffect(() => {
    if (!enabled) return;
    const opener = returnRef.current || document.activeElement;
    // Opened from the controller? Then the ring follows it in and out.
    const ring =
      getInputDevice() === "pad" && ringActive() ? snapshotFocus() : null;
    const entry = {
      root: () => rootRef.current,
      close: () => closeRef.current?.(),
      padButton: (i) => !!padRef.current?.(i),
      edge: (dir) => edgeRef.current?.(dir),
      padDir: (dir) => !!dirRef.current?.(dir),
    };
    const pop = pushDialog(entry);
    entryRef.current = zIndex ? entry : null;

    const root = rootRef.current;
    if (root && zIndex) root.style.zIndex = String(dialogZ(dialogDepth(entry)));

    if (root && autoFocus) {
      // After children mount (a menu may render its items a tick later).
      const id = requestAnimationFrame(() => {
        if (!rootRef.current || root.contains(document.activeElement)) {
          if (ring && root.contains(document.activeElement))
            setGamepadFocus(document.activeElement, { scroll: false });
          return;
        }
        const first = firstControl(root);
        if (!first) return;
        first.focus({ preventScroll: true });
        if (ring) setGamepadFocus(first, { scroll: false });
      });
      entry.cancelFocus = () => cancelAnimationFrame(id);
    }

    const onKey = (e) => {
      if (!isTopDialog(entry)) return;
      if (e.key === "Escape") {
        if (!closeRef.current) return;
        // Capture phase: before the page's and App's own Esc handling.
        e.preventDefault();
        e.stopImmediatePropagation();
        closeRef.current();
        return;
      }
      if (e.key === "Tab" && rootRef.current) {
        const items = focusableIn(rootRef.current);
        if (items.length === 0) return;
        const i = items.indexOf(document.activeElement);
        const next = e.shiftKey
          ? i <= 0
            ? items[items.length - 1]
            : null
          : i === items.length - 1 || i < 0
            ? items[0]
            : null;
        if (next) {
          e.preventDefault();
          next.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);

    return () => {
      entry.cancelFocus?.();
      window.removeEventListener("keydown", onKey, true);
      pop();
      entryRef.current = null;
      // After React commits (the opener may re-render or be the new focus).
      setTimeout(() => {
        const lost =
          document.activeElement === document.body ||
          !document.activeElement?.isConnected;
        if (
          lost &&
          opener &&
          opener !== document.body &&
          opener.isConnected &&
          typeof opener.focus === "function"
        ) {
          opener.focus({ preventScroll: true });
        }
        // The ring goes back where it was, unless another dialog took it.
        if (ring) {
          const cur = getGamepadFocus();
          if (!cur || !cur.isConnected || root?.contains(cur) || lost)
            restoreFocus(ring);
        }
      }, 0);
    };
  }, [enabled, autoFocus, zIndex]);

  // A root that's swapped out and back (a menu that briefly shows a
  // confirm instead) gets its z-index again.
  return useCallback((el) => {
    rootRef.current = el;
    const entry = entryRef.current;
    if (el && entry) el.style.zIndex = String(dialogZ(dialogDepth(entry)));
  }, []);
}

/** @returns true while any dialog is open (tests, App-level Esc). */
export { dialogCount } from "./dialogStack";
