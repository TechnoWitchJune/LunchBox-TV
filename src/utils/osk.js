// On-screen keyboard state (Phase 2 WP5): which field it's typing into.
// A on a text field (controller) opens it; so does the search pop-up when the
// pad opened it. <OnScreenKeyboard> (mounted once in App) renders it.
import { useSyncExternalStore } from "react";

const TEXTY = new Set([
  "",
  "text",
  "search",
  "email",
  "password",
  "url",
  "tel",
]);

/** Can the OSK type into `el`? */
export function isTextField(el) {
  if (!el || el.disabled || el.readOnly) return false;
  if (el.tagName === "TEXTAREA") return true;
  if (el.tagName !== "INPUT") return false;
  return TEXTY.has((el.getAttribute("type") || "").toLowerCase());
}

/** A search box: the OSK's Done searches, and Close leaves the search. */
export function isSearchField(el) {
  return (
    !!el &&
    (el.type === "search" ||
      el.enterKeyHint === "search" ||
      el.classList?.contains("search-input"))
  );
}

/** Fired on the field when the OSK is closed without finishing (B / Esc):
 *  the search pop-up closes with it. */
export const OSK_CANCEL_EVENT = "lbx:osk-cancel";

let state = null; // { target, layout }
const subs = new Set();
const notify = () => subs.forEach((f) => f());

export function openOsk(target, { layout = "text" } = {}) {
  if (!isTextField(target)) return false;
  state = { target, layout };
  notify();
  return true;
}

export function closeOsk() {
  if (!state) return;
  state = null;
  notify();
}

export const oskState = () => state;
export function useOsk() {
  return useSyncExternalStore((f) => {
    subs.add(f);
    return () => subs.delete(f);
  }, oskState);
}

/** Sets a React-controlled field's value the way typing would. */
export function writeField(el, value, caret = value.length) {
  const proto =
    el.tagName === "TEXTAREA"
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  try {
    el.setSelectionRange?.(caret, caret);
  } catch {
    // Some input types (email) don't support a selection.
  }
}

/** Enter on the field, as if typed (search submits, forms submit). */
export function submitField(el) {
  const opts = { key: "Enter", code: "Enter", bubbles: true, cancelable: true };
  el.dispatchEvent(new KeyboardEvent("keydown", opts));
  el.dispatchEvent(new KeyboardEvent("keyup", opts));
  if (el.form && !el.form.noValidate) el.form.requestSubmit?.();
}
