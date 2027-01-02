// ── Our player's input map (Phase 4 WP3) ──────────────────────────────────────
// Pure: what a controller button / direction or a key does in the in-app
// player, given what's showing. The player is a dialog in the app's focus
// engine (useDialog): it claims input while its controls are hidden and lets
// the ring move between its buttons while they show. B / Esc is the
// dialog's close (menu → prompt → controls, even paused → leave), handled
// by the player. X is play / pause whatever is showing.
//
// Actions: { type: "pause" } toggle play/pause · { type: "seek", by } ·
// { type: "volume", by } (−1…1 steps of 0.1 are by: ±0.1) · { type: "mute" } ·
// { type: "show" } show controls · { type: "toggle" } show/hide controls ·
// { type: "av" } Audio & subtitles · { type: "episodes" } ·
// { type: "next" } next episode · { type: "jump", pct } · { type: "captions" }
// cycle subtitles · { type: "fullscreen" } the window.
// null: not claimed (the focus engine / the page handles it).

import { BTN } from "./gamepad";

/** Seek step for a held direction: the n-th repeat (0 = the press). */
export function seekStep(repeat = 0) {
  if (repeat < 3) return 10;
  if (repeat < 8) return 20;
  if (repeat < 14) return 30;
  return 60;
}

/**
 * A controller button.
 * @param {number} i  standard-layout button index (BTN)
 * @param {{ controls: boolean, prompt: boolean, hasEpisodes: boolean }} s
 *   prompt: a Skip / Up Next / Still watching button has the focus (A
 *   presses it, through the focus engine)
 */
export function padButtonAction(i, s) {
  switch (i) {
    case BTN.A:
      // Shown controls or a prompt: A presses the focused button.
      if (s.controls || s.prompt) return null;
      return { type: "pause" };
    case BTN.LB:
      return { type: "seek", by: -30 };
    case BTN.RB:
      return { type: "seek", by: 30 };
    case BTN.Y:
      return { type: "av" };
    case BTN.BACK:
      return s.hasEpisodes ? { type: "episodes" } : { type: "toggle" };
    case BTN.X:
      return { type: "pause" };
    case BTN.START:
      return { type: "toggle" };
    case BTN.B:
      return null; // the dialog's close
    case BTN.LT:
    case BTN.RT:
    case BTN.LS:
    case BTN.RS:
      return s.controls ? null : { type: "show" };
    default:
      return null;
  }
}

/**
 * A D-pad / stick direction (press or repeat).
 * @param {"up"|"down"|"left"|"right"} dir
 * @param {{ controls: boolean, prompt: boolean, scrubber: boolean,
 *   repeat: number }} s  scrubber: the ring is on the scrubber
 */
export function padDirAction(dir, s) {
  const horizontal = dir === "left" || dir === "right";
  const sign = dir === "left" || dir === "down" ? -1 : 1;
  if (s.controls) {
    // On the scrubber, ←/→ scrub; everything else moves the ring.
    if (s.scrubber && horizontal)
      return { type: "seek", by: sign * seekStep(s.repeat) };
    return null;
  }
  // A prompt showing: the ring can reach it (and back) only with the
  // controls up, so hidden directions still seek / change the volume.
  if (horizontal) return { type: "seek", by: sign * seekStep(s.repeat) };
  return { type: "volume", by: sign * 0.1 };
}

/**
 * A key (keydown; `e.key`, `e.shiftKey`). Text fields never reach here.
 * @param {{ controls: boolean, scrubber: boolean, hasEpisodes: boolean,
 *   hasNext: boolean, onButton: boolean }} s  onButton: DOM focus is on one
 *   of the player's buttons (Space / Enter press it)
 */
export function keyAction(key, shift, s) {
  const k = key.length === 1 ? key.toLowerCase() : key;
  switch (k) {
    case " ":
    case "Enter":
      if (s.onButton && s.controls) return null;
      return key === " " ? { type: "pause" } : null;
    case "k":
      return { type: "pause" };
    // Arrows always seek / change the volume (as on video sites); Tab moves
    // between the buttons.
    case "ArrowLeft":
    case "ArrowRight": {
      const sign = k === "ArrowLeft" ? -1 : 1;
      return { type: "seek", by: sign * (shift ? 30 : 10) };
    }
    case "j":
      return { type: "seek", by: -10 };
    case "l":
      return { type: "seek", by: 10 };
    case "ArrowUp":
    case "ArrowDown":
      return { type: "volume", by: k === "ArrowUp" ? 0.1 : -0.1 };
    case "m":
      return { type: "mute" };
    case "c":
      return { type: "captions" };
    case "a":
      return { type: "av" };
    case "e":
      return s.hasEpisodes ? { type: "episodes" } : null;
    case "n":
      return s.hasNext ? { type: "next" } : null;
    case "f":
      return { type: "fullscreen" };
    default:
      if (/^[0-9]$/.test(k)) return { type: "jump", pct: Number(k) * 10 };
      return null;
  }
}

/** mm:ss or h:mm:ss. */
export function formatTime(s) {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const t = Math.floor(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
