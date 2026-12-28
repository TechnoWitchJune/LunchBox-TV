// FMHY sync (design §6.1): conditional GETs, guards, schedule.
//
// - docs/video.md from raw.githubusercontent.com with If-None-Match (a no-op
//   costs ~0 bytes); jsDelivr as the fallback mirror.
// - FMHYFilterlist (filterlist-domains.txt + filterlists-reasons.json) into
//   unsafe_domains.
// - Every 12 h, and at launch when the last success is > 6 h old, never more
//   often than every 600 s (a retry loop can't hammer upstream).
// `fetchImpl` is injected (Electron's net.fetch in the app, a fake in tests).

"use strict";

const crypto = require("crypto");
const { parseSection } = require("./parse");
const store = require("./store");

const SECTION = {
  id: "video",
  title: "Movies / TV / Anime",
  file: "video.md",
  ord: 0,
};
const SOURCES = {
  video: [
    "https://raw.githubusercontent.com/fmhy/edit/main/docs/video.md",
    "https://cdn.jsdelivr.net/gh/fmhy/edit@main/docs/video.md",
  ],
  unsafeDomains: [
    "https://raw.githubusercontent.com/fmhy/FMHYFilterlist/main/filterlist-domains.txt",
    "https://cdn.jsdelivr.net/gh/fmhy/FMHYFilterlist@main/filterlist-domains.txt",
  ],
  unsafeReasons: [
    "https://raw.githubusercontent.com/fmhy/FMHYFilterlist/main/filterlists-reasons.json",
    "https://cdn.jsdelivr.net/gh/fmhy/FMHYFilterlist@main/filterlists-reasons.json",
  ],
};
const SCHEDULE = {
  intervalS: 12 * 3600,
  staleAtLaunchS: 6 * 3600,
  floorS: 600,
};
const TIMEOUT_MS = 30000;

/**
 * GET with If-None-Match, trying each mirror in turn. ETags are per mirror.
 * @returns { status: "not-modified" } | { status: "ok", text, etag, url }
 */
async function conditionalGet(fetchImpl, urls, etags) {
  let lastErr = null;
  for (const url of urls) {
    try {
      const headers = {};
      if (etags[url]) headers["If-None-Match"] = etags[url];
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
      let res;
      try {
        res = await fetchImpl(url, { headers, signal: ctl.signal });
      } finally {
        clearTimeout(timer);
      }
      if (res.status === 304) return { status: "not-modified", url };
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      return {
        status: "ok",
        text,
        url,
        etag: res.headers.get("etag") || null,
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("no source");
}

/** filterlist-domains.txt + reasons JSON → [[domain, reason]], deduplicated. */
function parseUnsafe(domainsTxt, reasonsJson) {
  let reasons = {};
  try {
    reasons = JSON.parse(reasonsJson || "{}");
  } catch {}
  const seen = new Set();
  const out = [];
  for (const raw of domainsTxt.split(/\r?\n/)) {
    const line = raw.trim().toLowerCase();
    if (!line || line.startsWith("#") || line.startsWith("!")) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    out.push([line, reasons[line] || ""]);
  }
  return out;
}

const readEtags = (db, key) => {
  try {
    return JSON.parse(store.getMeta(db, key) || "{}");
  } catch {
    return {};
  }
};
const saveEtag = (db, key, url, etag) => {
  const all = readEtags(db, key);
  if (etag) all[url] = etag;
  else delete all[url];
  store.setMeta(db, key, JSON.stringify(all));
};

/**
 * One sync pass. Never throws: the result says what happened.
 * @returns { video: {...}, unsafe: {...} }
 */
async function syncOnce(
  db,
  fetchImpl,
  { now = Math.floor(Date.now() / 1000) } = {},
) {
  store.setMeta(db, "last_attempt", now);
  const result = { video: null, unsafe: null };

  // video.md
  try {
    const got = await conditionalGet(
      fetchImpl,
      SOURCES.video,
      readEtags(db, "etag_video"),
    );
    if (got.status === "not-modified") {
      result.video = { status: "not-modified" };
    } else {
      const rev = crypto
        .createHash("sha256")
        .update(got.text)
        .digest("hex")
        .slice(0, 12);
      if (rev === store.getMeta(db, "rev_video")) {
        result.video = { status: "same-content" };
      } else {
        const parsed = parseSection(SECTION.id, SECTION.title, got.text);
        const applied = store.applySection(db, parsed, {
          section: SECTION,
          rev,
          now,
        });
        if (!applied.ok) {
          result.video = { status: "rejected", reason: applied.reason };
        } else {
          store.setMeta(db, "rev_video", rev);
          result.video = {
            status: "updated",
            changes: applied.changes.length,
            entries: applied.counts.entries,
            unparsed: parsed.unparsed.length,
          };
        }
      }
      // Remember the ETag only once the content is safely handled (or known
      // bad: a rejected copy stays rejected until upstream changes it).
      saveEtag(db, "etag_video", got.url, got.etag);
    }
    store.setMeta(db, "last_ok", now);
  } catch (err) {
    result.video = { status: "error", error: String(err?.message || err) };
  }

  // FMHYFilterlist
  try {
    const etags = readEtags(db, "etag_unsafe");
    const domains = await conditionalGet(
      fetchImpl,
      SOURCES.unsafeDomains,
      etags,
    );
    if (domains.status === "not-modified") {
      result.unsafe = { status: "not-modified" };
    } else {
      const reasons = await conditionalGet(
        fetchImpl,
        SOURCES.unsafeReasons,
        {},
      );
      const applied = store.applyUnsafe(
        db,
        parseUnsafe(domains.text, reasons.text),
      );
      result.unsafe = applied.ok
        ? { status: "updated", count: applied.count }
        : { status: "rejected", reason: applied.reason };
      saveEtag(db, "etag_unsafe", domains.url, domains.etag);
    }
  } catch (err) {
    result.unsafe = { status: "error", error: String(err?.message || err) };
  }

  store.setMeta(db, "last_result", JSON.stringify(result));
  return result;
}

/** Seconds until the next sync should run (0 = now). */
function dueIn(
  db,
  { now = Math.floor(Date.now() / 1000), atLaunch = false } = {},
) {
  const lastAttempt = Number(store.getMeta(db, "last_attempt") || 0);
  const lastOk = Number(store.getMeta(db, "last_ok") || 0);
  const floor = Math.max(0, lastAttempt + SCHEDULE.floorS - now);
  const target = atLaunch ? SCHEDULE.staleAtLaunchS : SCHEDULE.intervalS;
  const wanted = Math.max(0, lastOk + target - now);
  return Math.max(floor, wanted);
}

module.exports = {
  SECTION,
  SOURCES,
  SCHEDULE,
  conditionalGet,
  parseUnsafe,
  syncOnce,
  dueIn,
};
