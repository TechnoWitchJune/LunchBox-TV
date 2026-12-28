// Used by:
//  - useGamepadNav.js        → app-wide D-pad/stick menu navigation
//  - the gamepad script injected into the <webview> player (see
//    playerGamepadScript.js), which runs the same input core (padReader.js)
//    inside the guest document, just without React.
//
// Standard Gamepad mapping button indices. Covers Xbox, PlayStation and any
// generic controller Chromium reports as "standard".
import { useEffect, useRef } from "react";
import { createPadReader } from "./padReader";

export const BTN = {
  A: 0, // Xbox A / PS Cross
  B: 1, // Xbox B / PS Circle
  X: 2, // Xbox X / PS Square
  Y: 3, // Xbox Y / PS Triangle
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  BACK: 8, // Xbox "View" / PS Share
  START: 9, // Xbox "Menu" / PS Options
  LS: 10,
  RS: 11,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
  HOME: 16,
};

const SCROLL_DEADZONE = 0.2;
const SCROLL_MAX = 1.8; // px per ms at full tilt (~1800 px/s)

/** Pixels to scroll for one frame of `dt` ms from the right stick (axis 3)
 *  of whichever pad pushes it furthest; 0 inside the deadzone. Quadratic, so
 *  a light push reads slowly and a full one flies. */
export function rightStickScroll(pads, dt) {
  let v = 0;
  for (const p of pads || []) {
    const a = p?.axes?.[3] || 0;
    if (Math.abs(a) > Math.abs(v)) v = a;
  }
  const mag = Math.abs(v);
  if (mag <= SCROLL_DEADZONE) return 0;
  const n = (mag - SCROLL_DEADZONE) / (1 - SCROLL_DEADZONE);
  return Math.sign(v) * n * n * SCROLL_MAX * dt;
}

/** The window is focused and visible (§9.1: don't eat input during a game). */
export const windowHasFocus = () =>
  document.visibilityState !== "hidden" && document.hasFocus();

/**
 * Starts a requestAnimationFrame poll of every connected gamepad, through
 * the shared input core (padReader.js: hysteretic deadzone, repeat, most
 * recently used pad steers, focus gate). Returns `stop()`.
 *
 * @param {object} handlers
 *   onButtonDown(buttonIndex)
 *   onButtonUp(buttonIndex)
 *   onDirection('up'|'down'|'left'|'right')  fires on press + auto-repeat
 *   onConnectionChange(connected)
 *   onScroll(dy)  the right stick, every frame it's off centre: pixels to
 *                 scroll this frame (speed grows with the push)
 * @param {() => boolean} [isActive] gate re-checked every frame; input is
 *   only dispatched while it returns true and the window has focus
 *   (connection state is tracked regardless).
 */
export function startGamepadLoop(handlers, isActive) {
  const {
    onButtonDown,
    onButtonUp,
    onDirection,
    onConnectionChange,
    onScroll,
  } = handlers;
  const reader = createPadReader();
  let raf = null;
  let last = performance.now();

  const tick = () => {
    raf = requestAnimationFrame(tick);
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const live = windowHasFocus() && (isActive ? isActive() : true);
    for (const e of reader.step(pads, performance.now(), live)) {
      if (e.type === "connected") onConnectionChange?.(e.value);
      else if (e.type === "down") onButtonDown?.(e.button, e.pad);
      else if (e.type === "up") onButtonUp?.(e.button);
      else if (e.type === "dir") onDirection?.(e.dir, e.pad);
    }
    const now = performance.now();
    const dt = Math.min(now - last, 50);
    last = now;
    if (live && onScroll) {
      const dy = rightStickScroll(pads, dt);
      if (dy) onScroll(dy);
    }
  };

  raf = requestAnimationFrame(tick);

  return function stop() {
    if (raf) cancelAnimationFrame(raf);
  };
}

/**
 * React hook wrapper around startGamepadLoop. Handlers/isActive are read
 * from refs each frame so callers don't need to memoize them.
 *
 * @param {boolean} [enabled=true]
 */
export function useGamepadLoop(handlers, isActive, enabled = true) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;

  useEffect(() => {
    if (!enabled) return;
    const stop = startGamepadLoop(
      {
        onButtonDown: (i, pad) => handlersRef.current.onButtonDown?.(i, pad),
        onButtonUp: (i) => handlersRef.current.onButtonUp?.(i),
        onDirection: (d, pad) => handlersRef.current.onDirection?.(d, pad),
        onConnectionChange: (c) => handlersRef.current.onConnectionChange?.(c),
        onScroll: (dy) => handlersRef.current.onScroll?.(dy),
      },
      () => (isActiveRef.current ? isActiveRef.current() : true),
    );
    return stop;
  }, [enabled]);
}
