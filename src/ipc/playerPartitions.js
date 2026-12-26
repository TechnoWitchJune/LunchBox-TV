// ── Per-profile player partitions (design §8.2) ───────────────────────────────
//
// Each profile's player webviews (and its pop-out) run in
// `persist:profile-<id>`, so cookies, logins and site storage on streaming
// sources never leak between profiles. The trailer partition stays shared:
// YouTube embeds hold no per-person state we care about.
//
// Partitions are configured lazily — ad blocking, header stripping, m3u8
// capture — the first time anything uses them (see index.js).

"use strict";

const { session } = require("electron");

const PREFIX = "persist:profile-";
const VALID = /^persist:profile-[A-Za-z0-9_-]{1,64}$/;

const partitionFor = (profileId) => `${PREFIX}${profileId}`;
const isPlayerPartition = (name) =>
  typeof name === "string" && VALID.test(name);

const configured = new Set(); // partition names set up this run
let setup = null;

/** index.js registers the function that configures a player session. */
function setSetup(fn) {
  setup = fn;
}

/** Configure `partition` (once) and return its session. */
function ensure(partition) {
  if (!isPlayerPartition(partition)) {
    throw new Error(`not a player partition: ${partition}`);
  }
  const ses = session.fromPartition(partition);
  if (!configured.has(partition)) {
    configured.add(partition);
    setup?.(ses);
  }
  return ses;
}

const isPlayerSession = (ses) =>
  [...configured].some((p) => session.fromPartition(p) === ses);

/**
 * Sessions for every known profile plus anything configured this run — for
 * cache sizing / clearing / reset. Profile ids come from library.db.
 */
function allPlayerSessions(profileIds = []) {
  const names = new Set(configured);
  for (const id of profileIds) names.add(partitionFor(id));
  return [...names]
    .filter(isPlayerPartition)
    .map((n) => session.fromPartition(n));
}

module.exports = {
  partitionFor,
  isPlayerPartition,
  setSetup,
  ensure,
  isPlayerSession,
  allPlayerSessions,
};
