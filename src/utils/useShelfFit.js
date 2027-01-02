// ── Home shelves sized to the screen (feedback.md) ────────────────────────────
// A shelf page is two lines of cards, and the whole shelf (title, both lines
// with their names, the dots) should fill the visible height between the
// header and the hint footer, no more, so it can be centred whole. What the
// non-poster parts take depends on the Interface size, Cards per row (from
// 7 the card text is smaller) and the window, so it's measured: from one
// shelf's real height and poster height, the poster width that makes the
// shelf fit exactly. Written to --pg-card-fit on the Home root, the same for
// every shelf (they look the same). CSS keeps an estimate as the fallback.

import { useEffect } from "react";

const RATIO = 1.5; // poster height / width
const SLACK = 12; // px left over, so rounding never overflows

/**
 * The widest poster that lets a shelf fit in `vis` px.
 * @param vis      visible height of the page (minus header / footer)
 * @param shelfH   the shelf's height now
 * @param posterH  one poster's height now
 * @param rows     lines of cards in a shelf page
 * @returns px, or null when it can't be worked out
 */
export function fitCardWidth({ vis, shelfH, posterH, rows = 2 }) {
  if (!(vis > 0 && shelfH > 0 && posterH > 0)) return null;
  const overhead = shelfH - rows * posterH; // titles, names, dots, gaps
  const h = (vis - overhead - SLACK) / rows;
  return h > 40 ? Math.floor(h / RATIO) : null;
}

const SETTLE = 2; // px: growth this small is ignored while the shelf fits

/**
 * Whether to move the fit from `now` to `w`. The measure → resize → measure
 * loop can land on a rounding edge where 237 px says 238 and 238 says 237
 * (the poster isn't exactly 1.5 × the fit; columns and gaps round), which
 * flickered the cards every frame. So: always shrink when the shelf
 * overflows, otherwise only move for a real change (more than SETTLE px).
 * @returns the width to set, or null to leave it
 */
export function nextFit({ now, w, shelfH, vis }) {
  if (!w) return null;
  if (!(now > 0)) return w; // first fit
  if (Math.abs(w - now) < 1) return null;
  if (shelfH > vis) return w < now ? w : null; // overflowing: only shrink
  return Math.abs(w - now) > SETTLE ? w : null;
}

const scrollerOf = (el) => {
  let sc = el?.parentElement;
  while (sc) {
    const o = getComputedStyle(sc).overflowY;
    if (o === "auto" || o === "scroll") return sc;
    sc = sc.parentElement;
  }
  return null;
};

/** Keep --pg-card-fit on `rootRef` fitted (resize, Interface size, Cards per row). */
export function useShelfFit(rootRef, rows = 2) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Full, loaded shelves (skeleton rows have no posters yet; a short
        // shelf has one line): all shelves share one card size.
        // (Layout sizes, not boxes: the focused card is drawn zoomed.)
        const lineCount = (shelf) =>
          new Set(
            [...shelf.querySelectorAll(".paged-grid .card")].map(
              (c) => c.offsetTop,
            ),
          ).size;
        const full = [
          ...root.querySelectorAll(
            "[data-focus-shelf]:not([data-focus-shelf=top])",
          ),
        ].filter((s) => lineCount(s) >= rows);
        const sc = scrollerOf(root);
        if (!full.length || !sc) return;
        const cs = getComputedStyle(sc);
        const vis =
          sc.clientHeight -
          (parseFloat(cs.scrollPaddingTop) || 0) -
          (parseFloat(cs.scrollPaddingBottom) || 0);
        // The tightest shelf decides, so every one fits.
        const ws = full
          .map((shelf) =>
            fitCardWidth({
              vis,
              shelfH: shelf.offsetHeight,
              posterH: shelf.querySelector(".paged-grid .card-poster")
                .offsetHeight,
              rows,
            }),
          )
          .filter(Boolean);
        const w = ws.length ? Math.min(...ws) : null;
        const next = nextFit({
          now: parseFloat(root.style.getPropertyValue("--pg-card-fit")),
          w,
          shelfH: Math.max(...full.map((s) => s.offsetHeight)),
          vis,
        });
        if (next) root.style.setProperty("--pg-card-fit", `${next}px`);
      });
    };
    const ro = new ResizeObserver(fit);
    const sc = scrollerOf(root);
    if (sc) ro.observe(sc);
    ro.observe(root);
    // Cards per row / Interface size change the card text, not the window.
    const mo = new MutationObserver(fit);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style", "data-cards-dense", "class"],
    });
    fit();
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      mo.disconnect();
    };
  }, [rootRef, rows]);
}
