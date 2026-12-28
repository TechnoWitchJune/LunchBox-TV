// The page's scrollbar, drawn over the content. The native one
// on .main is hidden, so the header, banners and rows run to the right edge;
// this one stays out of sight until the mouse hugs the right edge, then peeks
// in to be dragged or clicked. Mouse only: the pad and keys scroll the page
// themselves, and the bar is invisible to the focus engine.
import { useEffect, useRef, useState } from "react";
import { thumbGeometry, scrollForDrag } from "./pageScrollbarMath";

const EDGE_REM = 1; // how close to the right edge the mouse must be
const HIDE_MS = 600; // lingers this long after the mouse leaves the edge

export default function PageScrollbar({ selector = ".main" }) {
  const [shown, setShown] = useState(false);
  const [geo, setGeo] = useState(null);
  const drag = useRef(null);
  const hideTimer = useRef(0);

  useEffect(() => {
    const main = document.querySelector(selector);
    if (!main) return;
    const rem = () =>
      parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

    // The track runs from under the sticky header to above the hint footer.
    const measure = () => {
      const r = main.getBoundingClientRect();
      const head = main.querySelector(":scope > .topbar");
      const top = head ? head.getBoundingClientRect().bottom : r.top;
      const bar = document.querySelector(".hint-bar");
      const barTop = bar?.offsetParent
        ? bar.getBoundingClientRect().top
        : r.bottom;
      const bottom = Math.min(r.bottom, barTop);
      const g = thumbGeometry({
        trackH: bottom - top,
        clientH: main.clientHeight,
        scrollH: main.scrollHeight,
        scrollTop: main.scrollTop,
        minThumb: 1.5 * rem(),
      });
      setGeo(
        g && {
          ...g,
          top,
          right: window.innerWidth - r.right,
          trackH: bottom - top,
        },
      );
      return { r, top, bottom };
    };

    const show = () => {
      clearTimeout(hideTimer.current);
      setShown(true);
    };
    const hideSoon = () => {
      clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => {
        if (!drag.current) setShown(false);
      }, HIDE_MS);
    };

    const onMove = (e) => {
      if (drag.current) return;
      const { r, top, bottom } = measure();
      const near =
        e.clientX <= r.right &&
        e.clientX >= r.right - EDGE_REM * rem() &&
        e.clientY >= top &&
        e.clientY <= bottom;
      if (near) show();
      else hideSoon();
    };
    const onScroll = () => measure();
    const onLeave = () => hideSoon();

    window.addEventListener("mousemove", onMove, { passive: true });
    document.documentElement.addEventListener("mouseleave", onLeave);
    main.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      clearTimeout(hideTimer.current);
      window.removeEventListener("mousemove", onMove);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      main.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [selector]);

  if (!geo) return null;
  const main = () => document.querySelector(selector);

  const onThumbDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const m = main();
    drag.current = { y: e.clientY, from: m.scrollTop };
  };
  const onThumbMove = (e) => {
    const d = drag.current;
    const m = main();
    if (!d || !m) return;
    m.scrollTop = scrollForDrag({
      from: d.from,
      dy: e.clientY - d.y,
      trackH: geo.trackH,
      thumbH: geo.thumbH,
      clientH: m.clientHeight,
      scrollH: m.scrollHeight,
    });
  };
  const onThumbUp = () => {
    drag.current = null;
  };
  // A click on the track pages towards it, like the native bar.
  const onTrackDown = (e) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    e.preventDefault();
    const m = main();
    const y = e.clientY - geo.top;
    const dir = y < geo.thumbTop ? -1 : 1;
    m.scrollBy({ top: dir * m.clientHeight * 0.9, behavior: "smooth" });
  };

  return (
    <div
      className={`page-scrollbar${shown ? " is-shown" : ""}`}
      style={{ top: geo.top, right: geo.right, height: geo.trackH }}
      onPointerDown={onTrackDown}
      aria-hidden="true"
      data-gamepad-ignore
    >
      <div
        className="page-scrollbar__thumb"
        style={{ top: geo.thumbTop, height: geo.thumbH }}
        onPointerDown={onThumbDown}
        onPointerMove={onThumbMove}
        onPointerUp={onThumbUp}
        onPointerCancel={onThumbUp}
      />
    </div>
  );
}
