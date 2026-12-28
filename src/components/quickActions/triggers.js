// How a quick-actions menu opens (design §17.3): right-click, Shift+F10 /
// the ContextMenu key, long-press (touch/pen), or gamepad View/Select.
//
// Title elements opt in with qaProps(item, surface, extra): the item travels
// as JSON in `data-qa`, so surfaces need no callbacks and memoised cards
// stay cheap.

import { quickActionsStore } from "../../store/quickActions";
import { getGamepadFocus, triggerSelect } from "../../utils/focusEngine";

const FIELDS = [
  "id",
  "media_type",
  "title",
  "name",
  "poster_path",
  "backdrop_path",
  "release_date",
  "first_air_date",
  "vote_average",
  "season",
  "episode",
];

/**
 * Props for a title element. `extra` carries surface context:
 * { restricted, playlistId, downloadId }.
 */
export function qaProps(item, surface, extra = {}) {
  if (!item?.id) return {};
  const slim = {};
  for (const f of FIELDS) if (item[f] != null) slim[f] = item[f];
  return {
    "data-qa": JSON.stringify({ item: slim, surface, extra }),
  };
}

const targetOf = (el) =>
  el instanceof Element ? el.closest("[data-qa]") : null;

function openFor(el, anchor) {
  const host = targetOf(el);
  if (!host) return false;
  let data;
  try {
    data = JSON.parse(host.getAttribute("data-qa"));
  } catch {
    return false;
  }
  const r = host.getBoundingClientRect();
  quickActionsStore.getState().show({
    ...data,
    anchor: anchor || { x: r.left + r.width / 2, y: r.top + r.height / 2 },
    returnFocus: host,
  });
  return true;
}

/** Gamepad View/Select, or the keyboard: the focused element's own select
 *  action if it has one (an episode's More), else its title's menu. */
export function openForFocused() {
  if (triggerSelect()) return true;
  return openFor(getGamepadFocus() || document.activeElement);
}

const LONG_PRESS_MS = 550;

/** Install the document-level listeners once. Returns an uninstaller. */
export function installQuickActionTriggers() {
  const onContextMenu = (e) => {
    if (!targetOf(e.target)) return;
    e.preventDefault();
    openFor(e.target, { x: e.clientX, y: e.clientY });
  };

  const onKeyDown = (e) => {
    const isMenuKey =
      e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey);
    if (!isMenuKey) return;
    if (openForFocused()) e.preventDefault();
  };

  // Long-press for touch and pen; a mouse has right-click (and a mouse
  // hold is a drag in the reorderable lists).
  let timer = null;
  let swallowClick = false;
  let start = null;
  const cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  const onPointerDown = (e) => {
    if (e.pointerType === "mouse" || !targetOf(e.target)) return;
    start = { x: e.clientX, y: e.clientY };
    const target = e.target;
    timer = setTimeout(() => {
      timer = null;
      swallowClick = openFor(target, start);
    }, LONG_PRESS_MS);
  };
  const onPointerMove = (e) => {
    if (
      timer &&
      start &&
      Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10
    )
      cancel();
  };
  const onClickCapture = (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    e.preventDefault();
    e.stopPropagation();
  };

  document.addEventListener("contextmenu", onContextMenu);
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("pointermove", onPointerMove);
  document.addEventListener("pointerup", cancel);
  document.addEventListener("pointercancel", cancel);
  document.addEventListener("click", onClickCapture, true);
  return () => {
    cancel();
    document.removeEventListener("contextmenu", onContextMenu);
    document.removeEventListener("keydown", onKeyDown);
    document.removeEventListener("pointerdown", onPointerDown);
    document.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerup", cancel);
    document.removeEventListener("pointercancel", cancel);
    document.removeEventListener("click", onClickCapture, true);
  };
}
