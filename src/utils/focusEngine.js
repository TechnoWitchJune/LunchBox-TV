// ── Focus engine (Phase 2 WP2, design §9.2) ──────────────────────────────────
// The controller focus ring. Replaces streambert's gamepadSpatialNav, which
// hunted for `cursor: pointer` on every div/span on each D-pad press.
//
// What counts as focusable: real interactive elements only (buttons, links,
// inputs, and anything with role="button"/tabindex, see `pressable()`).
//
// Markup the engine understands:
//   data-focus-row="id"      a rail/row: moving along it stays inside it, and
//                            coming back to it lands on the item you left.
//   data-focus-axis="y"      the row runs vertically (the side rail); default x.
//   data-focus-key="…"       a stable id for an item, so focus can be found
//                            again after a re-render or a Back.
//   data-focus-initial       where focus starts on a page (as does a page's
//                            [data-primary-action], its Play button).
//   data-focus-default       where focus lands in a row the first time (the
//                            carousel's centre tile), and where a page starts
//                            if that row is the first thing on it.
//   data-focus-noinitial     never start here (the rail, the top bar).
//   data-gamepad-ignore      skip this subtree entirely.
//   data-focus-clip          a clipping container (carousel): items whose
//                            centre it cuts off aren't focusable.
//   data-gamepad-close       a dialog's close button (not auto-focused).
//   "lbx:activate" event     fired (cancelable) on A before the click.
//
// Focus is remembered per route visit (router entry `key`): Back returns the
// ring to the tile you opened, and each row remembers its column.

import { topDialog, topDialogRoot, closeTopDialog } from "./dialogStack";
import { getInputDevice } from "./inputDevice";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not(:disabled)",
  '[role="button"]:not([aria-disabled="true"])',
  '[tabindex]:not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
].join(",");

const FOCUS_CLASS = "gamepad-focused";
// A page's starting point: explicit, or its primary action (Play).
const INITIAL = "[data-focus-initial], [data-primary-action]";

// ── Pure geometry ────────────────────────────────────────────────────────────

const AXES = {
  // [primary axis, sign]: the edge gap is measured along the primary axis.
  up: ["y", -1],
  down: ["y", 1],
  left: ["x", -1],
  right: ["x", 1],
};

const OFF_BAND = 200;

const span = (r, axis) =>
  axis === "x" ? [r.left, r.right] : [r.top, r.bottom];
const mid = (r, axis) =>
  axis === "x" ? (r.left + r.right) / 2 : (r.top + r.bottom) / 2;

/**
 * Nearest item in a direction (StreamPlay-style spatialTarget). `items` are
 * `{ rect, ...anything }`; returns the winning item or null.
 *
 * An item must lie ahead (its centre past ours along the pressed axis). Score
 * = edge gap along the axis + 2.5 × the gap across it, plus a flat 200 px for
 * leaving our band (the strip we span across the axis). So an item in line
 * beats a nearer diagonal one unless it's much farther away, and rows and
 * columns feel straight. Ties go to the closer centre across the axis.
 */
export function spatialTarget(fromRect, items, dir) {
  const [axis, sign] = AXES[dir];
  const cross = axis === "x" ? "y" : "x";
  const [fa, fb] = span(fromRect, axis);
  const [ca, cb] = span(fromRect, cross);
  const fMid = mid(fromRect, axis);
  const fCross = mid(fromRect, cross);
  let best = null;
  let bestScore = Infinity;
  for (const it of items) {
    const r = it.rect;
    if ((mid(r, axis) - fMid) * sign <= 0) continue;
    const [a, b] = span(r, axis);
    const gap = Math.max(0, sign > 0 ? a - fb : fa - b);
    const [xa, xb] = span(r, cross);
    const crossGap = Math.max(0, xa - cb, ca - xb);
    const score =
      gap +
      crossGap * 2.5 +
      (crossGap > 0 ? OFF_BAND : 0) +
      Math.abs(mid(r, cross) - fCross) * 0.001;
    if (score < bestScore) {
      bestScore = score;
      best = it;
    }
  }
  return best;
}

/** Does `rect` overlap the strip `fromRect` spans across the pressed axis? */
export function inBand(fromRect, rect, dir) {
  const cross = AXES[dir][0] === "x" ? "y" : "x";
  const [ca, cb] = span(fromRect, cross);
  const [xa, xb] = span(rect, cross);
  return xa < cb && xb > ca;
}

// ── DOM helpers ──────────────────────────────────────────────────────────────

function isVisible(el) {
  if (!(el instanceof HTMLElement)) return false;
  if (el.closest("[data-gamepad-ignore]")) return false;
  if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true }))
    return false;
  // Off-screen is fine (rows below the fold are reachable; moving there
  // scrolls them in). Only zero-size elements are out, and ones a
  // [data-focus-clip] container (a carousel) cuts off: centre outside it.
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return false;
  const clip = el.closest("[data-focus-clip]");
  if (clip) {
    const c = clip.getBoundingClientRect();
    const x = (rect.left + rect.right) / 2;
    const y = (rect.top + rect.bottom) / 2;
    if (x < c.left || x > c.right || y < c.top || y > c.bottom) return false;
  }
  return true;
}

// The ring is confined to the top dialog (useDialog), else the page.
function getScopeRoot() {
  return topDialogRoot() || document;
}

function getCandidates(root = getScopeRoot()) {
  return Array.from(root.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    isVisible,
  );
}

const rowOf = (el) => el?.closest?.("[data-focus-row]") || null;
const rowAxis = (row) => (row?.dataset.focusAxis === "y" ? "y" : "x");
const dirAxis = (dir) => (dir === "left" || dir === "right" ? "x" : "y");

function rowById(id) {
  return document.querySelector(`[data-focus-row="${CSS.escape(id)}"]`);
}

/** Where an element is, in terms that survive a re-render. */
function describe(el) {
  const row = rowOf(el);
  const root = getScopeRoot();
  return {
    // Which dialog (or the page) it was in: a descriptor only means
    // something there. An index inside a closed menu isn't a page index.
    root,
    row: row ? row.dataset.focusRow : null,
    key: el.dataset.focusKey || null,
    index: Math.max(0, getCandidates(row || root).indexOf(el)),
  };
}

function resolve(desc) {
  if (!desc) return null;
  if (desc.root && desc.root !== getScopeRoot()) return null;
  const scope = desc.row ? rowById(desc.row) : getScopeRoot();
  if (!scope) return null;
  const cands = getCandidates(scope);
  if (cands.length === 0) return null;
  if (desc.key) {
    // A key can repeat (a carousel loops a short list): take the copy
    // nearest where it was.
    let hit = null;
    cands.forEach((c, i) => {
      if (c.dataset.focusKey !== desc.key) return;
      if (!hit || Math.abs(i - desc.index) < Math.abs(hit.i - desc.index))
        hit = { c, i };
    });
    if (hit) return hit.c;
  }
  return cands[Math.min(desc.index, cands.length - 1)];
}

// ── State ────────────────────────────────────────────────────────────────────

let currentEl = null;
let routeKey = null;
// routeKey → descriptor of the last focused element on that visit.
const routeFocus = new Map();
// `${routeKey}|${rowId}` → descriptor of the last item focused in that row.
const rowMemory = new Map();
let pendingRestore = 0;

const focusSubs = new Set();
/** Called with the ring's element (or null) whenever it moves. */
export function subscribeFocus(fn) {
  focusSubs.add(fn);
  return () => focusSubs.delete(fn);
}
const notifyFocus = () => focusSubs.forEach((f) => f(currentEl));

function clearHighlight() {
  currentEl?.classList.remove(FOCUS_CLASS);
}

function cancelRestore() {
  if (pendingRestore) cancelAnimationFrame(pendingRestore);
  pendingRestore = 0;
}

export function setGamepadFocus(el, { scroll = true } = {}) {
  clearHighlight();
  currentEl = el || null;
  notifyFocus();
  if (!currentEl) return;
  currentEl.classList.add(FOCUS_CLASS);
  try {
    currentEl.focus?.({ preventScroll: true });
  } catch {}
  const desc = describe(currentEl);
  routeFocus.set(routeKey, desc);
  if (desc.row) rowMemory.set(`${routeKey}|${desc.row}`, desc);
  if (scroll) {
    currentEl.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
      behavior: "smooth",
    });
  }
}

/** The ring's element if it's on screen, without side effects (renders). */
export function peekGamepadFocus() {
  return currentEl && currentEl.isConnected ? currentEl : null;
}

/** The focused element. If it was re-rendered away, finds its replacement. */
export function getGamepadFocus() {
  if (currentEl && document.contains(currentEl)) return currentEl;
  if (!currentEl) return null;
  const again = resolve(routeFocus.get(routeKey));
  if (again) setGamepadFocus(again, { scroll: false });
  else currentEl = null;
  return currentEl;
}

export function clearGamepadFocus() {
  cancelRestore();
  clearHighlight();
  currentEl = null;
  notifyFocus();
}

/**
 * A on the focused element. Fires a cancelable `lbx:activate` first, so a
 * control can do something different for the pad than for a mouse click
 * (a carousel side tile opens instead of spinning); otherwise clicks it.
 */
export function confirmGamepadFocus() {
  const el = getGamepadFocus();
  if (!el) return false;
  const ev = new CustomEvent("lbx:activate", { cancelable: true });
  if (el.dispatchEvent(ev)) el.click();
  // A button that restyles itself when pressed (React rewrites its
  // className: "active", btn-ghost → btn-primary) drops the ring's class.
  // Put it back, now and after any later render.
  const keep = () => {
    if (currentEl === el && el.isConnected) el.classList.add(FOCUS_CLASS);
  };
  keep();
  if (typeof requestAnimationFrame === "function")
    requestAnimationFrame(() => {
      keep();
      requestAnimationFrame(keep);
    });
  return true;
}

/** B with a dialog open: close the top one. False if none is open. */
export function dismissActiveOverlay() {
  return closeTopDialog();
}

/** Focusable controls inside `root`, in document order (for dialogs). */
export function focusableIn(root) {
  return getCandidates(root);
}

/** Is the ring showing (even if its element was just re-rendered away)? */
export const ringActive = () => currentEl !== null;

/** Where the ring is now, in a form that survives the element going away.
 *  { el: null } when the ring is showing but its element is gone. */
export function snapshotFocus() {
  const el = getGamepadFocus();
  return el ? { el, desc: describe(el) } : { el: null, desc: null };
}

/** Puts the ring back where `snapshotFocus()` saw it (or its replacement). */
export function restoreFocus(snap) {
  if (!snap) return;
  const el = snap.el?.isConnected ? snap.el : resolve(snap.desc);
  if (el) setGamepadFocus(el, { scroll: false });
}

function pickInitial(candidates) {
  const marked = candidates.find((el) => el.closest(INITIAL));
  if (marked) return marked;
  const pool = candidates.filter((el) => !el.closest("[data-focus-noinitial]"));
  let best = null;
  let bestScore = Infinity;
  for (const el of pool.length ? pool : candidates) {
    const r = el.getBoundingClientRect();
    const score = Math.max(0, r.top) * 2 + Math.max(0, r.left);
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return rowDefault(rowOf(best), candidates) || best;
}

/** A row's own starting item (`data-focus-default`), if it's focusable now. */
function rowDefault(row, candidates) {
  if (!row) return null;
  return (
    candidates.find(
      (c) => row.contains(c) && c.closest("[data-focus-default]"),
    ) || null
  );
}

const withRects = (els) =>
  els.map((el) => ({ el, rect: el.getBoundingClientRect() }));

/** The element a D-pad press should move to, or null to stay put. */
function nextTarget(from, dir, candidates) {
  const fromRect = from.getBoundingClientRect();
  const row = rowOf(from);
  const others = candidates.filter((c) => c !== from);

  if (row && rowAxis(row) === dirAxis(dir)) {
    // Along a row: stay in it while there's somewhere to go.
    const inRow = others.filter((c) => row.contains(c));
    const hit = spatialTarget(fromRect, withRects(inRow), dir);
    if (hit) return hit.el;
    // At its end: leave only for something in line with us and outside any
    // parallel row (the rail beside a home row). Never diagonally into the
    // next row or up to the top bar. "In line" is judged on the target's
    // row, so a whole rail counts, not just the button level with us.
    const out = others.filter((c) => {
      if (row.contains(c)) return false;
      const r = rowOf(c);
      if (r && rowAxis(r) === rowAxis(row)) return false;
      return inBand(fromRect, (r || c).getBoundingClientRect(), dir);
    });
    const esc = spatialTarget(fromRect, withRects(out), dir);
    return esc ? enter(esc.el, row, candidates) : null;
  }

  // Across rows (or a 2-D grid): plain geometry, which may stay in a
  // wrapped row. A row that runs the same way as the press (the side rail,
  // for up/down) is only entered from its side, so it isn't a target here
  // unless there's nothing else that way: otherwise a tall tile low on the
  // screen finds the rail's last button "below" it before the next row.
  const sideways = (c) => {
    const r = rowOf(c);
    return !!r && r !== row && rowAxis(r) === dirAxis(dir);
  };
  const hit =
    spatialTarget(
      fromRect,
      withRects(others.filter((c) => !sideways(c))),
      dir,
    ) || spatialTarget(fromRect, withRects(others), dir);
  return hit ? enter(hit.el, row, candidates) : null;
}

/** Moving onto `el` from `fromRow`: entering a new row lands where you were
 *  last time in it, else on its default item. */
function enter(el, fromRow, candidates) {
  const into = rowOf(el);
  if (!into || into === fromRow) return el;
  const back = resolve(rowMemory.get(`${routeKey}|${into.dataset.focusRow}`));
  if (back && candidates.includes(back)) return back;
  return rowDefault(into, candidates) || el;
}

export function moveGamepadFocus(direction) {
  cancelRestore();
  const candidates = getCandidates();
  if (candidates.length === 0) return;
  const from = getGamepadFocus();
  if (!from || !candidates.includes(from)) {
    setGamepadFocus(pickInitial(candidates));
    return;
  }
  const to = nextTarget(from, direction, candidates);
  if (to) setGamepadFocus(to);
  // Nowhere to go inside a dialog: it may want to hand off (the on-screen
  // keyboard closes on UP from its top row, into the results above it).
  else topDialog()?.edge?.(direction);
}

/**
 * Keyboard arrows (WP4): like the D-pad, but starting from wherever DOM focus
 * is when the ring isn't showing (a Tab or a click put it there).
 */
export function moveFocusByKey(direction) {
  const active = document.activeElement;
  if (
    !getGamepadFocus() &&
    active &&
    active !== document.body &&
    getCandidates().includes(active)
  )
    setGamepadFocus(active, { scroll: false });
  moveGamepadFocus(direction);
}

/** A component moved DOM focus itself (its own arrow keys, Tab): if the ring
 *  is showing, it follows. */
export function syncRingToDomFocus(el) {
  if (!currentEl || el === currentEl) return;
  if (getCandidates().includes(el)) setGamepadFocus(el, { scroll: false });
}

export function ensureInitialFocus() {
  if (getGamepadFocus()) return;
  cancelRestore();
  setGamepadFocus(pickInitial(getCandidates()));
}

/**
 * Tells the engine which route visit is showing (router entry key), and
 * which visits are still on the stack (older ones are forgotten). If the
 * controller was in use, focus goes back to where it was on that visit, or
 * to the page's starting point, once the page has rendered.
 */
export function setFocusRoute(key, liveKeys = null) {
  if (key === routeKey) return;
  // The ring was showing (pad or keyboard, not the mouse): bring it back.
  const padInUse = !!currentEl && getInputDevice() !== "mouse";
  cancelRestore();
  clearHighlight();
  currentEl = null;
  routeKey = key;
  if (liveKeys) {
    const live = new Set(liveKeys);
    for (const k of routeFocus.keys()) if (!live.has(k)) routeFocus.delete(k);
    for (const k of rowMemory.keys())
      if (!live.has(Number(k.split("|")[0]))) rowMemory.delete(k);
  }
  if (!padInUse) return;
  const saved = routeFocus.get(key);
  const start = performance.now();
  const attempt = () => {
    pendingRestore = 0;
    if (currentEl) return;
    const cands = getCandidates();
    const el = saved ? resolve(saved) : cands.find((c) => c.closest(INITIAL));
    // Wait up to ~1.5 s for the page's data, then settle for any start, but
    // not for the rail / top bar alone while the page hasn't rendered
    // anything yet (just after a profile opens): up to 6 s for that.
    const waited = performance.now() - start;
    const content = cands.some((c) => !c.closest("[data-focus-noinitial]"));
    if (el || (content && waited > 1500) || waited > 6000) {
      setGamepadFocus(el || pickInitial(cands));
      return;
    }
    pendingRestore = requestAnimationFrame(attempt);
  };
  pendingRestore = requestAnimationFrame(attempt);
}

/** Test hook: forget everything. */
export function _resetFocusEngine() {
  clearGamepadFocus();
  routeKey = null;
  routeFocus.clear();
  rowMemory.clear();
}
