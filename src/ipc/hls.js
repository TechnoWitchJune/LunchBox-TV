// ── HLS playlist helpers for the stream relay (Phase 4) ───────────────────────
// Pure functions: parse a master playlist, rewrite master / media playlists so
// every URI points back at the relay, and undo the "disguised segment" trick
// (MPEG-TS behind a fake image header). No I/O here; streamRelay.js does that.

"use strict";

/** `KEY=value,KEY2="quoted, value"` → { KEY: "value", KEY2: "quoted, value" } */
function parseAttrs(s) {
  const out = {};
  const re = /([A-Z0-9-]+)=("([^"]*)"|[^,]*)/g;
  let m;
  while ((m = re.exec(s))) out[m[1]] = m[3] !== undefined ? m[3] : m[2];
  return out;
}

const lines = (text) => String(text || "").split(/\r?\n/);
const isPlaylist = (text) => /^\s*#EXTM3U/.test(String(text || ""));
const isMaster = (text) => /#EXT-X-STREAM-INF/.test(String(text || ""));

const resolve = (u, base) => {
  try {
    return new URL(u, base).href;
  } catch {
    return null;
  }
};

/**
 * @returns {{ variants: Array<{ index, uri, bandwidth, width, height,
 *   codecs, audio, subtitles }>, media: Array<{ type, groupId, name,
 *   language, uri, isDefault }> }}
 */
function parseMaster(text, baseUrl) {
  const variants = [];
  const media = [];
  let pending = null;
  for (const raw of lines(text)) {
    const t = raw.trim();
    if (!t) continue;
    if (t.startsWith("#EXT-X-STREAM-INF:")) {
      const a = parseAttrs(t.slice(18));
      const [w, h] = String(a.RESOLUTION || "")
        .split("x")
        .map((n) => parseInt(n, 10));
      pending = {
        bandwidth: parseInt(a["AVERAGE-BANDWIDTH"] || a.BANDWIDTH, 10) || 0,
        width: w || 0,
        height: h || 0,
        codecs: a.CODECS || "",
        audio: a.AUDIO || null,
        subtitles: a.SUBTITLES || null,
      };
    } else if (t.startsWith("#EXT-X-MEDIA:")) {
      const a = parseAttrs(t.slice(13));
      media.push({
        type: a.TYPE || "",
        groupId: a["GROUP-ID"] || "",
        name: a.NAME || "",
        language: a.LANGUAGE || "",
        uri: a.URI ? resolve(a.URI, baseUrl) : null,
        isDefault: a.DEFAULT === "YES",
      });
    } else if (!t.startsWith("#") && pending) {
      const uri = resolve(t, baseUrl);
      if (uri) variants.push({ index: variants.length, uri, ...pending });
      pending = null;
    }
  }
  return { variants, media };
}

/**
 * Rewrite a master playlist.
 * @param mapUri  (absoluteUrl, kind: "variant"|"media"|"key") → relay path
 * @param keep    (variant) → boolean; dropped variants vanish from the output
 */
function rewriteMaster(text, baseUrl, mapUri, keep = () => true) {
  const out = [];
  let pendingInf = null;
  let vIndex = 0;
  for (const raw of lines(text)) {
    const t = raw.trim();
    if (!t) continue;
    if (t.startsWith("#EXT-X-STREAM-INF:")) {
      pendingInf = t;
      continue;
    }
    // Trick-play renditions are no use to the player.
    if (t.startsWith("#EXT-X-I-FRAME-STREAM-INF")) continue;
    if (t.startsWith("#")) {
      out.push(
        t.replace(/URI="([^"]+)"/g, (_, u) => {
          const abs = resolve(u, baseUrl);
          const kind = t.startsWith("#EXT-X-MEDIA") ? "media" : "key";
          return abs ? `URI="${mapUri(abs, kind)}"` : `URI="${u}"`;
        }),
      );
      continue;
    }
    if (pendingInf) {
      const index = vIndex++;
      const abs = resolve(t, baseUrl);
      if (abs && keep({ index, uri: abs })) {
        out.push(pendingInf, mapUri(abs, "variant"));
      }
      pendingInf = null;
    }
  }
  return out.join("\n") + "\n";
}

/**
 * Rewrite a media playlist: segments, init sections and keys go through the
 * relay. Segments get neutral names (`.ts`, or `.m4s` for fMP4) whatever the
 * host called them (`.jpg`, `.js`, `.html`…), so players' demuxers accept them.
 * @param mapUri (absoluteUrl, kind: "segment"|"init"|"key"|"playlist", ext)
 * @returns {{ text, durationS, segments, fmp4, ended, encrypted }}
 */
function rewriteMedia(text, baseUrl, mapUri) {
  const src = lines(text);
  const fmp4 = src.some((l) => l.trim().startsWith("#EXT-X-MAP"));
  const out = [];
  let durationS = 0;
  let segments = 0;
  let ended = false;
  let encrypted = false;
  let afterInf = false;
  for (const raw of src) {
    const t = raw.trim();
    if (!t) continue;
    if (t.startsWith("#")) {
      if (t.startsWith("#EXTINF:")) {
        durationS += parseFloat(t.slice(8)) || 0;
        afterInf = true;
      }
      if (t.startsWith("#EXT-X-ENDLIST")) ended = true;
      if (t.startsWith("#EXT-X-KEY") && !/METHOD=NONE/.test(t))
        encrypted = true;
      const kind = t.startsWith("#EXT-X-MAP") ? "init" : "key";
      out.push(
        t.replace(/URI="([^"]+)"/g, (_, u) => {
          const abs = resolve(u, baseUrl);
          if (!abs) return `URI="${u}"`;
          return `URI="${mapUri(abs, kind, kind === "init" ? "mp4" : "key")}"`;
        }),
      );
      continue;
    }
    const abs = resolve(t, baseUrl);
    if (!abs) continue;
    // A URI that is itself a playlist (rare: a master nested as media).
    const nested = !afterInf && /\.m3u8(\?|$)/i.test(abs);
    if (nested) {
      out.push(mapUri(abs, "playlist", "m3u8"));
    } else {
      segments++;
      const ext = /\.(vtt|webvtt)(\?|$)/i.test(abs)
        ? "vtt"
        : /\.(aac|mp3|ac3|ec3)(\?|$)/i.test(abs)
          ? abs.match(/\.(aac|mp3|ac3|ec3)(\?|$)/i)[1].toLowerCase()
          : fmp4
            ? "m4s"
            : "ts";
      out.push(mapUri(abs, "segment", ext));
    }
    afterInf = false;
  }
  return {
    text: out.join("\n") + "\n",
    durationS,
    segments,
    fmp4,
    ended,
    encrypted,
  };
}

const TS = 0x47;
const TS_PACKET = 188;

/**
 * Some hosts prepend a fake PNG/JPEG/GIF header to each MPEG-TS segment. Find
 * the first offset where three TS packets line up and cut everything before
 * it. Returns the input unchanged when it already starts with a sync byte or
 * no TS stream is found.
 */
function stripDisguise(buf) {
  if (!buf || buf.length < TS_PACKET * 3) return buf;
  if (buf[0] === TS && buf[TS_PACKET] === TS) return buf;
  const limit = Math.min(buf.length - TS_PACKET * 2, 64 * 1024);
  for (let i = 1; i < limit; i++) {
    if (
      buf[i] === TS &&
      buf[i + TS_PACKET] === TS &&
      buf[i + TS_PACKET * 2] === TS
    )
      return buf.subarray(i);
  }
  return buf;
}

/**
 * Which variants to keep: at most `maxHeight` tall (variants without a
 * RESOLUTION are kept), never none — if every variant is too tall, keep the
 * shortest.
 */
function capVariants(variants, maxHeight) {
  if (!maxHeight) return variants;
  const fit = variants.filter((v) => !v.height || v.height <= maxHeight);
  if (fit.length) return fit;
  const shortest = [...variants].sort((a, b) => a.height - b.height)[0];
  return shortest ? [shortest] : [];
}

module.exports = {
  parseAttrs,
  isPlaylist,
  isMaster,
  parseMaster,
  rewriteMaster,
  rewriteMedia,
  stripDisguise,
  capVariants,
};
