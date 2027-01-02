// ── Focus engine (Phase 2 WP2, design §9.2) ──────────────────────────────────
// The controller focus ring. Replaces streambert's gamepadSpatialNav, which
// hunted for `cursor: pointer` on every div/span on each D-pad press.
//
// What counts as focusable: real interactive elements only (buttons, links,
// inputs, and anything with role="button"/tabindex, see `pressable()`).
//
// Markup the engine understands:
//   data-focus-row="id"      a rail/row: moving along it stays inside it (in
//                            line: a header's "See all" is up, not along).
//                            Coming back to it from the side lands on the
//                            item you left; up / down go straight to the
//                            item above / below.
//   data-focus-axis="y"      the row runs vertically (the side rail); default x.
//   data-focus-key="…"       a stable id for an item, so focus can be found
//                            again after a re-render or a Back.
//   data-focus-initial       where focus starts on a page (as does a page's
//                            [data-primary-action], its Play button).
//   data-focus-default       where focus lands in a row the first time (the
//                            carousel's centre tile), and where a page starts
//                            if that row is the first thing on it.
//   data-focus-noinitial     never start here (the rail, the top bar).
//   data-focus-fallback      up/down reach this (the top bar) only when
//                            nothing else lies that way: the page above a
//                            row comes first, even when it's scrolled away.
//   data-gamepad-ignore      skip this subtree entirely.
//   data-focus-end="prev|next"  a row's ‹ › button: reached only by moving
//                            along the row past its last item (never from
//                            above or below); LB / RB press it (pageRow).
//   data-focus-shelf         a home shelf (row): focusing anything in it
//                            centres the whole shelf in the view; ="top"
//                            (the hero) scrolls to the very top. The last
//                            shelf ends at the bottom (centring is clamped).
//   data-focus-back-top      a long results grid (search pages): B in it
//                            first takes the ring back up to the page's
//                            data-focus-back-target (its search field), so
//                            the query and filters are one press away;
//                            B again leaves the page as usual.
//   data-focus-clip          a clipping container (carousel): items whose
//                            centre it cuts off aren't focusable.
//   data-gamepad-close       a dialog's close button (not auto-focused).
//   data-select-hint="…"     View/Select (−) does this element's own thing
//                            (the label is its footer hint): it gets a
//                            "lbx:select" event (triggerSelect). Else the
//                            button opens the quick-actions menu.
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
const RAIL = '[data-focus-row="rail"]';
const FALLBACK = "[data-focus-fallback]";
const SHELF = "[data-focus-shelf]";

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

const isEnd = (el) => !!el?.hasAttribute?.("data-focus-end");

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
    // Counted among its own kind: a row's ‹ › come and go (disabled on the
    // first / last page), and a card must not turn into the ‹ when it does.
    end: isEnd(el),
    index: Math.max(
      0,
      getCandidates(row || root)
        .filter((c) => isEnd(c) === isEnd(el))
        .indexOf(el),
    ),
  };
}

function resolve(desc) {
  if (!desc) return null;
  const scopeRoot = getScopeRoot();
  if (desc.root && desc.root !== scopeRoot) {
    // The dialog it was in has gone and one is open again (a cast list
    // reopened on Back from an actor page): only the same keyed item.
    if (!desc.key || desc.root.isConnected || scopeRoot === document)
      return null;
    return (
      getCandidates(scopeRoot).find((c) => c.dataset.focusKey === desc.key) ||
      null
    );
  }
  const scope = desc.row ? rowById(desc.row) : getScopeRoot();
  if (!scope) return null;
  const all = getCandidates(scope);
  if (all.length === 0) return null;
  const same = all.filter((c) => isEnd(c) === !!desc.end);
  const cands = same.length ? same : all;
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
let currentDesc = null;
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

// A control that restyles itself when pressed (React rewrites its className:
// "active", "is-on") drops the ring's class. Put it back in the same
// microtask, before the browser paints, so the ring never blinks off (and
// its fill doesn't fade back in: feedback.md, the search page's buttons).
const classKeeper =
  typeof MutationObserver === "function"
    ? new MutationObserver(() => {
        if (
          currentEl?.isConnected &&
          !currentEl.classList.contains(FOCUS_CLASS)
        )
          currentEl.classList.add(FOCUS_CLASS);
      })
    : null;

function clearHighlight() {
  classKeeper?.disconnect();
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
  classKeeper?.observe(currentEl, {
    attributes: true,
    attributeFilter: ["class"],
  });
  try {
    currentEl.focus?.({ preventScroll: true });
  } catch {}
  // Something that can't take DOM focus (a [role=button] without tabindex)
  // leaves it where it was: if that's the side menu, it would stay open
  // (:focus-within) and dialogs would hand focus back to it. Let it go.
  const active = document.activeElement;
  if (
    active !== currentEl &&
    active?.closest?.(RAIL) &&
    !currentEl.closest(RAIL)
  )
    active.blur();
  const desc = describe(currentEl);
  currentDesc = desc;
  // The side menu isn't a place to come back to: a page remembers the last
  // thing focused in its content, so returning to it (or leaving the menu)
  // lands there and the menu folds away.
  if (!currentEl.closest(RAIL)) routeFocus.set(routeKey, desc);
  if (desc.row && !isEnd(currentEl))
    rowMemory.set(`${routeKey}|${desc.row}`, desc);
  if (scroll) scrollToRing(currentEl);
}

// Shelf scrolling is animated here, not by the browser's smooth scroll
// (whose speed can't be set): quicker, so moving between shelves is snappy.
const SHELF_SCROLL_MS = 280;
let shelfAnim = 0;

function animateScroll(sc, top) {
  if (shelfAnim) cancelAnimationFrame(shelfAnim);
  shelfAnim = 0;
  const max = sc.scrollHeight - sc.clientHeight;
  const to = Math.max(0, Math.min(max, Math.round(top)));
  const from = sc.scrollTop;
  if (Math.abs(to - from) < 1) return;
  const instant =
    document.body.classList.contains("no-anim") ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (instant || typeof requestAnimationFrame !== "function") {
    sc.scrollTop = to;
    return;
  }
  const t0 = performance.now();
  const ease = (t) => 1 - Math.pow(1 - t, 3); // ease-out
  const step = (now) => {
    const t = Math.min(1, (now - t0) / SHELF_SCROLL_MS);
    sc.scrollTop = from + (to - from) * ease(t);
    shelfAnim = t < 1 ? requestAnimationFrame(step) : 0;
  };
  shelfAnim = requestAnimationFrame(step);
}

/** A shelf's drawn extent: its first child's top to its last child's
 *  bottom (title to dots), without the section's own spacing. */
function shelfExtent(shelf) {
  const kids = Array.from(shelf.children).filter(
    (c) => c.getBoundingClientRect().height > 0,
  );
  const r = shelf.getBoundingClientRect();
  if (!kids.length) return { top: r.top, bottom: r.bottom };
  return {
    top: Math.min(...kids.map((c) => c.getBoundingClientRect().top)),
    bottom: Math.max(...kids.map((c) => c.getBoundingClientRect().bottom)),
  };
}

/** Bring the ring's element into view: its whole shelf, in one place for
 *  every item in it (centred, or under the header if it's too tall), so
 *  moving along / within a shelf doesn't move the page. */
function scrollToRing(el) {
  const shelf = el.closest("[data-focus-shelf]");
  const nearest = () =>
    el.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
      behavior: "smooth",
    });
  if (!shelf) return nearest();
  const m = ringMove(el);
  if (!m) return nearest();
  animateScroll(m.sc, m.sc.scrollTop + m.delta);
}

/** How far the page should scroll to put `el`'s shelf in its place
 *  (centred, or under the header if it's too tall): { sc, delta }, or null
 *  when it isn't in a shelf on a scrolling page. */
function ringMove(el) {
  const shelf = el.closest("[data-focus-shelf]");
  if (!shelf) return null;
  let sc = shelf.parentElement;
  while (sc && !scrollsY(sc)) sc = sc.parentElement;
  if (!sc) return null;
  if (shelf.dataset.focusShelf === "top") return { sc, delta: -sc.scrollTop };
  // What the sticky header and the hint footer leave visible (scroll-padding).
  const cs = getComputedStyle(sc);
  const box = sc.getBoundingClientRect();
  const visTop = box.top + (parseFloat(cs.scrollPaddingTop) || 0);
  const visBottom =
    box.top + sc.clientHeight - (parseFloat(cs.scrollPaddingBottom) || 0);
  const ext = shelfExtent(shelf);
  let delta;
  if (ext.bottom - ext.top <= visBottom - visTop) {
    delta = (ext.top + ext.bottom) / 2 - (visTop + visBottom) / 2;
  } else {
    // Taller than the view: its top under the header, unless that hides
    // the item itself (then just enough to show it).
    delta = ext.top - visTop;
    const r = el.getBoundingClientRect();
    if (r.bottom - delta > visBottom) delta = r.bottom - visBottom;
  }
  // Clamped to what the page can scroll.
  const max = sc.scrollHeight - sc.clientHeight;
  const to = Math.max(0, Math.min(max, sc.scrollTop + delta));
  return { sc, delta: to - sc.scrollTop };
}

// After Back puts the ring back on a shelf, the page is still settling:
// the card size is measured (useShelfFit), shelves above fill in, the hint
// footer comes back. Each moves the shelf off centre (31 px seen), so keep it centred while
// the page settles (about 2.5 s), until the ring moves.
const SETTLE_MS = 2500;
let settleStop = null;
function keepCentredWhileSettling(el) {
  settleStop?.();
  if (
    !el?.closest?.("[data-focus-shelf]") ||
    typeof requestAnimationFrame !== "function"
  )
    return;
  const t0 = performance.now();
  let frame = 0;
  const tick = (now) => {
    if (currentEl !== el || !el.isConnected || now - t0 > SETTLE_MS)
      return stop();
    // Not while a scroll is animating (it's on its way there).
    const m = !shelfAnim && ringMove(el);
    if (m && Math.abs(m.delta) > 2)
      animateScroll(m.sc, m.sc.scrollTop + m.delta);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  function stop() {
    cancelAnimationFrame(frame);
    if (settleStop === stop) settleStop = null;
  }
  settleStop = stop;
}

/** The ring's element if it's on screen, without side effects (renders). */
export function peekGamepadFocus() {
  return currentEl && currentEl.isConnected ? currentEl : null;
}

/** The focused element. If it was re-rendered away, finds its replacement. */
export function getGamepadFocus() {
  if (currentEl && document.contains(currentEl)) return currentEl;
  if (!currentEl) return null;
  const again = resolve(currentDesc);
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
  // If it restyled itself synchronously, the class keeper (above) has
  // queued the fix; this covers no-MutationObserver environments.
  if (currentEl === el && el.isConnected) el.classList.add(FOCUS_CLASS);
  return true;
}

/** View/Select (−) or Shift+F10 on an element with its own select action
 *  (data-select-hint): fire "lbx:select" on it. False if it has none. */
export function triggerSelect() {
  const el = getGamepadFocus() || document.activeElement;
  const host = el?.closest?.("[data-select-hint]");
  if (!host) return false;
  host.dispatchEvent(new CustomEvent("lbx:select"));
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
  const pool = candidates.filter(
    (el) => !el.closest("[data-focus-noinitial]") && !isEnd(el),
  );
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
  // A row's ‹ › buttons are only for moving along it, past its end.
  const others = candidates.filter((c) => c !== from && !isEnd(c));

  if (row && rowAxis(row) === dirAxis(dir)) {
    // Along a row: stay in it while there's somewhere to go.
    const inRow = others.filter((c) => row.contains(c));
    const end = isEnd(from) ? from.dataset.focusEnd : null;
    const want = dir === "right" ? "next" : dir === "left" ? "prev" : null;
    // Along the row means in line with us: a header control (a row's
    // "See all", above its tiles) is reached with up, never sideways.
    const lined = inRow.filter((c) =>
      inBand(fromRect, c.getBoundingClientRect(), dir),
    );
    if (end && end !== want) {
      // On an arrow, back the other way: the row's nearest item.
      const r = withRects(inRow);
      const hit =
        spatialTarget(fromRect, withRects(lined), dir) ||
        spatialTarget(fromRect, r, dir);
      if (hit) return hit.el;
      const edge = r.sort((a, b) =>
        want === "next"
          ? a.rect.left - b.rect.left
          : b.rect.right - a.rect.right,
      )[0];
      return edge?.el || null;
    }
    // On past an arrow: leave the row, as from its end (‹ → the rail).
    const hit = end ? null : spatialTarget(fromRect, withRects(lined), dir);
    if (hit) return hit.el;
    // At the end of the row: its ‹ / › button, if it has one (not from a
    // header above it: the arrows go with the tiles).
    const arrow =
      !end &&
      want &&
      candidates.find(
        (c) =>
          row.contains(c) &&
          c.dataset.focusEnd === want &&
          fromRect.bottom > c.getBoundingClientRect().top,
      );
    if (arrow) return arrow;
    // A column (the side rail) stops at its ends: up from its top item
    // would otherwise find the page beside it, under the expanded menu.
    if (rowAxis(row) === "y") return null;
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
  // for up/down) is only ever entered from its side: never a target here,
  // or a tall tile low on the screen (or the page's last control) finds
  // the rail's buttons "below" it.
  const sideways = (c) => {
    const r = rowOf(c);
    return !!r && r !== row && rowAxis(r) === dirAxis(dir);
  };
  // The top bar is a last resort: up from a row finds the row (or hero)
  // above it first, even scrolled out of view, not the bar fixed over it.
  const fallback = (c) => !from.closest(FALLBACK) && !!c.closest(FALLBACK);
  // Up / down never moves along our own line: a focused tile is lifted a
  // little, so its neighbours read as just "below" it, and down on the last
  // shelf would step sideways. (A wrapped grid's next line still counts.)
  const sameLine = (c) => {
    if (dirAxis(dir) !== "y" || !row || !row.contains(c)) return false;
    const r = c.getBoundingClientRect();
    const overlap =
      Math.min(r.bottom, fromRect.bottom) - Math.max(r.top, fromRect.top);
    return overlap > 0.5 * Math.min(r.height, fromRect.height);
  };
  const ahead = others.filter((c) => !sideways(c) && !sameLine(c));
  const tiers = [ahead.filter((c) => !fallback(c)), ahead];
  let hit = null;
  for (const t of tiers)
    if ((hit = spatialTarget(fromRect, withRects(t), dir))) break;
  if (!hit) return null;
  // Up / down never skips a shelf. A short shelf (a card or two, off to
  // one side) scores worse than the one past it, straight below. So if a
  // shelf lies between us and the hit, go into the nearest one instead, at
  // its card closest across (feedback.md: short shelves).
  if (dirAxis(dir) === "y") {
    const near = shelfBetween(from, fromRect, hit.el, tiers[0], dir);
    if (near) hit = near;
  }
  // Down into the next shelf lands on its tiles, not the See all in its
  // header ("See all" is up from its own tiles): it can sit straight below
  // a tile when the shelf above is narrower, and would knock the column
  // off. Aimed within that shelf, so a short shelf is never skipped.
  if (dir === "down" && hit.el.closest("[data-see-all]")) {
    const shelf = hit.el.closest(SHELF);
    if (shelf && !shelf.contains(from)) {
      const tiles = ahead.filter(
        (c) => shelf.contains(c) && !c.closest("[data-see-all]"),
      );
      const inShelf = spatialTarget(fromRect, withRects(tiles), dir);
      if (inShelf) hit = inShelf;
    }
  }
  // Straight up or down into a row lands on what's above or below us, not
  // where that row was last left (or its centre tile).
  const into = rowOf(hit.el);
  if (dirAxis(dir) === "y" && into && rowAxis(into) === "x") return hit.el;
  return enter(hit.el, row, candidates);
}

/**
 * The nearest shelf ahead of `from` that the up / down hit `hitEl` would skip
 * over, as its best item `{ el, rect }` (a tile rather than its header's See
 * all), or null when nothing lies between.
 */
function shelfBetween(from, fromRect, hitEl, pool, dir) {
  const sign = AXES[dir][1];
  const hitShelf = hitEl.closest(SHELF);
  const hitRect = (hitShelf || hitEl).getBoundingClientRect();
  // How far ahead a rect's near edge is; negative = not past it.
  const lead = (r) =>
    sign > 0 ? r.top - fromRect.bottom : fromRect.top - r.bottom;
  const hitLead = lead(hitRect);
  const byShelf = new Map();
  for (const c of pool) {
    const shelf = c.closest(SHELF);
    if (!shelf || shelf === hitShelf || shelf.contains(from)) continue;
    if (!byShelf.has(shelf)) byShelf.set(shelf, []);
    byShelf.get(shelf).push(c);
  }
  let best = null;
  let bestLead = Infinity;
  for (const shelf of byShelf.keys()) {
    const r = shelf.getBoundingClientRect();
    const l = lead(r);
    if (l < -0.5 * r.height || l >= hitLead || l >= bestLead) continue;
    best = shelf;
    bestLead = l;
  }
  if (!best) return null;
  const items = byShelf.get(best);
  const tiles = items.filter((c) => !c.closest("[data-see-all]"));
  return (
    spatialTarget(fromRect, withRects(tiles.length ? tiles : items), dir) ||
    null
  );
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

const scrollsY = (el) => {
  if (!el || el.scrollHeight <= el.clientHeight + 1) return false;
  const o = getComputedStyle(el).overflowY;
  return o === "auto" || o === "scroll";
};

/**
 * What the right stick scrolls: the scrollable box around the ring (a
 * dialog's list, the page), else the top dialog's scroll body, else the
 * page. Null when nothing there scrolls.
 */
export function scrollTarget() {
  const root = topDialogRoot();
  const el = peekGamepadFocus();
  if (el && (!root || root.contains(el))) {
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (scrollsY(p)) return p;
      if (p === root) break;
    }
  }
  const scope = root || document;
  for (const c of scope.querySelectorAll("[data-scroll-body]"))
    if (scrollsY(c)) return c;
  if (!root)
    return scrollsY(document.querySelector(".main"))
      ? document.querySelector(".main")
      : null;
  if (scrollsY(root)) return root;
  for (const c of root.querySelectorAll("*")) if (scrollsY(c)) return c;
  return null;
}

// Sub-pixel steps add up here: scrollTop rounds what it's given.
let scrollCarry = 0;
let scrollCarryEl = null;
/** Right stick: scroll by `dy` pixels (no smooth: it runs every frame). */
export function scrollByStick(dy) {
  const t = scrollTarget();
  if (!t) return false;
  if (t !== scrollCarryEl) {
    scrollCarryEl = t;
    scrollCarry = 0;
  }
  scrollCarry += dy;
  const whole = Math.trunc(scrollCarry);
  if (whole) {
    t.scrollTop += whole;
    scrollCarry -= whole;
  }
  return true;
}

/** The ring's row's ‹ › button for `dir` (-1 prev, 1 next), if it has
 *  them; null otherwise (LB / RB then switch tabs). */
export function rowArrow(dir) {
  const row = rowOf(peekGamepadFocus());
  if (!row) return null;
  const b = row.querySelector(
    `[data-focus-end="${dir < 0 ? "prev" : "next"}"]`,
  );
  return b && isVisible(b) ? b : null;
}

/** Does the ring's row page with LB / RB? */
export const ringRowPages = () => !!(rowArrow(-1) || rowArrow(1));

/** LB / RB in a row with ‹ ›: press it; the ring stays in the row (on the
 *  same position, or on the arrow it was on). False if there's no row. */
/** B in a results grid (data-focus-back-top): the ring back to the page's
 *  search field (data-focus-back-target), scrolled to the top. False if the
 *  ring isn't in one (B does its usual thing). */
export function backToTop(el = peekGamepadFocus()) {
  if (!el?.closest?.("[data-focus-back-top]")) return false;
  const target = document.querySelector("[data-focus-back-target]");
  if (!target || !target.isConnected) return false;
  setGamepadFocus(target);
  // The keyboard types there next (no on-screen keyboard: that's A on it).
  target.focus?.({ preventScroll: true });
  return true;
}

/** The ring's shelf's See all button (Home rows), if it has one. X / Shift+Enter press it. */
export function shelfSeeAll(el = peekGamepadFocus() || document.activeElement) {
  const shelf = el?.closest?.("[data-focus-shelf]");
  return shelf?.querySelector("[data-see-all]") || null;
}

export function pageRow(dir) {
  if (!ringRowPages()) return false;
  const b = rowArrow(dir);
  if (b && !b.disabled) b.click();
  // The row re-renders its items (a new page, a carousel turning): put the
  // ring back on the same position once it has settled.
  const settle = () => {
    if (!currentEl) return;
    if (!currentEl.isConnected) getGamepadFocus();
    else currentEl.classList.add(FOCUS_CLASS);
  };
  for (const ms of [0, 120, 450, 900]) setTimeout(settle, ms);
  return true;
}

/** LB / RB switched tabs: if the ring was in that tab bar, it moves to the
 *  new current tab (once the page has re-rendered), so focused and
 *  selected stay the same tab. */
export function followTabStep() {
  const bar = peekGamepadFocus()?.closest("[data-tab-bar]");
  if (!bar) return;
  const go = () => {
    if (!currentEl || !bar.contains(currentEl) || !bar.isConnected) return;
    const cur = bar.querySelector('.active, [aria-selected="true"]');
    if (cur && cur !== currentEl && isVisible(cur))
      setGamepadFocus(cur, { scroll: false });
  };
  for (const ms of [0, 60, 200]) setTimeout(go, ms);
}

/** Is the ring in the side menu? */
export function ringInRail() {
  return !!peekGamepadFocus()?.closest(RAIL);
}

/** Start: put the ring on the side menu (on the current page's item). */
export function enterRail() {
  const rail = document.querySelector(RAIL);
  if (!rail) return false;
  const el =
    rail.querySelector(".sidebar-btn.active") ||
    rail.querySelector('[data-rail="home"]') ||
    getCandidates(rail)[0];
  if (!el) return false;
  cancelRestore();
  setGamepadFocus(el);
  return true;
}

/** Leave the side menu for the page: where the ring last was on it, or
 *  the page's starting point. False if the ring wasn't in the menu. */
export function leaveRail() {
  if (!ringInRail()) return false;
  const saved = resolve(routeFocus.get(routeKey));
  const el =
    saved && !saved.closest(RAIL)
      ? saved
      : pickInitial(getCandidates().filter((c) => !c.closest(RAIL)));
  if (!el) return false;
  cancelRestore();
  setGamepadFocus(el);
  return true;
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
  // The ring was showing (pad or keyboard, not the mouse), or was about to
  // (Back pressed before the last page's ring came up): bring it back.
  const padInUse =
    (!!currentEl || !!pendingRestore) && getInputDevice() !== "mouse";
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
  // Picked from the side menu: fold it now, not when the page has loaded.
  if (document.activeElement?.closest?.(RAIL)) document.activeElement.blur();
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
      if (el) keepCentredWhileSettling(currentEl);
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
