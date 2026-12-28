// Interface size and TV overscan (Phase 2 WP6, design §9.3).
//   --ui-scale  1rem = 16px × it. "auto" sizes for 10 feet: the window's
//               height / 630, so 1080p gives ≈1.71 and 14px body text
//               reads as 24px. Fixed choices for desktops / odd TVs.
//   --overscan  % of the screen kept clear on each edge (TVs crop it).
export const UI_SCALES = ["auto", 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2];
export const OVERSCAN_STEPS = [0, 2.5, 5, 7.5, 10];
// 0 = fill the window. A TV that crops its edges needs 2.5–5% (Settings).
export const DEFAULT_OVERSCAN = 0;

export function autoScale(height) {
  const s = (height || 630) / 630;
  return Math.round(Math.min(2.5, Math.max(1, s)) * 100) / 100;
}

export function resolveScale(setting, height) {
  if (setting === "auto" || setting == null || setting === "")
    return autoScale(height);
  const n = Number(setting);
  return Number.isFinite(n) && n > 0
    ? Math.min(3, Math.max(0.5, n))
    : autoScale(height);
}

export function clampOverscan(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return DEFAULT_OVERSCAN;
  return Math.min(10, Math.max(0, n));
}

let current = "auto";
let listening = false;
const onResize = () => apply();
function apply() {
  document.documentElement.style.setProperty(
    "--ui-scale",
    String(resolveScale(current, window.innerHeight)),
  );
}

/** Applies the Interface size; "auto" follows the window's height. */
export function applyUiScale(setting) {
  current = setting ?? "auto";
  apply();
  const auto = current === "auto" || current === "" || current == null;
  if (auto && !listening) {
    window.addEventListener("resize", onResize);
    listening = true;
  } else if (!auto && listening) {
    window.removeEventListener("resize", onResize);
    listening = false;
  }
}

export function applyOverscan(pct) {
  document.documentElement.style.setProperty(
    "--overscan",
    String(clampOverscan(pct ?? DEFAULT_OVERSCAN)),
  );
}
