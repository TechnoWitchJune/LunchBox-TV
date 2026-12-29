// ── Find a better stream (Phase 4 S3) ─────────────────────────────────────────
// The rules: how good a stream is to watch (picture, and whether the
// connection keeps up), the short speed test a candidate gets, and whether a
// candidate beats what's playing. The player (DirectPlayer) runs the search.
//
// Probe (notes/phase-4.md, S3): the good sources all give 1080p and download
// at 6–22× real time; a weak one gives 620–1080p at 1.3–4.7×. A short test
// (3 segments) holds within about ±30 % minutes later, so speeds compare in
// bands, not raw numbers.

/** Minimum quality choices (0 = any). */
export const MIN_QUALITIES = [0, 480, 720, 1080];
/** How long the search may take. */
export const BETTER_MS = 30000;
/** Segments the speed test downloads (from the middle of the title). */
const TEST_SEGMENTS = 3;
/** The speed test's deadline. */
const TEST_LIMIT_MS = 8000;
/** Stalls that make the stream playing count as a poor connection. */
const STALLS_POOR = 2;

/**
 * Seconds of video per second of download → 0 poor (stutters), 1 marginal,
 * 2 good; null when unknown (counted as good: nothing says otherwise).
 */
export const speedBand = (x) =>
  x == null || !Number.isFinite(x) ? null : x < 1.5 ? 0 : x < 3 ? 1 : 2;

/**
 * What a stream is worth watching: compared field by field, larger first.
 * @param s   { height, x (× real time), stalls? }
 * @param o   { min (p, 0 = any), cap (p: the most the screen shows) }
 */
export function watchKey(s, { min = 0, cap = 1080 } = {}) {
  const h = Math.min(Number(s?.height) || 0, cap);
  let band = speedBand(s?.x);
  if ((s?.stalls || 0) >= STALLS_POOR) band = 0;
  if (band == null) band = 2;
  return [
    !min || h >= min ? 1 : 0, // meets the minimum
    band > 0 ? 1 : 0, // keeps up (a 720p that plays beats a 1080p that stutters)
    h, // the picture
    band, // how comfortably
  ];
}

const cmp = (a, b) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
};

/**
 * The candidate to switch to, or null when none is better than what's
 * playing. Among candidates: the best to watch, then the more reliable on
 * this show (`rate`), then the faster (`x`). A tie with what's playing
 * doesn't switch (no change for noise).
 * @param current     { height, x, stalls }
 * @param candidates  [{ sourceId, height, x, rate }]
 */
export function pickBetter(current, candidates, opts = {}) {
  const best = bestCandidate(candidates, opts);
  if (!best) return null;
  return cmp(watchKey(best, opts), watchKey(current, opts)) > 0 ? best : null;
}

/** The best of `candidates` (see pickBetter), or null. */
export function bestCandidate(candidates, opts = {}) {
  const ranked = [...(candidates || [])].sort((a, b) =>
    cmp(
      [...watchKey(b, opts), b.rate ?? 0.5, b.x ?? 0],
      [...watchKey(a, opts), a.rate ?? 0.5, a.x ?? 0],
    ),
  );
  return ranked[0] || null;
}

/**
 * Nothing can beat this on picture or connection: it meets the minimum,
 * shows the most the screen does, and downloads comfortably. (The search
 * can stop.)
 */
export function isTop(s, opts = {}) {
  const [meets, plays, h, band] = watchKey(s, opts);
  return (
    !!meets && !!plays && h >= (opts.cap ?? 1080) && band === 2 && s?.x != null
  );
}

/** The cap for comparing: Settings' Highest quality, else 1080p. */
export const compareCap = (settingCap) =>
  Number(settingCap) > 0 ? Number(settingCap) : 1080;

// ── The speed test ───────────────────────────────────────────────────────

/** Variants of a master playlist: [{ height, bandwidth, uri }]. */
export function parseMaster(text, base) {
  const lines = String(text || "").split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith("#EXT-X-STREAM-INF")) continue;
    const h = Number((lines[i].match(/RESOLUTION=\d+x(\d+)/) || [])[1]) || 0;
    const b = Number((lines[i].match(/[:,]BANDWIDTH=(\d+)/) || [])[1]) || 0;
    let j = i + 1;
    while (j < lines.length && (!lines[j].trim() || lines[j].startsWith("#")))
      j++;
    if (lines[j])
      out.push({ height: h, bandwidth: b, uri: abs(lines[j], base) });
  }
  return out;
}

/** Segments of a media playlist: [{ uri, d (s) }]. */
export function parseMedia(text, base) {
  const out = [];
  let d = 0;
  for (const l of String(text || "").split(/\r?\n/)) {
    if (l.startsWith("#EXTINF:")) d = parseFloat(l.slice(8)) || 0;
    else if (l.trim() && !l.startsWith("#")) {
      out.push({ uri: abs(l.trim(), base), d });
      d = 0;
    }
  }
  return out;
}

/** The variant the player would show: the highest at or under `cap`. */
export function pickVariant(variants, cap = 1080) {
  const fit = variants
    .filter((v) => !v.height || v.height <= cap)
    .sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
  return (
    fit[0] ||
    [...variants].sort(
      (a, b) => a.height - b.height || a.bandwidth - b.bandwidth,
    )[0] ||
    null
  );
}

function abs(u, base) {
  try {
    return new URL(u, base).href;
  } catch {
    return u;
  }
}

/**
 * Download a few segments of a relay stream's variant (at or under `cap`)
 * and time them. → { height, bandwidth, x (× real time), mbps } or
 * { error }. Through the relay: the same path the player's video takes.
 */
export async function speedTest(
  relayUrl,
  {
    cap = 1080,
    fetchFn = fetch,
    limitMs = TEST_LIMIT_MS,
    random = Math.random,
  } = {},
) {
  // One deadline for the whole test: a stream this slow is slow.
  const ctl =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => ctl?.abort(), limitMs);
  const get = async (u) => {
    const r = await fetchFn(u, { cache: "no-store", signal: ctl?.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r;
  };
  let height = 0;
  let bandwidth = 0;
  let t0 = null;
  let bytes = 0;
  let secs = 0;
  const result = () => {
    const took = Math.max(1, performance.now() - t0) / 1000;
    return {
      height,
      bandwidth,
      x: Math.round((secs / took) * 10) / 10,
      mbps: Math.round(((bytes * 8) / took / 1e6) * 10) / 10,
    };
  };
  try {
    let text = await (await get(relayUrl)).text();
    let media = relayUrl;
    if (/#EXT-X-STREAM-INF/.test(text)) {
      const v = pickVariant(parseMaster(text, relayUrl), cap);
      if (!v) return { error: "no variants" };
      ({ height, bandwidth } = v);
      media = v.uri;
      text = await (await get(media)).text();
    }
    const segs = parseMedia(text, media);
    if (segs.length < TEST_SEGMENTS + 1)
      return { error: "few segments", height };
    // Somewhere in the middle, not the same spot each time (a test repeated
    // on the same stream would be served from the cache).
    const span = Math.max(0, segs.length - TEST_SEGMENTS);
    const from = Math.floor(span * (0.3 + random() * 0.4));
    t0 = performance.now();
    for (const s of segs.slice(from, from + TEST_SEGMENTS)) {
      bytes += (await (await get(s.uri)).arrayBuffer()).byteLength;
      secs += s.d;
    }
    return result();
  } catch (e) {
    // Out of time while downloading: what it managed is its speed.
    if (ctl?.signal.aborted && t0 != null) return { ...result(), slow: true };
    return { error: ctl?.signal.aborted ? "timeout" : String(e?.message || e) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What's playing, from hls.js's own numbers: the height it would show (at
 * or under `cap`) and its bandwidth estimate against that level's bitrate.
 * @param c { levels: [{ height, bitrate }], bandwidth, stalls, videoHeight }
 */
export function currentStream(c, cap = 1080) {
  const levels = (c?.levels || []).filter((l) => l.height > 0);
  if (!levels.length)
    return { height: c?.videoHeight || 0, x: null, stalls: c?.stalls || 0 };
  const v = pickVariant(
    levels.map((l) => ({ height: l.height, bandwidth: l.bitrate })),
    cap,
  );
  const x =
    c.bandwidth > 0 && v.bandwidth > 0
      ? Math.round((c.bandwidth / v.bandwidth) * 10) / 10
      : null;
  return { height: v.height, x, stalls: c.stalls || 0 };
}
