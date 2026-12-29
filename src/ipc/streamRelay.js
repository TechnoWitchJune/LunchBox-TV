// ── Stream relay (Phase 4) ────────────────────────────────────────────────────
// Our player plays every captured stream through this local server. The relay fetches
// with the profile's player session (Chromium's network stack: its TLS, its
// cookies), adds the Referer / Origin / User-Agent the page used, rewrites
// playlists so every variant, segment and key comes back here under a neutral
// name, drops variants that don't load or are taller than the cap, and cuts
// the fake image headers some hosts put in front of their segments.
//
// Hardening: 127.0.0.1 only, a random token in every path, the Host header
// must match, and the relay only fetches URLs it was given or found in those
// playlists (looked up by number, never taken from the request) — it is not
// an open proxy.

"use strict";

const http = require("http");
const crypto = require("crypto");
const { session, ipcMain } = require("electron");
const fs = require("fs");
const os = require("os");
const path = require("path");
const hls = require("./hls");

const TOKEN = crypto.randomBytes(18).toString("hex");
const ENTRY_MAX = 8;
const URLS_PER_ENTRY_MAX = 40000;
const CHECK_TIMEOUT_MS = 6000;
const FETCH_TIMEOUT_MS = 20000;

let server = null;
let port = 0;
let listening = null;
const entries = new Map(); // id -> entry

// Requests the relay has in flight: url -> { headers, count }. The player
// session's webRequest hooks (index.js) let these past the ad filters and
// add the headers (Chromium won't take Referer / Origin from fetch()).
const inflight = new Map();

function claim(url) {
  return inflight.get(url)?.headers || null;
}

/** A relayed request was redirected: the next hop gets the same headers. */
function followRedirect(from, to) {
  const f = inflight.get(from);
  if (!f || !to || inflight.has(to)) return;
  inflight.set(to, { headers: f.headers, count: 1, hops: [] });
  (f.root || f).hops.push(to);
  inflight.get(to).root = f.root || f;
}

const blockedTarget = (u) => {
  try {
    const { protocol, hostname } = new URL(u);
    if (protocol !== "https:" && protocol !== "http:") return true;
    const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return (
      h === "localhost" ||
      h.endsWith(".localhost") ||
      /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      h === "::1" ||
      /^f[cd]/.test(h)
    );
  } catch {
    return true;
  }
};

function headersFor(entry) {
  const h = {};
  if (entry.meta.referer) h.Referer = entry.meta.referer;
  if (entry.meta.origin) h.Origin = entry.meta.origin;
  if (entry.meta.userAgent) h["User-Agent"] = entry.meta.userAgent;
  return h;
}

async function relayFetch(
  entry,
  url,
  { range, timeoutMs = FETCH_TIMEOUT_MS } = {},
) {
  if (blockedTarget(url)) throw new Error("blocked target");
  const headers = headersFor(entry);
  const prev = inflight.get(url);
  inflight.set(url, {
    headers,
    count: (prev?.count || 0) + 1,
    hops: prev?.hops || [],
  });
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const init = { signal: ac.signal, headers: {} };
    if (range) init.headers.Range = range;
    const ses = session.fromPartition(entry.partition);
    return await ses.fetch(url, init);
  } finally {
    clearTimeout(timer);
    const cur = inflight.get(url);
    if (cur && --cur.count <= 0) {
      for (const h of cur.hops) inflight.delete(h);
      inflight.delete(url);
    }
  }
}

// ── URL table ─────────────────────────────────────────────────────────────

function ref(entry, url) {
  let n = entry.byUrl.get(url);
  if (n == null) {
    if (entry.urls.length >= URLS_PER_ENTRY_MAX) {
      // A very long or live stream: start over (old numbers go stale, which
      // only matters for segments already played).
      entry.urls = [];
      entry.byUrl.clear();
    }
    n = entry.urls.length;
    entry.urls.push(url);
    entry.byUrl.set(url, n);
  }
  return n;
}

const base = () => `http://127.0.0.1:${port}/${TOKEN}`;
const pathFor = (entry, url, ext) =>
  `${base()}/${entry.id}/u/${ref(entry, url)}/x.${ext}`;

// ── Variant checks ────────────────────────────────────────────────────────

async function checkPlaylist(entry, url) {
  try {
    const r = await relayFetch(entry, url, { timeoutMs: CHECK_TIMEOUT_MS });
    if (!r.ok) return { ok: false, why: `HTTP ${r.status}` };
    const text = await r.text();
    if (!hls.isPlaylist(text)) return { ok: false, why: "not a playlist" };
    return { ok: true, text, finalUrl: r.url || url };
  } catch (e) {
    return { ok: false, why: e.name === "AbortError" ? "timeout" : e.message };
  }
}

/**
 * Fetch the master, check each variant, measure the duration. Cached on the
 * entry: the player re-reads the master on every reload (quality change, seek after
 * a reconnect).
 */
async function inspect(entry) {
  if (entry.inspected) return entry.inspected;
  entry.inspected = (async () => {
    const top = await checkPlaylist(entry, entry.url);
    if (!top.ok) return { ok: false, why: `master: ${top.why}` };
    entry.masterUrl = top.finalUrl;
    entry.masterText = top.text;
    if (!hls.isMaster(top.text)) {
      const m = hls.rewriteMedia(top.text, top.finalUrl, () => "x");
      return {
        ok: m.segments > 0,
        why: m.segments ? null : "empty playlist",
        master: false,
        durationS: m.ended ? m.durationS : null,
        live: !m.ended,
        variants: [],
        audio: [],
        subtitles: [],
      };
    }
    const { variants, media } = hls.parseMaster(top.text, top.finalUrl);
    const checks = await Promise.all(
      variants.map((v) => checkPlaylist(entry, v.uri)),
    );
    variants.forEach((v, i) => {
      v.ok = checks[i].ok;
      v.why = checks[i].why || null;
    });
    entry.variants = variants;
    const good = variants.filter((v) => v.ok);
    if (!good.length)
      return { ok: false, why: `no variant loads (${checks[0]?.why})` };
    // Duration from the best working variant.
    const best = [...good].sort((a, b) => b.bandwidth - a.bandwidth)[0];
    const m = hls.rewriteMedia(
      checks[variants.indexOf(best)].text,
      best.uri,
      () => "x",
    );
    return {
      ok: true,
      master: true,
      durationS: m.ended ? m.durationS : null,
      live: !m.ended,
      encrypted: m.encrypted,
      variants: variants.map((v) => ({
        index: v.index,
        width: v.width,
        height: v.height,
        bandwidth: v.bandwidth,
        ok: v.ok,
        why: v.why,
      })),
      audio: media
        .filter((x) => x.type === "AUDIO")
        .map((x) => ({ name: x.name, language: x.language })),
      subtitles: media
        .filter((x) => x.type === "SUBTITLES")
        .map((x) => ({ name: x.name, language: x.language })),
    };
  })();
  return entry.inspected;
}

/** Variants the player is offered: the ones that load, under the cap, or the pin. */
function keptVariants(entry) {
  const ok = (entry.variants || []).filter((v) => v.ok);
  if (entry.pin != null) {
    const p = ok.find((v) => v.index === entry.pin);
    if (p) return [p];
  }
  return hls.capVariants(ok, entry.maxHeight);
}

// ── HTTP ──────────────────────────────────────────────────────────────────

const send = (res, status, body, type) => {
  res.writeHead(status, {
    "Content-Type": type || "text/plain",
    "Cache-Control": "no-store",
  });
  res.end(body);
};

async function serveMaster(entry, res) {
  const info = await inspect(entry);
  if (!info.ok) return send(res, 502, info.why);
  if (!info.master)
    return servePlaylist(
      entry,
      entry.url,
      res,
      entry.masterText,
      entry.masterUrl,
    );
  const keep = new Set(keptVariants(entry).map((v) => v.index));
  const text = hls.rewriteMaster(
    entry.masterText,
    entry.masterUrl,
    (u) => pathFor(entry, u, "m3u8"),
    (v) => keep.has(v.index),
  );
  send(res, 200, text, "application/vnd.apple.mpegurl");
}

async function servePlaylist(entry, url, res, text, finalUrl) {
  if (text == null) {
    const r = await relayFetch(entry, url);
    if (!r.ok) return send(res, r.status || 502, "");
    text = await r.text();
    finalUrl = r.url || url;
  }
  if (hls.isMaster(text)) {
    const out = hls.rewriteMaster(text, finalUrl, (u) =>
      pathFor(entry, u, "m3u8"),
    );
    return send(res, 200, out, "application/vnd.apple.mpegurl");
  }
  const m = hls.rewriteMedia(text, finalUrl, (u, kind, ext) =>
    pathFor(entry, u, ext),
  );
  send(res, 200, m.text, "application/vnd.apple.mpegurl");
}

const TYPES = {
  ts: "video/mp2t",
  m4s: "video/iso.segment",
  mp4: "video/mp4",
  vtt: "text/vtt",
  key: "application/octet-stream",
  aac: "audio/aac",
};

async function serveBinary(entry, url, ext, req, res) {
  const r = await relayFetch(entry, url, { range: req.headers.range });
  if (!r.ok && r.status !== 206) return send(res, r.status || 502, "");
  // A playlist where a segment was expected (the variant was a master).
  const ctype = r.headers.get("content-type") || "";
  if (/mpegurl/i.test(ctype)) {
    return servePlaylist(entry, url, res, await r.text(), r.url || url);
  }
  if (ext === "ts") {
    let buf = Buffer.from(await r.arrayBuffer());
    buf = hls.stripDisguise(buf);
    res.writeHead(200, {
      "Content-Type": TYPES.ts,
      "Content-Length": buf.length,
      "Cache-Control": "no-store",
    });
    return res.end(buf);
  }
  const head = {
    "Content-Type": TYPES[ext] || ctype || "application/octet-stream",
    "Cache-Control": "no-store",
  };
  for (const h of ["content-length", "content-range", "accept-ranges"]) {
    const v = r.headers.get(h);
    if (v) head[h] = v;
  }
  res.writeHead(r.status, head);
  if (!r.body) return res.end();
  const reader = r.body.getReader();
  req.on("close", () => reader.cancel().catch(() => {}));
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!res.write(Buffer.from(value)))
      await new Promise((ok) => res.once("drain", ok));
  }
  res.end();
}

async function handle(req, res) {
  if (req.headers.host !== `127.0.0.1:${port}`) return send(res, 403, "");
  const parts = (req.url || "").split("?")[0].split("/").filter(Boolean);
  if (parts[0] !== TOKEN) return send(res, 403, "");
  const entry = entries.get(parts[1]);
  if (!entry) return send(res, 404, "");
  entry.lastUsed = Date.now();
  if (parts[2] === "master.m3u8") return serveMaster(entry, res);
  if (parts[2] === "file")
    return serveBinary(entry, entry.url, "mp4", req, res);
  if (parts[2] === "u") {
    const url = entry.urls[Number(parts[3])];
    if (!url) return send(res, 404, "");
    const ext = (parts[4] || "").split(".").pop();
    if (ext === "m3u8") return servePlaylist(entry, url, res);
    return serveBinary(entry, url, ext, req, res);
  }
  send(res, 404, "");
}

function ensureServer() {
  if (listening) return listening;
  listening = new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      handle(req, res).catch(() => {
        if (!res.headersSent) send(res, 502, "");
        else res.destroy();
      });
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      port = server.address().port;
      resolve();
    });
  });
  return listening;
}

// ── API ───────────────────────────────────────────────────────────────────

/**
 * Register a captured stream.
 * @param {{ url, partition, meta: { referer, origin, userAgent },
 *   kind?: "hls"|"file", maxHeight? }} o
 * @returns {Promise<{ id, url }>} the URL the player should open
 */
async function open({
  url,
  partition,
  meta = {},
  kind = "hls",
  maxHeight = 0,
}) {
  if (blockedTarget(url)) throw new Error("blocked target");
  await ensureServer();
  if (entries.size >= ENTRY_MAX) {
    const oldest = [...entries.values()].sort(
      (a, b) => a.lastUsed - b.lastUsed,
    )[0];
    entries.delete(oldest.id);
  }
  const id = crypto.randomBytes(6).toString("hex");
  entries.set(id, {
    id,
    url,
    partition,
    meta,
    kind,
    maxHeight,
    pin: null,
    urls: [],
    byUrl: new Map(),
    inspected: null,
    lastUsed: Date.now(),
  });
  return {
    id,
    url: `${base()}/${id}/${kind === "file" ? "file" : "master.m3u8"}`,
  };
}

async function info(id) {
  const entry = entries.get(id);
  if (!entry) return { ok: false, why: "gone" };
  if (entry.kind === "file") {
    try {
      const r = await relayFetch(entry, entry.url, {
        range: "bytes=0-0",
        timeoutMs: CHECK_TIMEOUT_MS,
      });
      const total = Number(
        (r.headers.get("content-range") || "").split("/")[1] ||
          r.headers.get("content-length"),
      );
      r.body?.cancel?.().catch?.(() => {});
      return { ok: r.ok || r.status === 206, bytes: total || null, file: true };
    } catch (e) {
      return { ok: false, why: e.message };
    }
  }
  return inspect(entry);
}

/** Quality: pin one variant (null = automatic under the cap). */
function setVariant(id, index) {
  const entry = entries.get(id);
  if (!entry) return false;
  entry.pin = index == null ? null : Number(index);
  return true;
}

function setMaxHeight(id, maxHeight) {
  const entry = entries.get(id);
  if (entry) entry.maxHeight = Number(maxHeight) || 0;
}

/** Variants a quality menu can offer (those that load). */
function variants(id) {
  const entry = entries.get(id);
  return (entry?.variants || [])
    .filter((v) => v.ok)
    .map((v) => ({ index: v.index, height: v.height, bandwidth: v.bandwidth }));
}

function close(id) {
  entries.delete(id);
}

/**
 * IPC for the renderer. `metaFor(url)` gives the Referer / Origin / UA the
 * page used for that URL (index.js records them); `isPartition` checks the
 * partition name is a profile's player partition.
 */
// ── Subtitle text (Phase 4: our player draws subtitles itself) ─────────────

const SUB_MAX_BYTES = 3 * 1024 * 1024;

/** Text from subtitle bytes: UTF-8, else Windows-1251 / -1252 (old SRTs). */
function decodeSubtitle(buf) {
  let b = buf;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  if (b[0] === 0xff && b[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff)
    return new TextDecoder("utf-16be").decode(b.subarray(2));
  const utf8 = new TextDecoder("utf-8").decode(b);
  const bad = (utf8.match(/\uFFFD/g) || []).length;
  if (bad < 3) return utf8;
  // Mostly Cyrillic bytes (0xC0–0xFF) → 1251; else Western 1252.
  let high = 0;
  for (const x of b.subarray(0, 4096)) if (x >= 0xc0) high++;
  try {
    return new TextDecoder(high > 64 ? "windows-1251" : "windows-1252").decode(
      b,
    );
  } catch {
    return utf8;
  }
}

/**
 * A subtitle file's text: a captured `.vtt` / `.srt` (fetched like the
 * stream, with the page's headers) or one the subtitle search saved in the
 * temp folder (`lunchbox-tv_sub_*`).
 */
async function subtitleText({ url, partition, meta = {} }) {
  if (typeof url !== "string") return { ok: false, error: "bad url" };
  if (url.startsWith("file://")) {
    try {
      const p = fs.realpathSync(decodeURIComponent(new URL(url).pathname));
      const dir = fs.realpathSync(os.tmpdir());
      if (
        path.dirname(p) !== dir ||
        !path.basename(p).startsWith("lunchbox-tv_sub_")
      )
        return { ok: false, error: "not a subtitle file" };
      const buf = fs.readFileSync(p);
      if (buf.length > SUB_MAX_BYTES) return { ok: false, error: "too big" };
      return { ok: true, text: decodeSubtitle(buf) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
  try {
    const r = await relayFetch({ partition, meta }, url);
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}` };
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > SUB_MAX_BYTES) return { ok: false, error: "too big" };
    return { ok: true, text: decodeSubtitle(buf) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function register({ metaFor, isPartition }) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  ipcMain.handle("relay-open", async (_, o = {}) => {
    if (typeof o.url !== "string" || !isPartition(o.partition))
      return { ok: false, error: "bad request" };
    // The headers are recorded a moment after the request is seen. A
    // stream no page fetched (HiAnime's resolver) brings its own Referer.
    let meta = metaFor(o.url);
    for (let i = 0; !meta && !o.referer && i < 10; i++) {
      await wait(50);
      meta = metaFor(o.url);
    }
    if (
      !meta &&
      typeof o.referer === "string" &&
      /^https:\/\//.test(o.referer)
    ) {
      let origin = "";
      try {
        origin = new URL(o.referer).origin;
      } catch {}
      meta = { referer: o.referer, origin };
    }
    try {
      const r = await open({
        url: o.url,
        partition: o.partition,
        meta: meta || {},
        kind: o.kind === "file" ? "file" : "hls",
        maxHeight: Number(o.maxHeight) || 0,
      });
      return { ok: true, ...r };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });
  ipcMain.handle("relay-info", (_, id) => info(String(id)));
  ipcMain.handle("relay-variants", (_, id) => variants(String(id)));
  ipcMain.handle("relay-set-variant", (_, id, index) =>
    setVariant(String(id), index),
  );
  ipcMain.handle("relay-close", (_, id) => close(String(id)));
  ipcMain.handle("subtitle-text", (_, o = {}) => {
    if (!isPartition(o.partition)) return { ok: false, error: "bad request" };
    return subtitleText({
      url: o.url,
      partition: o.partition,
      meta: metaFor(o.url) || {},
    });
  });
}

/** Prefix of every relay URL ("" until the relay has started). */
const urlBase = () => (port ? base() : "");

module.exports = {
  register,
  urlBase,
  open,
  info,
  close,
  setVariant,
  setMaxHeight,
  variants,
  claim,
  followRedirect,
  decodeSubtitle,
  // tests
  _blockedTarget: blockedTarget,
};
