// ── Source definitions: which bundle is in effect, and the update check ───────
// (Phase 4 WP1, design B.5.) Electron-free so it can be tested; the wiring is
// in sourceDefs.js.
//
// - The built-in bundle (sources/sources.json, shipped in the app) is always
//   there. A downloaded bundle replaces it only while its bundle_version is
//   higher, so a newer app beats an older download, and nothing older than
//   what we hold is ever taken (no downgrades, no replays).
// - A download is taken only if its detached Ed25519 signature (sources.json
//   .sig, fetched from the same mirror) verifies against a built-in public
//   key. No keys → remote updates are off and nothing is fetched.
// - Hand-set domains ({ id: "https://host" }) are applied on top of whichever
//   bundle is in effect: manual > downloaded > built-in.
// - Fetching works like the FMHY sync: If-None-Match, a jsDelivr fallback,
//   every 12 h, at launch when the last success is > 6 h old, never more often
//   than every 600 s.

"use strict";

const fs = require("fs");
const path = require("path");
const schema = require("./sourceSchema");
const { conditionalGet } = require("../registry/sync");

const SCHEDULE = {
  intervalS: 12 * 3600,
  staleAtLaunchS: 6 * 3600,
  floorS: 600,
};
const TIMEOUT_MS = 30000;

const remoteUrls = (repo) => [
  `https://raw.githubusercontent.com/${repo}/main/sources/sources.json`,
  `https://cdn.jsdelivr.net/gh/${repo}@main/sources/sources.json`,
];

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

async function getText(fetchImpl, url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param o.dir         userData/source-defs (created on demand)
 * @param o.builtIn     the shipped bundle (parsed); validated here
 * @param o.publicKeys  base64 SPKI Ed25519 keys; [] turns remote updates off
 * @param o.urls        mirrors for sources.json (the .sig sits next to it)
 * @param o.fetchImpl   net.fetch in the app, a fake in tests
 * @param o.now         () => seconds
 */
function createSourceDefs(o) {
  const builtIn = schema.validateBundle(o.builtIn);
  const publicKeys = o.publicKeys || [];
  const now = o.now || (() => Math.floor(Date.now() / 1000));
  const files = {
    bundle: path.join(o.dir, "sources.json"),
    sig: path.join(o.dir, "sources.json.sig"),
    state: path.join(o.dir, "state.json"),
  };

  let state = null;
  const loadState = () => {
    if (!state) {
      const s = readJson(files.state, {});
      state = {
        etags: s.etags && typeof s.etags === "object" ? s.etags : {},
        lastOk: Number(s.lastOk) || 0,
        lastAttempt: Number(s.lastAttempt) || 0,
        last: s.last || null,
        overrides:
          s.overrides && typeof s.overrides === "object" ? s.overrides : {},
        fetchedAt: Number(s.fetchedAt) || 0,
      };
    }
    return state;
  };
  const saveState = () => {
    fs.mkdirSync(o.dir, { recursive: true });
    writeAtomic(files.state, JSON.stringify(loadState()));
  };

  // The stored download, re-checked on every load (the file is just bytes on
  // disk; a tampered copy is dropped).
  let downloaded;
  const loadDownloaded = () => {
    if (downloaded !== undefined) return downloaded;
    downloaded = null;
    if (!publicKeys.length) return null;
    try {
      const text = fs.readFileSync(files.bundle, "utf8");
      const sig = fs.readFileSync(files.sig, "utf8");
      if (schema.verifySignature(text, sig, publicKeys)) {
        downloaded = schema.parseBundle(text);
      }
    } catch {}
    return downloaded;
  };

  /** The bundle in effect before hand-set domains, and where it came from. */
  const chosen = () => {
    const d = loadDownloaded();
    return d && d.bundle_version > builtIn.bundle_version
      ? { bundle: d, origin: "downloaded" }
      : { bundle: builtIn, origin: "built-in" };
  };

  /** The bundle the app should use right now. */
  const effective = () =>
    schema.withOverrides(chosen().bundle, loadState().overrides);

  function status() {
    const s = loadState();
    const c = chosen();
    return {
      version: c.bundle.bundle_version,
      updated: c.bundle.updated || null,
      origin: c.origin,
      remoteEnabled: publicKeys.length > 0,
      // seconds on disk, milliseconds for the renderer (Date-ready)
      lastOk: s.lastOk * 1000 || null,
      lastAttempt: s.lastAttempt * 1000 || null,
      fetchedAt: s.fetchedAt * 1000 || null,
      last: s.last,
      domains: c.bundle.sources.map((src) => ({
        id: src.id,
        label: src.label,
        base: src.base_url,
        override: s.overrides[src.id] || null,
      })),
    };
  }

  /** Set (or clear, with a falsy url) a hand-set domain. Throws on bad input. */
  function setDomain(id, url) {
    const s = loadState();
    if (!chosen().bundle.sources.some((src) => src.id === id))
      throw new Error(`unknown source "${id}"`);
    if (!url) delete s.overrides[id];
    else s.overrides[id] = schema.httpsOrigin(String(url).trim(), "domain");
    saveState();
  }

  /**
   * One update check.
   * @returns { status: "disabled" | "not-modified" | "up-to-date" | "updated"
   *            | "bad-signature" | "invalid" | "error", version?, error? }
   */
  async function syncOnce() {
    if (!publicKeys.length) return { status: "disabled" };
    const s = loadState();
    s.lastAttempt = now();
    let result;
    try {
      const got = await conditionalGet(o.fetchImpl, o.urls, s.etags);
      if (got.status === "not-modified") {
        result = { status: "not-modified" };
      } else if (Buffer.byteLength(got.text, "utf8") > schema.MAX_BYTES) {
        result = { status: "invalid", error: "too large" };
      } else {
        const sig = await getText(o.fetchImpl, `${got.url}.sig`);
        if (!schema.verifySignature(got.text, sig, publicKeys)) {
          result = { status: "bad-signature" };
        } else {
          let b = null;
          try {
            b = schema.parseBundle(got.text);
          } catch (err) {
            result = { status: "invalid", error: err.message };
          }
          if (b) {
            const have = chosen().bundle.bundle_version;
            if (b.bundle_version > have) {
              fs.mkdirSync(o.dir, { recursive: true });
              writeAtomic(files.sig, String(sig).trim() + "\n");
              writeAtomic(files.bundle, got.text);
              downloaded = undefined;
              s.fetchedAt = now();
              result = { status: "updated", version: b.bundle_version };
            } else {
              result = { status: "up-to-date", version: have };
            }
            if (got.etag) s.etags = { [got.url]: got.etag };
          }
        }
      }
      if (["not-modified", "up-to-date", "updated"].includes(result.status))
        s.lastOk = now();
    } catch (err) {
      result = { status: "error", error: String(err?.message || err) };
    }
    s.last = { ...result, at: now() * 1000 };
    saveState();
    return result;
  }

  /** Seconds until the next check should run (0 = now). */
  function dueIn({ atLaunch = false } = {}) {
    const s = loadState();
    const t = now();
    const floor = Math.max(0, s.lastAttempt + SCHEDULE.floorS - t);
    const target = atLaunch ? SCHEDULE.staleAtLaunchS : SCHEDULE.intervalS;
    return Math.max(floor, Math.max(0, s.lastOk + target - t));
  }

  return { effective, status, setDomain, syncOnce, dueIn, builtIn };
}

module.exports = { createSourceDefs, remoteUrls, SCHEDULE };
