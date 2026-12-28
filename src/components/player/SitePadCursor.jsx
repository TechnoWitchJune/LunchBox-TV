// Tier 5 site mode (Phase 3 WP4): a controller cursor over a website in the
// player. The site is a normal web page, so the pad drives a pointer:
//   left stick  move (speed follows the push), D-pad  nudge
//   A  click   X  back (the site's own history)   right stick  scroll
//   B  leave the site
// The cursor is drawn by the app (fixed over the webview); A / scroll / hover
// become real mouse events in the guest through the main process
// (player-pointer), so they work in cross-origin frames too.

import { useEffect, useRef, useState } from "react";
import { createPadReader } from "../../utils/padReader";

const SPEED = 1100; // px/s at full push
const DEAD = 0.18;
const NUDGE = 28;
const SCROLL = 1400; // px/s at full push
const MOVE_EVERY_MS = 60;

export default function SitePadCursor({ webviewRef, onExit }) {
  const [pos, setPos] = useState(null);
  const exitRef = useRef(onExit);
  exitRef.current = onExit;

  useEffect(() => {
    const reader = createPadReader();
    let raf = 0;
    let last = performance.now();
    let lastMove = 0;
    let p = null; // px within the webview
    let wheel = 0;

    const send = (input) => {
      const wv = webviewRef.current;
      if (!wv) return;
      try {
        window.electron?.playerPointer?.(wv.getWebContentsId(), input);
      } catch {}
    };

    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const wv = webviewRef.current;
      if (!wv) return;
      const rect = wv.getBoundingClientRect();
      if (!rect.width) return;
      if (!p) p = { x: rect.width / 2, y: rect.height / 2 };
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const focused =
        document.visibilityState !== "hidden" &&
        (document.hasFocus() || document.activeElement === wv);
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let moved = false;

      for (const ev of reader.step(pads, now, focused)) {
        if (ev.type === "down") {
          if (ev.button === 0) send({ type: "click", x: p.x, y: p.y });
          else if (ev.button === 1) exitRef.current?.();
          else if (ev.button === 2) send({ type: "back" });
        } else if (ev.type === "dir") {
          const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[
            ev.dir
          ];
          // The stick also emits directions; only the D-pad nudges.
          const pad = [...pads].find((g) => g && g.index === ev.pad);
          const dpad = pad?.buttons?.slice(12, 16).some((b) => b?.pressed);
          if (d && dpad) {
            p.x += d[0] * NUDGE;
            p.y += d[1] * NUDGE;
            moved = true;
          }
        }
      }

      if (focused) {
        for (const g of pads) {
          if (!g || !g.connected) continue;
          const [lx = 0, ly = 0, rx = 0, ry = 0] = g.axes || [];
          const mag = Math.hypot(lx, ly);
          if (mag > DEAD) {
            const k = ((mag - DEAD) / (1 - DEAD)) ** 2 * SPEED * dt;
            p.x += (lx / mag) * k;
            p.y += (ly / mag) * k;
            moved = true;
          }
          if (Math.abs(ry) > DEAD && Math.abs(ry) > Math.abs(rx))
            wheel += ry * SCROLL * dt;
          break; // the first connected pad steers
        }
      }

      p.x = Math.max(0, Math.min(rect.width - 1, p.x));
      p.y = Math.max(0, Math.min(rect.height - 1, p.y));
      if (moved) setPos({ x: rect.left + p.x, y: rect.top + p.y });
      if (now - lastMove > MOVE_EVERY_MS) {
        if (moved) send({ type: "move", x: p.x, y: p.y });
        if (Math.abs(wheel) >= 1) {
          send({ type: "wheel", x: p.x, y: p.y, dy: wheel });
          wheel = 0;
        }
        lastMove = now;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [webviewRef]);

  if (!pos) return null;
  return (
    <div
      className="site-pad-cursor"
      data-site-cursor
      aria-hidden="true"
      style={{ left: pos.x, top: pos.y }}
    />
  );
}
