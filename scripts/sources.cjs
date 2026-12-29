// Source definitions (Phase 4 WP1): validate, sign, verify, make a key.
//
//   npm run sources:check    schema check of sources/sources.json (CI)
//   npm run sources:verify   schema check of sources/sources.json; if a
//                            sources.json.sig is present it must verify
//                            against a key in src/ipc/sourceKeys.js
//   npm run sources:sign     sign it with SOURCES_SIGNING_KEY (base64 PKCS#8
//                            DER, a CI secret) → sources/sources.json.sig
//   npm run sources:keygen   print a new Ed25519 pair (public → sourceKeys.js,
//                            private → the SOURCES_SIGNING_KEY repo secret;
//                            don't keep the private one on disk)
//
// Plain Node, no dependencies; uses the app's own validator and verifier.

"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const schema = require("../src/ipc/sourceSchema");
const PUBLIC_KEYS = require("../src/ipc/sourceKeys");

const FILE = path.join(__dirname, "..", "sources", "sources.json");
const SIG = `${FILE}.sig`;

const die = (msg) => {
  console.error(`sources: ${msg}`);
  process.exit(1);
};

function verify({ schemaOnly = false } = {}) {
  const text = fs.readFileSync(FILE, "utf8");
  let b;
  try {
    b = schema.parseBundle(text);
  } catch (err) {
    die(err.message);
  }
  console.log(
    `sources.json ok: v${b.bundle_version}, ${b.sources.length} sources`,
  );
  if (schemaOnly) return;
  if (!fs.existsSync(SIG)) {
    console.log("no sources.json.sig (unsigned; CI signs on main)");
    return;
  }
  if (!PUBLIC_KEYS.length) die("sources.json.sig present but no public keys");
  if (!schema.verifySignature(text, fs.readFileSync(SIG, "utf8"), PUBLIC_KEYS))
    die("sources.json.sig does not match sources.json");
  console.log("signature ok");
}

function signFile() {
  const raw = process.env.SOURCES_SIGNING_KEY;
  if (!raw) die("SOURCES_SIGNING_KEY is not set");
  let key;
  try {
    key = crypto.createPrivateKey({
      key: Buffer.from(raw.trim(), "base64"),
      format: "der",
      type: "pkcs8",
    });
  } catch {
    die("SOURCES_SIGNING_KEY isn't a base64 PKCS#8 key");
  }
  const text = fs.readFileSync(FILE, "utf8");
  try {
    schema.parseBundle(text);
  } catch (err) {
    die(err.message);
  }
  const sig = schema.sign(text, key);
  if (!schema.verifySignature(text, sig, PUBLIC_KEYS))
    die("the signing key's public half isn't in src/ipc/sourceKeys.js");
  fs.writeFileSync(SIG, sig + "\n");
  console.log("signed sources.json");
}

function keygen() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const b64 = (k, type) => k.export({ format: "der", type }).toString("base64");
  console.log(
    `public  (add to src/ipc/sourceKeys.js): ${b64(publicKey, "spki")}`,
  );
  console.log(
    `private (SOURCES_SIGNING_KEY secret):   ${b64(privateKey, "pkcs8")}`,
  );
}

const cmd = process.argv[2];
if (cmd === "check") verify({ schemaOnly: true });
else if (cmd === "verify") verify();
else if (cmd === "sign") signFile();
else if (cmd === "keygen") keygen();
else die("usage: node scripts/sources.cjs check|verify|sign|keygen");
