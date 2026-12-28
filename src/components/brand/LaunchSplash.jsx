import { useCallback, useEffect, useState } from "react";
import BrandLockup from "./BrandLockup";
import { useDialog } from "../../utils/useDialog";
import { storage, STORAGE_KEYS } from "../../utils/storage";

// ── Launch animation (§10.4) ─────────────────────────────────────────────────
// The mark draws in, then the wordmark slides out of it, then it all fades:
// 1.5s over a Home (or profile picker) that's already loading underneath —
// it never gates startup. Skippable on any key, click or controller button,
// always. Reduced motion (the OS setting or Settings → Reduce animations):
// a static lockup that crossfades away. Once per launch (a dev reload counts).
//
// It's a dialog (useDialog) so controller presses go to it, not the page:
// the first press only skips.

export const SPLASH_MS = 1500;
const REDUCED_MS = 900;
const FADE_MS = 300;

const flags = () => {
  try {
    return window.electron?.appFlags || {};
  } catch {
    return {};
  }
};

// Read the setting itself: Root adds body.no-anim in an effect, after this
// first render.
const reducedMotion = () =>
  !!storage.get(STORAGE_KEYS.REDUCE_ANIMATIONS) ||
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export default function LaunchSplash() {
  const [phase, setPhase] = useState(() =>
    flags().noSplash ? "done" : "play",
  );
  const [reduced] = useState(reducedMotion);

  const skip = useCallback(() => {
    setPhase((p) => (p === "play" ? "out" : p));
  }, []);

  // Timeline: play → out (fade) → done (unmounted).
  useEffect(() => {
    if (phase === "play") {
      const t = setTimeout(skip, (reduced ? REDUCED_MS : SPLASH_MS) - FADE_MS);
      return () => clearTimeout(t);
    }
    if (phase === "out") {
      const t = setTimeout(() => setPhase("done"), FADE_MS);
      return () => clearTimeout(t);
    }
  }, [phase, reduced, skip]);

  // Any key or click skips, and is swallowed so it doesn't also act on the
  // page underneath.
  useEffect(() => {
    if (phase === "done") return;
    const swallow = (e) => {
      e.preventDefault();
      e.stopPropagation();
      skip();
    };
    window.addEventListener("keydown", swallow, true);
    window.addEventListener("pointerdown", swallow, true);
    return () => {
      window.removeEventListener("keydown", swallow, true);
      window.removeEventListener("pointerdown", swallow, true);
    };
  }, [phase, skip]);

  const ref = useDialog(skip, {
    enabled: phase !== "done",
    autoFocus: false,
    zIndex: false,
    onPadButton: () => {
      skip();
      return true;
    },
  });

  if (phase === "done") return null;
  return (
    <div
      ref={ref}
      className={`launch-splash${reduced ? " reduced" : ""}${phase === "out" ? " out" : ""}`}
      data-launch-splash={phase}
      aria-hidden="true"
    >
      <BrandLockup size="xl" className="launch-lockup" />
    </div>
  );
}
