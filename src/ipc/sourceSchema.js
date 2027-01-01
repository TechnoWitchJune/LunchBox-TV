// ── Source definition bundle: schema + signature (Phase 4 WP1, design B.5) ────
// sources/sources.json is data, and a downloaded copy is untrusted input
// (design §12): it's parsed as JSON, checked against the shape below and
// nothing in it is ever run. The rules keep a bad (or hostile) bundle from
// pointing the player anywhere a source record couldn't before:
//   - known fields only, at every level (no __proto__ / constructor games);
//   - base_url is a bare https origin on a public-looking hostname;
//   - every URL template starts at {base} and uses only its own placeholders,
//     so a template can't send the player to another host;
//   - sizes and counts are capped.
// `recipes` (optional, design §7.6 F3) are FMHY sites with no reusable host,
// searched by URL pattern after the sources fail: the same record shape and
// rules as a source, ids unique across both lists.
// A downloaded bundle must also carry a detached Ed25519 signature by one of
// the keys built into the app (sourceDefs.js), over the file's exact bytes.
// Pure; tested in sourceSchema.test.js.

"use strict";

const crypto = require("crypto");

const SCHEMA_VERSION = 1;
const MAX_BYTES = 256 * 1024;
const MAX_SOURCES = 64;
const MAX_RECIPES = 32;

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const PARAM = /^[A-Za-z0-9_-]{1,32}$/;
const HOST =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;
const TEMPLATE_CHARS = /^[A-Za-z0-9\-._~/?&=%:{}]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Fixed query values go through URLSearchParams (encoded): printable ASCII.
const PARAM_VALUE = /^[\x20-\x7e]{0,100}$/;

const PLACEHOLDERS = {
  movie: ["base", "id"],
  tv: ["base", "id", "season", "episode"],
  tv_ids: ["base", "id", "seasonId", "episodeId"],
  anime: ["base", "anilistId", "episode", "lang"],
};
const ID_SPACES = ["tmdb", "imdb", "kinopoisk", "none"];
const EMBED_FLAGS = [
  "supports_progress",
  "progress_via_frames",
  "skip_reset_guard",
  "needs_intercept",
  "movie_only",
  "async",
  "anime_route",
];
const SOURCE_KEYS = [
  "id",
  "label",
  "tag",
  "note",
  "docs",
  "base_url",
  "id_space",
  "clean_user_agent",
  "templates",
  "query_params",
  "embed",
];

class BundleError extends Error {}
const fail = (where, msg) => {
  throw new BundleError(`${where}: ${msg}`);
};

const isPlainObject = (v) =>
  v !== null &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.getPrototypeOf(v) === Object.prototype;

function keysOnly(obj, allowed, where, required = allowed) {
  if (!isPlainObject(obj)) fail(where, "must be an object");
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) fail(where, `unknown field "${k}"`);
  }
  for (const k of required) {
    if (!Object.prototype.hasOwnProperty.call(obj, k))
      fail(where, `missing "${k}"`);
  }
}

function text(v, where, max, { nullable = false } = {}) {
  if (v === null && nullable) return;
  if (typeof v !== "string" || !v.trim() || v.length > max)
    fail(where, `must be a string of 1–${max} characters`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f<>]/.test(v)) fail(where, "has invalid characters");
}

const bool = (v, where) => {
  if (typeof v !== "boolean") fail(where, "must be true or false");
};

/** A bare https origin ("https://host[:port]") on a DNS name; returns it. */
function httpsOrigin(v, where) {
  if (typeof v !== "string" || v.length > 200) fail(where, "must be a URL");
  let u;
  try {
    u = new URL(v);
  } catch {
    fail(where, "must be a URL");
  }
  if (u.protocol !== "https:") fail(where, "must be https");
  if (u.username || u.password) fail(where, "must not carry credentials");
  if (u.pathname !== "/" || u.search || u.hash)
    fail(where, "must be an origin only (no path, query or fragment)");
  if (!HOST.test(u.hostname)) fail(where, "must be a public DNS hostname");
  return u.origin;
}

function httpsUrl(v, where) {
  if (typeof v !== "string" || v.length > 300) fail(where, "must be a URL");
  let u;
  try {
    u = new URL(v);
  } catch {
    fail(where, "must be a URL");
  }
  if (u.protocol !== "https:") fail(where, "must be https");
}

function template(v, kind, where) {
  if (typeof v !== "string" || v.length > 300)
    fail(where, "must be a string of up to 300 characters");
  if (!TEMPLATE_CHARS.test(v)) fail(where, "has invalid characters");
  if (!/^\{base\}(?:$|[/?])/.test(v))
    fail(where, "must start with {base} then / or ?");
  const rest = v.slice("{base}".length);
  if (rest.includes("//")) fail(where, 'must not contain "//"');
  const used = [...rest.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
  for (const name of used) {
    if (name === "base" || !PLACEHOLDERS[kind].includes(name))
      fail(where, `placeholder {${name}} isn't allowed here`);
  }
  if (rest.replace(/\{[^{}]*\}/g, "").match(/[{}]/))
    fail(where, "has an unmatched brace");
}

function validateSource(s, i, list = "sources") {
  const at = `${list}[${i}]`;
  keysOnly(s, SOURCE_KEYS, at);
  if (typeof s.id !== "string" || !ID.test(s.id)) fail(`${at}.id`, "bad id");
  const w = `source "${s.id}"`;
  text(s.label, `${w} label`, 40);
  text(s.tag, `${w} tag`, 16, { nullable: true });
  text(s.note, `${w} note`, 60, { nullable: true });
  if (s.docs !== null) httpsUrl(s.docs, `${w} docs`);
  httpsOrigin(s.base_url, `${w} base_url`);
  if (!ID_SPACES.includes(s.id_space)) fail(`${w} id_space`, "unknown");
  bool(s.clean_user_agent, `${w} clean_user_agent`);

  keysOnly(s.templates, Object.keys(PLACEHOLDERS), `${w} templates`, ["movie"]);
  for (const [kind, t] of Object.entries(s.templates))
    template(t, kind, `${w} templates.${kind}`);
  if (s.templates.tv_ids && !s.templates.tv)
    fail(`${w} templates`, "tv_ids needs tv as well");

  const q = s.query_params;
  keysOnly(q, ["fixed", "color", "lang"], `${w} query_params`);
  if (!isPlainObject(q.fixed)) fail(`${w} query_params.fixed`, "not an object");
  const fixed = Object.entries(q.fixed);
  if (fixed.length > 16) fail(`${w} query_params.fixed`, "too many");
  for (const [k, v] of fixed) {
    if (!PARAM.test(k)) fail(`${w} query_params.fixed`, `bad name "${k}"`);
    if (typeof v !== "string" || !PARAM_VALUE.test(v) || /[<>]/.test(v))
      fail(`${w} query_params.fixed.${k}`, "bad value");
  }
  if (q.color !== null) {
    keysOnly(q.color, ["param", "with_hash"], `${w} query_params.color`);
    if (!PARAM.test(q.color.param)) fail(`${w} query_params.color`, "bad");
    bool(q.color.with_hash, `${w} query_params.color.with_hash`);
  }
  if (q.lang !== null) {
    keysOnly(q.lang, ["param"], `${w} query_params.lang`);
    if (!PARAM.test(q.lang.param)) fail(`${w} query_params.lang`, "bad");
  }

  keysOnly(s.embed, [...EMBED_FLAGS, "popup_stub_hosts"], `${w} embed`);
  for (const f of EMBED_FLAGS) bool(s.embed[f], `${w} embed.${f}`);
  const hosts = s.embed.popup_stub_hosts;
  if (!Array.isArray(hosts) || hosts.length > 8)
    fail(`${w} embed.popup_stub_hosts`, "must be a list of up to 8");
  for (const h of hosts) {
    if (typeof h !== "string" || !HOST.test(h))
      fail(`${w} embed.popup_stub_hosts`, `bad host "${h}"`);
  }
  if (!!s.embed.anime_route !== !!s.templates.anime)
    fail(`${w} embed.anime_route`, "and templates.anime go together");
}

/**
 * Validate a parsed bundle. Throws BundleError with the first problem.
 * @returns the bundle (unchanged) for chaining
 */
function validateBundle(b) {
  keysOnly(
    b,
    ["schema_version", "bundle_version", "updated", "sources", "recipes"],
    "bundle",
    ["schema_version", "bundle_version", "sources"],
  );
  if (b.schema_version !== SCHEMA_VERSION)
    fail("bundle", `schema_version ${b.schema_version} isn't supported`);
  if (!Number.isSafeInteger(b.bundle_version) || b.bundle_version < 1)
    fail("bundle", "bundle_version must be a positive integer");
  if (
    b.updated !== undefined &&
    (typeof b.updated !== "string" || !DATE.test(b.updated))
  )
    fail("bundle", "updated must be YYYY-MM-DD");
  if (
    !Array.isArray(b.sources) ||
    !b.sources.length ||
    b.sources.length > MAX_SOURCES
  )
    fail("bundle", `sources must list 1–${MAX_SOURCES} sources`);
  const seen = new Set();
  b.sources.forEach((s, i) => {
    validateSource(s, i);
    if (seen.has(s.id)) fail(`source "${s.id}"`, "listed twice");
    seen.add(s.id);
  });
  if (b.recipes !== undefined) {
    if (!Array.isArray(b.recipes) || b.recipes.length > MAX_RECIPES)
      fail("bundle", `recipes must list up to ${MAX_RECIPES} sites`);
    b.recipes.forEach((s, i) => {
      validateSource(s, i, "recipes");
      if (seen.has(s.id)) fail(`recipe "${s.id}"`, "listed twice");
      seen.add(s.id);
    });
  }
  return b;
}

/** Parse + validate the bundle's text. Throws BundleError. */
function parseBundle(textIn) {
  if (typeof textIn !== "string") fail("bundle", "not text");
  if (Buffer.byteLength(textIn, "utf8") > MAX_BYTES)
    fail("bundle", "too large");
  let b;
  try {
    b = JSON.parse(textIn);
  } catch {
    fail("bundle", "isn't valid JSON");
  }
  return validateBundle(b);
}

/** Public key from base64 DER (SPKI), as `npm run sources:keygen` prints. */
const publicKeyFrom = (b64) =>
  crypto.createPublicKey({
    key: Buffer.from(b64, "base64"),
    format: "der",
    type: "spki",
  });

/**
 * Does `sigText` (base64, as in sources.json.sig) sign `bytes` with one of
 * `publicKeys` (base64 SPKI)? Never throws.
 */
function verifySignature(bytes, sigText, publicKeys) {
  let sig;
  try {
    sig = Buffer.from(String(sigText || "").trim(), "base64");
  } catch {
    return false;
  }
  if (sig.length !== 64) return false;
  const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes, "utf8");
  for (const k of publicKeys || []) {
    try {
      const key = publicKeyFrom(k);
      if (key.asymmetricKeyType !== "ed25519") continue;
      if (crypto.verify(null, data, key, sig)) return true;
    } catch {}
  }
  return false;
}

/** Sign `bytes` with a PKCS#8 PEM/DER private key (scripts and tests). */
function sign(bytes, privateKey) {
  const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes, "utf8");
  return crypto.sign(null, data, privateKey).toString("base64");
}

/** Apply hand-set domains ({ id: "https://host" }) to a valid bundle. */
function withOverrides(bundle, overrides) {
  // (Recipes have no hand-set domains: they pass through as they are.)
  const out = { ...bundle, sources: bundle.sources.map((s) => ({ ...s })) };
  for (const s of out.sources) {
    const o = overrides?.[s.id];
    if (!o) continue;
    try {
      s.base_url = httpsOrigin(o, "override");
    } catch {}
  }
  return out;
}

module.exports = {
  SCHEMA_VERSION,
  MAX_BYTES,
  BundleError,
  validateBundle,
  parseBundle,
  httpsOrigin,
  verifySignature,
  sign,
  withOverrides,
};
