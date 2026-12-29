// ── Subtitle cues (Phase 4 WP3) ───────────────────────────────────────────────
// Our player draws subtitles itself (styling, position, timing offset), so
// every subtitle source becomes a sorted list of { start, end, text } cues:
// WebVTT and SRT files here; the stream's own subtitle tracks arrive as
// TextTrack cues from hls.js and are converted with fromTextTrackCues().

const TIME =
  /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;

const secs = (h, m, s, ms) =>
  (Number(h) || 0) * 3600 +
  Number(m) * 60 +
  Number(s) +
  Number(String(ms).padEnd(3, "0")) / 1000;

/** Cue text as plain lines: tags (<i>, <c.x>, {\an8}) and VTT voice spans out. */
export function cleanCueText(text) {
  return String(text)
    .replace(/\{\\[^}]*\}/g, "")
    .replace(/<\/?(?:i|b|u|c|v|ruby|rt|lang)(?:[.\s][^>]*)?>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\r/g, "")
    .trim();
}

/** WebVTT or SRT text → sorted cues. Anything unparseable is skipped. */
export function parseSubtitles(text) {
  const cues = [];
  const blocks = String(text || "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n");
    const i = lines.findIndex((l) => TIME.test(l));
    if (i < 0) continue;
    const m = lines[i].match(TIME);
    const start = secs(m[1], m[2], m[3], m[4]);
    const end = secs(m[5], m[6], m[7], m[8]);
    const body = cleanCueText(lines.slice(i + 1).join("\n"));
    if (!body || !(end > start)) continue;
    cues.push({ start, end, text: body });
  }
  cues.sort((a, b) => a.start - b.start || a.end - b.end);
  return cues;
}

/** TextTrack cues (VTTCue-like: startTime, endTime, text) → cues. */
export function fromTextTrackCues(list) {
  const cues = [];
  for (const c of Array.from(list || [])) {
    const text = cleanCueText(c.text ?? "");
    if (text && c.endTime > c.startTime)
      cues.push({ start: c.startTime, end: c.endTime, text });
  }
  cues.sort((a, b) => a.start - b.start);
  return cues;
}

/**
 * The text showing at `time` (seconds), with `offset` added to every cue
 * (positive = later). Overlapping cues are joined, earliest first.
 */
export function cueTextAt(cues, time, offset = 0) {
  if (!cues?.length || !Number.isFinite(time)) return "";
  const t = time - (Number(offset) || 0);
  // Binary search: the last cue starting at or before t.
  let lo = 0;
  let hi = cues.length - 1;
  let last = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= t) {
      last = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const out = [];
  // Long cues can start well before shorter ones; look back a little.
  for (let i = last; i >= 0 && i > last - 12; i--) {
    if (cues[i].start <= t && t < cues[i].end) out.unshift(cues[i].text);
  }
  return out.join("\n");
}
