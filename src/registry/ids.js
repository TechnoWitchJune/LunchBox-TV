// Stable entry ids from normalised URLs.
// Port of fmhy-android pipeline/src/fmhy_pipeline/ids.py (GPL-3.0).
// An entry's id survives reordering (FMHY's daily rotation bot), edits to
// its name/description/tier and moves between headings: only its URL (and
// page) identify it.

"use strict";

const crypto = require("crypto");

const DROP_PARAMS = new Set(["ref", "fbclid"]);

/**
 * Lowercase scheme + host, drop "www.", default ports, a trailing "/" of the
 * path, and utm_* / ref / fbclid params. The fragment is kept.
 */
function normalizeUrl(u) {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(
    u,
  );
  if (!m) return u.toLowerCase();
  const scheme = m[1].toLowerCase();
  let host = m[2].toLowerCase();
  if (host.startsWith("www.")) host = host.slice(4);
  const port = /:(\d+)$/.exec(host);
  if (
    port &&
    ((scheme === "http" && port[1] === "80") ||
      (scheme === "https" && port[1] === "443"))
  )
    host = host.slice(0, -port[0].length);
  let path = m[3] || "";
  path = path.replace(/\/+$/, "");
  let query = "";
  if (m[4] && m[4].length > 1) {
    const kept = m[4]
      .slice(1)
      .split("&")
      .filter((kv) => {
        const k = decodeURIComponentSafe(kv.split("=")[0]);
        return k && !DROP_PARAMS.has(k) && !k.startsWith("utm_");
      });
    if (kept.length) query = "?" + kept.join("&");
  }
  return `${scheme}://${host}${path}${query}${m[5] || ""}`;
}

function decodeURIComponentSafe(s) {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
}

/** 12 hex chars of sha1("<normUrl>|<sectionId>"). */
function entryId(normUrl, sectionId) {
  return crypto
    .createHash("sha1")
    .update(`${normUrl}|${sectionId}`)
    .digest("hex")
    .slice(0, 12);
}

/** In document order: the same URL twice in a page gets -2, -3, … */
function idAssigner() {
  const counts = new Map();
  return (normUrl, sectionId) => {
    const key = `${normUrl}|${sectionId}`;
    const n = (counts.get(key) || 0) + 1;
    counts.set(key, n);
    const base = entryId(normUrl, sectionId);
    return n === 1 ? base : `${base}-${n}`;
  };
}

module.exports = { normalizeUrl, entryId, idAssigner };
