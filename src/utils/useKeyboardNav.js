// Keyboard and mouse half of the §17.3 input contract (Phase 2 WP4):
//   arrows       move the focus ring (outside text fields, selects, sliders)
//   Esc          close the top dialog (useDialog does that), else Back
//   Backspace    Back, outside text fields
//   mouse Back   Back (the side button)
//   Shift+Enter  See all, in a Home shelf (the controller's X)
//   Esc / Backspace in search results: up to the page's search field first
//                (the controller's B there); Esc in that field is Back
// Mount once (App). Independent of the controller setting.
import { useEffect, useRef } from "react";
import {
  moveFocusByKey,
  syncRingToDomFocus,
  shelfSeeAll,
  backToTop,
  peekGamepadFocus,
} from "./focusEngine";
import { dialogCount } from "./dialogStack";
import { isPlayerGamepadActive } from "./gamepadPlayerState";

const DIRS = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};
const TEXTY = new Set([
  "",
  "text",
  "search",
  "email",
  "password",
  "url",
  "tel",
]);

/** Does `el` use this key itself (typing, a select, a slider)? */
export function keyBelongsToField(el, key) {
  if (!el) return false;
  if (el.isContentEditable || el.tagName === "TEXTAREA") return true;
  if (el.tagName === "SELECT") return key !== "Escape";
  if (el.tagName !== "INPUT") return false;
  const type = (el.getAttribute("type") || "").toLowerCase();
  if (TEXTY.has(type)) {
    // A one-line text box doesn't use up/down: let them move the ring.
    return !(key === "ArrowUp" || key === "ArrowDown");
  }
  // Sliders and number boxes use the arrows; buttons, checkboxes don't.
  if (type === "range" || type === "number") return key in DIRS;
  return false;
}

export function useKeyboardNav({ onBack }) {
  const backRef = useRef(onBack);
  backRef.current = onBack;

  useEffect(() => {
    const onKey = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (isPlayerGamepadActive()) return;
      const dir = DIRS[e.key];
      if (dir) {
        if (e.defaultPrevented || keyBelongsToField(e.target, e.key)) return;
        e.preventDefault();
        moveFocusByKey(dir);
        return;
      }
      if (e.key === "Enter" && e.shiftKey && dialogCount() === 0) {
        const all = shelfSeeAll(e.target);
        if (all && !keyBelongsToField(e.target, e.key)) {
          e.preventDefault();
          all.click();
        }
        return;
      }
      if (e.key !== "Escape" && e.key !== "Backspace") return;
      // Esc in a search page's field is Back (Backspace there still deletes).
      const escBack =
        e.key === "Escape" &&
        !!e.target?.hasAttribute?.("data-focus-back-target");
      if (
        (keyBelongsToField(e.target, e.key) && !escBack) ||
        document.fullscreenElement
      )
        return;
      if (
        e.key === "Escape" &&
        (e.target?.tagName || "") === "INPUT" &&
        !escBack
      )
        return;
      // In search results: back up to the search field, not off the page.
      if (dialogCount() === 0 && backToTop(peekGamepadFocus() || e.target)) {
        e.preventDefault();
        return;
      }
      // After every other listener (a pin pad, a page's own search) has had
      // its turn: only an unclaimed key is Back.
      setTimeout(() => {
        if (!e.defaultPrevented && dialogCount() === 0) backRef.current?.();
      }, 0);
    };
    const onMouseUp = (e) => {
      if (e.button !== 3) return; // the mouse's Back side button
      e.preventDefault();
      if (dialogCount() === 0) backRef.current?.();
    };
    const onFocusIn = (e) => syncRingToDomFocus(e.target);
    window.addEventListener("keydown", onKey);
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("focusin", onFocusIn);
    };
  }, []);
}
