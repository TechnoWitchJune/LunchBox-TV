// ── IPC: library.db (profiles, watch state, playlists, profile settings) ──────
//
// The renderer gets an explicit allowlist of repository operations — never
// raw SQL, never pin_hash. Calls are accepted only from the app's own main
// window (not webview guests, not the pop-out player).

"use strict";

const { app, ipcMain } = require("electron");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");
const { openDatabase } = require("../db/schema");
const { createRepo } = require("../db/repo");

let repo = null;
let db = null;

function getRepo() {
  if (!repo) {
    db = openDatabase(path.join(app.getPath("userData"), "library.db"));
    repo = createRepo(db);
  }
  return repo;
}

function close() {
  try {
    db?.close();
  } catch {
    /* already closed */
  }
  db = null;
  repo = null;
}

// Repository methods the renderer may call, by name.
const ALLOWED_OPS = new Set([
  "listProfiles",
  "createProfile",
  "deleteProfile",
  "recordPlay",
  "saveProgress",
  "setCompleted",
  "setCompletedMany",
  "dismissFromContinue",
  "removeFromHistory",
  "restoreToHistory",
  "clearWatchData",
  "listPlaylists",
  "createPlaylist",
  "renamePlaylist",
  "deletePlaylist",
  "listItems",
  "addItem",
  "removeItem",
  "reorderItems",
  "setSetting",
  "upsertMeta",
  "importLegacy",
  "importLegacyInto",
  "snapshot",
  "listSourceStats",
  "saveSourceStats",
  "forgetSourceStats",
]);

// ── PINs ─────────────────────────────────────────────────────────────────────
// scrypt, per-profile random salt. A PIN guards a profile on this screen
// only; pin_hash is never sent to the renderer and never synced (§16.1.4).

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pin), salt, SCRYPT.keylen, SCRYPT);
  return `scrypt$${SCRYPT.N}$${salt.toString("base64")}$${key.toString("base64")}`;
}

function checkPin(pin, stored) {
  const [scheme, n, saltB64, keyB64] = String(stored).split("$");
  if (scheme !== "scrypt") return false;
  const expected = Buffer.from(keyB64, "base64");
  const key = crypto.scryptSync(
    String(pin),
    Buffer.from(saltB64, "base64"),
    expected.length,
    { ...SCRYPT, N: Number(n) },
  );
  return crypto.timingSafeEqual(key, expected);
}

const validPin = (pin) => typeof pin === "string" && /^\d{4,8}$/.test(pin);

// ── Avatars ──────────────────────────────────────────────────────────────────
// Content-addressed (§16.1.4): avatars/<sha256>.png, so two devices changing
// the same profile's picture never edit the same file. Resized to ≤512px on
// import. Served to the renderer as data: URLs (CSP-safe, no file:// access).

const AVATAR_MAX = 512;
const SHA_RE = /^[0-9a-f]{64}$/;
const avatarDir = () => path.join(app.getPath("userData"), "avatars");

async function importAvatar(win) {
  const { dialog, nativeImage } = require("electron");
  const res = await dialog.showOpenDialog(win, {
    properties: ["openFile"],
    filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  let img = nativeImage.createFromPath(res.filePaths[0]);
  if (img.isEmpty()) throw new Error("That file isn't a readable image");
  const { width, height } = img.getSize();
  // Centre-crop to square, then cap the size.
  const side = Math.min(width, height);
  img = img.crop({
    x: Math.floor((width - side) / 2),
    y: Math.floor((height - side) / 2),
    width: side,
    height: side,
  });
  if (side > AVATAR_MAX) {
    img = img.resize({
      width: AVATAR_MAX,
      height: AVATAR_MAX,
      quality: "best",
    });
  }
  const png = img.toPNG();
  const sha = crypto.createHash("sha256").update(png).digest("hex");
  fs.mkdirSync(avatarDir(), { recursive: true });
  const file = path.join(avatarDir(), `${sha}.png`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, png);
  return sha;
}

function avatarDataUrl(sha) {
  if (!SHA_RE.test(String(sha))) return null;
  try {
    const buf = fs.readFileSync(path.join(avatarDir(), `${sha}.png`));
    return `data:image/png;base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

// A deleted profile's cookies and site storage go with it.
function wipeProfilePartition(profileId) {
  const { session } = require("electron");
  const { partitionFor, isPlayerPartition } = require("./playerPartitions");
  const name = partitionFor(profileId);
  if (!isPlayerPartition(name)) return;
  const ses = session.fromPartition(name);
  ses
    .clearStorageData()
    .then(() => ses.clearCache())
    .catch((e) => console.warn("[library] partition wipe failed", e.message));
}

let profileGuard = null;
const getGuard = () =>
  (profileGuard ??= require("./profileGuard").createProfileGuard({
    // Looked up per call: resetAll replaces the repo.
    repo: {
      listProfiles: () => getRepo().listProfiles(),
      getPinHash: (id) => getRepo().getPinHash(id),
    },
    checkPin,
  }));

// Ops that change who a profile is or what it may watch go through the guard.
const GUARDED_CALLS = {
  createProfile: (g, fields) => g.beforeCreate(fields),
  deleteProfile: (g, id) => g.beforeDelete(id),
  setSetting: (g, id, key) => g.beforeSetting(id, key),
  clearWatchData: (g, id) => g.beforeClearWatchData(id),
};

function register(getMainWindow) {
  const fromApp = (event) => {
    const win = getMainWindow?.();
    return (
      !!win &&
      !win.isDestroyed() &&
      event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame
    );
  };

  const guard =
    (fn) =>
    (event, ...args) => {
      if (!fromApp(event)) throw new Error("library: rejected caller");
      return fn(...args);
    };

  ipcMain.handle(
    "library:bootstrap",
    guard(() => {
      const r = getRepo();
      return {
        profiles: r.listProfiles(),
        lastProfileId: r.getFlag("last_profile"),
        legacyMigrated: !!r.getFlag("legacy_migrated"),
      };
    }),
  );

  ipcMain.handle(
    "library:call",
    guard((op, ...args) => {
      if (!ALLOWED_OPS.has(op)) throw new Error(`library: unknown op ${op}`);
      GUARDED_CALLS[op]?.(getGuard(), ...args);
      const result = getRepo()[op](...args);
      if (op === "createProfile") getGuard().afterCreate(result);
      // New profiles (created, migrated or imported) get the old cookies.
      if (PROFILE_CREATING_OPS.has(op)) seedAll();
      if (op === "deleteProfile") wipeProfilePartition(args[0]);
      return result;
    }),
  );

  ipcMain.handle(
    "library:updateProfile",
    guard((id, patch = {}) => {
      // pin_hash is settable only through setPin.
      const { name, is_kid, avatar, avatar_seed, avatar_style } = patch;
      getGuard().beforeUpdate(id, { name, is_kid, avatar });
      return getRepo().updateProfile(id, {
        name,
        is_kid,
        avatar,
        avatar_seed,
        avatar_style,
      });
    }),
  );

  ipcMain.handle(
    "library:setLastProfile",
    guard((id) => getRepo().setFlag("last_profile", id)),
  );

  ipcMain.handle(
    "library:setPin",
    guard((id, pin) => {
      const clearing = pin == null || pin === "";
      if (!clearing && !validPin(pin))
        throw new Error("PIN must be 4-8 digits");
      getGuard().beforeSetPin(id, clearing ? null : pin);
      const result = getRepo().updateProfile(id, {
        pin_hash: clearing ? null : hashPin(pin),
      });
      getGuard().afterSetPin(id, clearing ? null : pin);
      return result;
    }),
  );

  ipcMain.handle(
    "library:verifyPin",
    guard((id, pin) => {
      const stored = getRepo().getPinHash(id);
      if (!stored) return true;
      if (typeof pin !== "string") return false;
      return checkPin(pin, stored);
    }),
  );

  // Settings unlocks (see profileGuard.js). Entering a profile with its PIN
  // (verifyPin above) does not unlock its settings.
  ipcMain.handle(
    "library:unlockSettings",
    guard((id, pin) => getGuard().unlock(id, pin)),
  );
  ipcMain.handle(
    "library:verifyAdultPin",
    guard((pin) => getGuard().verifyAdult(pin)),
  );
  ipcMain.handle(
    "library:lockSettings",
    guard(() => getGuard().lock()),
  );

  ipcMain.handle(
    "library:importAvatar",
    guard(() => importAvatar(getMainWindow())),
  );

  ipcMain.handle(
    "library:avatarUrl",
    guard((sha) => avatarDataUrl(sha)),
  );

  // ── Export / import bundles (with avatar images) ───────────────────────
  ipcMain.handle(
    "library:exportBundle",
    guard(() => {
      const bundle = getRepo().exportBundle();
      const avatars = {};
      for (const p of getRepo().listProfiles()) {
        if (!p.avatar || !SHA_RE.test(p.avatar)) continue;
        try {
          avatars[p.avatar] = fs
            .readFileSync(path.join(avatarDir(), `${p.avatar}.png`))
            .toString("base64");
        } catch {
          /* missing file: the profile falls back to its initial */
        }
      }
      return { ...bundle, avatars };
    }),
  );

  ipcMain.handle(
    "library:importBundle",
    guard((bundle) => {
      getGuard().beforeGeneral();
      const { nativeImage } = require("electron");
      let avatarsWritten = 0;
      for (const [sha, b64] of Object.entries(bundle?.avatars || {})) {
        if (!SHA_RE.test(sha) || typeof b64 !== "string") continue;
        const buf = Buffer.from(b64, "base64");
        // Content-addressed: the name must be the hash, and it must be a
        // real image no larger than we would have produced ourselves.
        if (crypto.createHash("sha256").update(buf).digest("hex") !== sha)
          continue;
        const img = nativeImage.createFromBuffer(buf);
        const { width, height } = img.getSize();
        if (img.isEmpty() || width > AVATAR_MAX || height > AVATAR_MAX)
          continue;
        fs.mkdirSync(avatarDir(), { recursive: true });
        const file = path.join(avatarDir(), `${sha}.png`);
        if (!fs.existsSync(file)) {
          fs.writeFileSync(file, buf);
          avatarsWritten++;
        }
      }
      const result = getRepo().importBundle(bundle);
      seedAll();
      return { ...result, avatarsWritten };
    }),
  );

  // Settings → Reset app: drop the whole library (all profiles) and avatars.
  ipcMain.handle(
    "library:resetAll",
    guard(() => {
      getGuard().beforeGeneral();
      close();
      profileGuard?.lock();
      const dir = app.getPath("userData");
      for (const f of ["library.db", "library.db-wal", "library.db-shm"]) {
        fs.rmSync(path.join(dir, f), { force: true });
      }
      fs.rmSync(avatarDir(), { recursive: true, force: true });
      return true;
    }),
  );

  app.on("will-quit", close);
}

/**
 * Copy the pre-profiles player cookies (captcha clearances etc.) into these
 * profiles' partitions, once each. See cookieSeed.js. Never throws.
 */
async function seedPlayerCookies(profileIds) {
  try {
    const { session } = require("electron");
    const { partitionFor } = require("./playerPartitions");
    const r = getRepo();
    const results = await require("./cookieSeed").seedProfiles({
      profileIds,
      fromPartition: (p) => session.fromPartition(p),
      partitionFor,
      getFlag: (k) => r.getFlag(k),
      setFlag: (k, v) => r.setFlag(k, v),
      legacyExists: () =>
        fs.existsSync(
          path.join(app.getPath("userData"), "Partitions", "player"),
        ),
    });
    for (const x of results) {
      console.log(
        `[library] seeded ${x.copied} player cookies into profile ${x.id}` +
          (x.failed ? ` (${x.failed} refused)` : ""),
      );
    }
  } catch (e) {
    console.warn("[library] cookie seeding failed:", e.message);
  }
}

const PROFILE_CREATING_OPS = new Set([
  "createProfile",
  "importLegacy",
  "importLegacyInto",
]);
const seedAll = () =>
  seedPlayerCookies(
    getRepo()
      .listProfiles()
      .map((p) => p.id),
  );

/** For other IPC modules: device-wide destructive actions (see profileGuard). */
const requireAdultForGeneral = () => getGuard().beforeGeneral();

module.exports = {
  register,
  getRepo,
  close,
  hashPin,
  checkPin,
  requireAdultForGeneral,
  seedPlayerCookies,
};
