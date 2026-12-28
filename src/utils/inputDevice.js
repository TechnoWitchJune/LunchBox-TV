// The input device in use: "pad" | "keyboard" | "mouse" (Phase 2 WP3/WP4).
// It switches on a press or click, never on mouse movement (Steamworks
// guidance), so the controller ring and button glyphs don't flicker.
// useGamepadNav reports pad input; trusted pointer/key events do the rest.
import { useSyncExternalStore } from "react";

let device = "mouse";
let family = "xbox"; // of the pad last used: "xbox" | "ps" | "nintendo"
let snapshot = { device, family };
const subs = new Set();

export const getInputDevice = () => device;
export const getInputState = () => snapshot;

/** @param fam the pad family, when `next` is "pad" (glyphs follow it). */
export function setInputDevice(next, fam = family) {
  if (next === device && fam === family) return;
  device = next;
  family = fam;
  snapshot = { device, family };
  // For CSS: html[data-input="pad" | "keyboard" | "mouse"].
  if (typeof document !== "undefined")
    document.documentElement.dataset.input = device;
  subs.forEach((f) => f(device));
}

export function subscribeInputDevice(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

export const useInputDevice = () =>
  useSyncExternalStore(subscribeInputDevice, getInputDevice);
/** { device, family } */
export const useInputState = () =>
  useSyncExternalStore(subscribeInputDevice, getInputState);

let installed = false;
/** Listens for trusted mouse and keyboard presses (once, app-wide). */
export function installInputDeviceListeners() {
  if (installed) return;
  installed = true;
  document.documentElement.dataset.input = device;
  window.addEventListener(
    "pointerdown",
    (e) => e.isTrusted && setInputDevice("mouse"),
    true,
  );
  window.addEventListener(
    "keydown",
    (e) => e.isTrusted && setInputDevice("keyboard"),
    true,
  );
}
