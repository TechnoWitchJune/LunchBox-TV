import { useEffect, useRef, useState } from "react";
import { BTN, useGamepadLoop } from "./gamepad";
import {
  moveGamepadFocus,
  confirmGamepadFocus,
  dismissActiveOverlay,
  ensureInitialFocus,
  getGamepadFocus,
  clearGamepadFocus,
  setFocusRoute,
  ringInRail,
  enterRail,
  leaveRail,
  scrollByStick,
  pageRow,
  shelfSeeAll,
  backToTop,
  followTabStep,
} from "./focusEngine";
import { getRouter, current } from "../router";
import { padFamily } from "./hints";
import { topDialog } from "./dialogStack";
import { isTextField, openOsk } from "./osk";
import { setInputDevice, installInputDeviceListeners } from "./inputDevice";
import { isPlayerGamepadActive } from "./gamepadPlayerState";
import { TAB_STEP_EVENT } from "./tabStep";

/**
 * App-wide gamepad → UI navigation. Mount once near the root (App.jsx).
 *
 *  D-pad / left stick  → move focus between cards, buttons, links
 *  A (Xbox) / Cross    → activate the focused element
 *  B (Xbox) / Circle   → close the open modal; in the side menu, leave it;
 *                        else navigate back
 *  View / Select (−)    → quick-actions menu for the focused title
 *  Y                    → open search
 *  Start / Options      → open the side menu (again: back to the page)
 *  Right stick          → scroll the page / the open dialog's list
 *
 * Automatically no-ops whenever a video is playing, since the webview
 * takes over gamepad input for playback controls at that point. When
 * `enabled` is false (the "controller support" setting is off), no
 * requestAnimationFrame poll loop runs at all.
 */
/** The pad in use, and its family (the hint bar's glyphs follow it). */
function notePad(index) {
  const pad = navigator.getGamepads?.()[index ?? 0];
  setInputDevice("pad", padFamily(pad?.id));
}

/** D-pad left / right on an <input type="range">: one step, as the arrow keys do. */
export function stepRange(el, dir) {
  if (dir !== "left" && dir !== "right") return false;
  if (!el || el.tagName !== "INPUT" || el.type !== "range" || el.disabled)
    return false;
  const before = el.value;
  if (dir === "right") el.stepUp();
  else el.stepDown();
  if (el.value === before) return true; // at the end: stay on it
  // React listens for "input"; set the value through the native setter so
  // it sees the change.
  const v = el.value;
  el.value = before;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
    el,
    v,
  );
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

export function useGamepadNav({
  enabled,
  onBack,
  onOpenSearch,
  onQuickActions,
}) {
  const [connected, setConnected] = useState(false);

  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const onOpenSearchRef = useRef(onOpenSearch);
  onOpenSearchRef.current = onOpenSearch;
  const onQuickActionsRef = useRef(onQuickActions);
  onQuickActionsRef.current = onQuickActions;

  useGamepadLoop(
    {
      onConnectionChange: setConnected,
      // With no ring showing, the first press just shows it (on the page's
      // starting point) rather than moving or clicking something unseen.
      onDirection: (dir, pad) => {
        notePad(pad);
        // The top dialog may claim it (the player seeks while its controls
        // are hidden).
        if (topDialog()?.padDir?.(dir)) return;
        // A slider (Settings › Cards per row): left / right step it, up /
        // down leave it as usual.
        if (stepRange(getGamepadFocus(), dir)) return;
        moveGamepadFocus(dir);
      },
      onScroll: (dy) => scrollByStick(dy),
      onButtonDown: (i, pad) => {
        notePad(pad);
        // The top dialog may claim it (the OSK's X / Y / LB / RB / Start).
        if (topDialog()?.padButton(i)) return;
        if (i === BTN.A) {
          const el = getGamepadFocus();
          if (!el) ensureInitialFocus();
          // A on a text field types into it: the on-screen keyboard (WP5).
          else if (isTextField(el)) openOsk(el);
          else {
            const navItem = !!el.closest(
              '.sidebar-btn[data-rail]:not([data-rail="power"])',
            );
            confirmGamepadFocus();
            // A page in the side menu: the menu folds away, the ring goes to
            // the page. Another page restores its own focus on arrival; the
            // page already showing (or Back) needs it done here.
            if (navItem)
              requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                  if (!topDialog()) leaveRail();
                }),
              );
          }
        } else if (i === BTN.B) {
          if (dismissActiveOverlay()) return;
          if (ringInRail() && leaveRail()) return;
          if (!topDialog() && backToTop()) return; // search results → the field
          onBackRef.current?.();
        } else if (i === BTN.START) {
          if (topDialog()) return;
          if (!leaveRail()) enterRail();
        } else if (i === BTN.Y) {
          onOpenSearchRef.current?.();
        } else if (i === BTN.LB || i === BTN.RB) {
          // In a row with ‹ ›: page it. Else previous / next tab (§17.3).
          if (pageRow(i === BTN.LB ? -1 : 1)) return;
          window.dispatchEvent(
            new CustomEvent(TAB_STEP_EVENT, {
              detail: { dir: i === BTN.LB ? -1 : 1 },
            }),
          );
          followTabStep();
        } else if (i === BTN.BACK) {
          onQuickActionsRef.current?.();
        } else if (i === BTN.X) {
          // In a Home shelf: See all (feedback.md).
          if (!topDialog()) shelfSeeAll()?.click();
        }
      },
    },
    () => !isPlayerGamepadActive(),
    enabled, // gate the whole requestAnimationFrame poll loop, not just dispatch
  );

  useEffect(installInputDeviceListeners, []);

  // Per-route focus restore (WP2): tell the engine which visit is showing.
  useEffect(() => {
    const router = getRouter();
    const sync = (s) =>
      setFocusRoute(
        current(s).key,
        s.stack.map((e) => e.key),
      );
    sync(router.getState());
    return router.subscribe(sync);
  }, []);

  useEffect(() => {
    if (!enabled) {
      clearGamepadFocus();
      setConnected(false);
    }
  }, [enabled]);

  return { connected };
}
