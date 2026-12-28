// Geometry for PageScrollbar (kept pure so it can be unit-tested).

/**
 * The thumb's size and offset in a track of `trackH` px, or null when the
 * page doesn't scroll (no bar at all).
 */
export function thumbGeometry({
  trackH,
  clientH,
  scrollH,
  scrollTop,
  minThumb = 24,
}) {
  const range = scrollH - clientH;
  if (!(trackH > 0) || range <= 1) return null;
  const thumbH = Math.min(
    trackH,
    Math.max(minThumb, (trackH * clientH) / scrollH),
  );
  const frac = Math.min(1, Math.max(0, scrollTop / range));
  return { thumbH, thumbTop: frac * (trackH - thumbH) };
}

/** The scrollTop for a thumb dragged `dy` px from where `from` had it. */
export function scrollForDrag({ from, dy, trackH, thumbH, clientH, scrollH }) {
  const range = scrollH - clientH;
  const free = trackH - thumbH;
  if (range <= 0 || free <= 0) return from;
  return Math.min(range, Math.max(0, from + (dy * range) / free));
}
