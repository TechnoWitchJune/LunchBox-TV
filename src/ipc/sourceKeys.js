// Ed25519 public keys (base64 SPKI DER) that may sign sources/sources.json
// (Phase 4 WP1). More than one makes rotation possible: ship the new key in a
// release, then switch CI's SOURCES_SIGNING_KEY to it. Empty = remote source
// updates are off and the app uses its built-in bundle only.
// Generate a pair with `npm run sources:keygen`.

"use strict";

module.exports = [];
