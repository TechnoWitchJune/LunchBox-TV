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
 *  B (Xbox) / Circle   → close the open modal, else navigate back
 *  View / Select (⧉)    → quick-actions menu for the focused title
 *  Y / Start            → open search (Start becomes the profile menu, WP3)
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

export function useGamepadNav({
  enabled,
  onBack,
  onOpenSearch,
  onQuickActions,
  onProfileMenu,
}) {
  const [connected, setConnected] = useState(false);

  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const onOpenSearchRef = useRef(onOpenSearch);
  onOpenSearchRef.current = onOpenSearch;
  const onQuickActionsRef = useRef(onQuickActions);
  onQuickActionsRef.current = onQuickActions;
  const onProfileMenuRef = useRef(onProfileMenu);
  onProfileMenuRef.current = onProfileMenu;

  useGamepadLoop(
    {
      onConnectionChange: setConnected,
      // With no ring showing, the first press just shows it (on the page's
      // starting point) rather than moving or clicking something unseen.
      onDirection: (dir, pad) => {
        notePad(pad);
        moveGamepadFocus(dir);
      },
      onButtonDown: (i, pad) => {
        notePad(pad);
        // The top dialog may claim it (the OSK's X / Y / LB / RB / Start).
        if (topDialog()?.padButton(i)) return;
        if (i === BTN.A) {
          const el = getGamepadFocus();
          if (!el) ensureInitialFocus();
          // A on a text field types into it: the on-screen keyboard (WP5).
          else if (isTextField(el)) openOsk(el);
          else confirmGamepadFocus();
        } else if (i === BTN.B) {
          if (!dismissActiveOverlay()) onBackRef.current?.();
        } else if (i === BTN.START) {
          // Profile menu (§17.3); falls back to search without one.
          if (onProfileMenuRef.current) onProfileMenuRef.current();
          else onOpenSearchRef.current?.();
        } else if (i === BTN.Y) {
          onOpenSearchRef.current?.();
        } else if (i === BTN.LB || i === BTN.RB) {
          // Previous / next tab (Settings categories today; §17.3).
          window.dispatchEvent(
            new CustomEvent(TAB_STEP_EVENT, {
              detail: { dir: i === BTN.LB ? -1 : 1 },
            }),
          );
        } else if (i === BTN.BACK) {
          onQuickActionsRef.current?.();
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
