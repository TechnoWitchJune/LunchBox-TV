// ── Update artifact verification ──────────────────────────────────────────────
// The updater downloads an installer and runs it, so before anything executes
// we need an expected SHA-256 from a source we trust, and the bytes on disk
// must match it. (Design doc §12.1.)
//
// Where the expected hash comes from, in order:
//   1. GitHub's per-asset `digest` field ("sha256:<hex>") on the release API.
//   2. A `SHA256SUMS.txt` asset on the same release (published by our CI).
// If neither yields a hash for the file, the update is refused.
//
// This protects against corrupted or substituted downloads and CDN/redirect
// tampering. It does NOT protect against a compromised GitHub account, since
// hashes and artifacts come from the same release — that needs code signing.
//
// Pure helpers are exported for tests; network access is injected.

const brand = require("../brand.json");

const RELEASE_ORIGIN = "https://github.com";
const API_ORIGIN = "https://api.github.com";
const CHECKSUM_ASSET_NAMES = ["SHA256SUMS.txt", "SHA256SUMS"];
const SHA256_HEX = /^[a-f0-9]{64}$/;

// Hosts GitHub may redirect release-asset downloads through.
const RELEASE_REDIRECT_HOSTS = [
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
];

/**
 * Parses a release-asset download URL for the given repo.
 * https://github.com/<owner>/<repo>/releases/download/<tag>/<file>
 * Returns { tag, fileName } or null if the URL isn't one of ours.
 */
function parseReleaseAssetUrl(url, repo = brand.repo) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.origin !== RELEASE_ORIGIN || u.search || u.hash) return null;
  const prefix = `/${repo}/releases/download/`;
  // GitHub repo paths are case-insensitive; compare the prefix that way but
  // keep tag/file exactly as given.
  if (!u.pathname.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  const rest = u.pathname.slice(prefix.length).split("/");
  if (rest.length !== 2) return null;
  let tag, fileName;
  try {
    tag = decodeURIComponent(rest[0]);
    fileName = decodeURIComponent(rest[1]);
  } catch {
    return null;
  }
  if (!tag || !fileName || /[/\\]/.test(fileName) || fileName.startsWith("."))
    return null;
  return { tag, fileName };
}

/** Normalises "sha256:<HEX>" or "<hex>" to lowercase hex, or null. */
function normaliseSha256(value) {
  if (typeof value !== "string") return null;
  const hex = value
    .trim()
    .replace(/^sha256:/i, "")
    .toLowerCase();
  return SHA256_HEX.test(hex) ? hex : null;
}

/**
 * Parses `sha256sum` output ("<hex>  <name>" or "<hex> *<name>" per line).
 * Returns Map<fileName, hex>. Malformed lines are ignored; a file listed
 * twice with different hashes is treated as ambiguous and dropped.
 */
function parseSha256Sums(text) {
  const out = new Map();
  const conflicted = new Set();
  if (typeof text !== "string") return out;
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.match(/^([a-fA-F0-9]{64}) [ *](.+)$/);
    if (!m) continue;
    const hex = m[1].toLowerCase();
    const name = m[2].trim().replace(/^\.\//, "");
    if (conflicted.has(name)) continue;
    if (out.has(name) && out.get(name) !== hex) {
      out.delete(name);
      conflicted.add(name);
      continue;
    }
    out.set(name, hex);
  }
  return out;
}

function isTrustedAssetDownload(url) {
  try {
    const u = new URL(url);
    return (
      u.protocol === "https:" && RELEASE_REDIRECT_HOSTS.includes(u.hostname)
    );
  } catch {
    return false;
  }
}

/**
 * Resolves the expected SHA-256 for a release asset.
 * deps: { fetchJson(url) -> object, fetchText(url) -> string }
 * Returns { sha256, source: "digest" | "SHA256SUMS" } or throws.
 */
async function resolveExpectedSha256(assetUrl, deps, repo = brand.repo) {
  const parsed = parseReleaseAssetUrl(assetUrl, repo);
  if (!parsed) throw new Error("Not a release asset of this app");
  const { tag, fileName } = parsed;

  const release = await deps.fetchJson(
    `${API_ORIGIN}/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`,
  );
  if (!release || release.draft)
    throw new Error("Release not found for update");
  const assets = Array.isArray(release.assets) ? release.assets : [];

  const asset = assets.find((a) => a && a.name === fileName);
  if (!asset) throw new Error("Update file is not part of the release");

  const fromDigest = normaliseSha256(asset.digest);
  if (fromDigest) return { sha256: fromDigest, source: "digest" };

  const sumsAsset = assets.find((a) => CHECKSUM_ASSET_NAMES.includes(a?.name));
  if (!sumsAsset?.browser_download_url)
    throw new Error("Release publishes no checksum for this file");
  // The checksum file must itself come from this repo's release.
  if (!parseReleaseAssetUrl(sumsAsset.browser_download_url, repo))
    throw new Error("Checksum file is not from this repository");

  const sums = parseSha256Sums(
    await deps.fetchText(sumsAsset.browser_download_url),
  );
  const fromSums = sums.get(fileName);
  if (!fromSums) throw new Error("Checksum file has no entry for this update");
  return { sha256: fromSums, source: "SHA256SUMS" };
}

module.exports = {
  RELEASE_REDIRECT_HOSTS,
  parseReleaseAssetUrl,
  normaliseSha256,
  parseSha256Sums,
  isTrustedAssetDownload,
  resolveExpectedSha256,
};
