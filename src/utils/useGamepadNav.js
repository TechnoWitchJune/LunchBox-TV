import { useEffect, useRef, useState } from "react";
import { BTN, useGamepadLoop } from "./gamepad";
import {
  moveGamepadFocus,
  confirmGamepadFocus,
  dismissActiveOverlay,
  ensureInitialFocus,
  clearGamepadFocus,
} from "./gamepadSpatialNav";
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
      onDirection: (dir) => {
        ensureInitialFocus();
        moveGamepadFocus(dir);
      },
      onButtonDown: (i) => {
        if (i === BTN.A) {
          ensureInitialFocus();
          confirmGamepadFocus();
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

  useEffect(() => {
    if (!enabled) {
      clearGamepadFocus();
      setConnected(false);
    }
  }, [enabled]);

  return { connected };
}
