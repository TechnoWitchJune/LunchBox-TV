// One-time copy of the pre-profiles player cookies into each profile's
// partition (design §8.2 follow-up).
//
// Before profiles, every player webview shared `persist:player`. Streaming
// sources keep things there that are expensive to lose — above all
// bot-check clearances (Cloudflare `cf_clearance`, captcha tokens) — so a
// fresh, empty profile partition gets captchas on sites that had stopped
// asking. Each profile partition is seeded once from that jar:
// - cookies the profile already has are never overwritten (its own are newer);
// - session cookies and expired ones are skipped;
// - `persist:player` itself is left untouched.
// After seeding, the jars are independent again.

"use strict";

const LEGACY_PARTITION = "persist:player";
const seededFlag = (profileId) => `player_cookies_seeded:${profileId}`;

const cookieId = (c) => `${c.name}\u0000${c.domain}\u0000${c.path}`;

/** Cookie (as returned by cookies.get) → details for cookies.set, or null. */
function toSetDetails(c, nowS = Date.now() / 1000) {
  if (!c || c.session || !c.expirationDate) return null;
  if (c.expirationDate <= nowS) return null;
  const host = String(c.domain || "").replace(/^\./, "");
  if (!host) return null;
  const details = {
    url: `${c.secure ? "https" : "http"}://${host}${c.path || "/"}`,
    name: c.name,
    value: c.value,
    path: c.path || "/",
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    expirationDate: c.expirationDate,
  };
  // Host-only cookies must not get a domain, or they'd widen to subdomains.
  if (!c.hostOnly) details.domain = c.domain;
  if (c.sameSite && c.sameSite !== "unspecified") details.sameSite = c.sameSite;
  return details;
}

/** Copy `from`'s persistent cookies into `to`, skipping ones `to` has. */
async function copyCookies(from, to, nowS = Date.now() / 1000) {
  const [src, dst] = await Promise.all([
    from.cookies.get({}),
    to.cookies.get({}),
  ]);
  const have = new Set(dst.map(cookieId));
  let copied = 0;
  let failed = 0;
  for (const c of src) {
    if (have.has(cookieId(c))) continue;
    const details = toSetDetails(c, nowS);
    if (!details) continue;
    try {
      await to.cookies.set(details);
      copied++;
    } catch {
      failed++; // e.g. a cookie Chromium no longer accepts
    }
  }
  if (copied) await to.cookies.flushStore();
  return { copied, failed };
}

/**
 * Seed every not-yet-seeded profile partition from the legacy jar.
 * `fromPartition` is session.fromPartition; flags live in library.db.
 */
async function seedProfiles({
  profileIds,
  fromPartition,
  partitionFor,
  getFlag,
  setFlag,
  legacyExists,
}) {
  const pending = profileIds.filter((id) => !getFlag(seededFlag(id)));
  if (!pending.length) return [];
  if (!legacyExists()) {
    for (const id of pending) setFlag(seededFlag(id), Date.now());
    return [];
  }
  const legacy = fromPartition(LEGACY_PARTITION);
  const results = [];
  for (const id of pending) {
    const r = await copyCookies(legacy, fromPartition(partitionFor(id)));
    setFlag(seededFlag(id), Date.now());
    results.push({ id, ...r });
  }
  return results;
}

module.exports = {
  LEGACY_PARTITION,
  seededFlag,
  toSetDetails,
  copyCookies,
  seedProfiles,
};
