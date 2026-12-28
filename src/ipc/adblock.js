// Filter-list ad blocking for the player and trailer sessions (Phase 3).
//
// The inherited 230-hostname list can't keep up with ad networks that rotate
// domains daily (e.g. the fake "I'm not a robot" overlays on Aether). This
// runs the Ghostery engine (MPL-2.0) on EasyList + uBlock Origin lists:
// network blocking, cosmetic hiding and scriptlets.
//
// We don't call ElectronBlocker.enableBlockingInSession(): it takes over the
// session's onBeforeRequest, which we already own (m3u8 / subtitle capture,
// the host list). Instead index.js asks `check(details)` from its handler, and
// `attach(session)` adds only the cosmetic preload.
//
// The compiled engine is cached in userData and rebuilt in the background
// when older than a day. Until the first build finishes (or when offline on
// first run) `check` blocks nothing and the host list still applies.

const fs = require("fs");
const path = require("path");
const { app, ipcMain, net } = require("electron");

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;

let blocker = null;
let lib = null;
let handlersInstalled = false;
const attached = new WeakSet();

const cachePath = () =>
  path.join(app.getPath("userData"), "adblock-engine.bin");

function loadLib() {
  if (!lib) lib = require("@ghostery/adblocker-electron");
  return lib;
}

// Electron's net.fetch goes through Chromium (system proxy, certificates).
const fetchImpl = (url, init) => net.fetch(url, init);

async function build() {
  const { ElectronBlocker, adsAndTrackingLists } = loadLib();
  const engine = await ElectronBlocker.fromLists(
    fetchImpl,
    adsAndTrackingLists,
    { loadCosmeticFilters: true, enableMutationObserver: true },
  );
  await fs.promises.writeFile(cachePath(), engine.serialize());
  return engine;
}

async function refresh() {
  try {
    blocker = await build();
    console.log("[adblock] filter lists updated");
  } catch (err) {
    console.warn("[adblock] update failed:", err?.message || err);
    setTimeout(refresh, RETRY_MS).unref?.();
    return;
  }
  setTimeout(refresh, MAX_AGE_MS).unref?.();
}

/** Load the cached engine at once, then refresh it in the background. */
async function init() {
  let age = Infinity;
  try {
    const file = cachePath();
    age = Date.now() - fs.statSync(file).mtimeMs;
    const { ElectronBlocker } = loadLib();
    blocker = ElectronBlocker.deserialize(
      new Uint8Array(await fs.promises.readFile(file)),
    );
  } catch {
    // No cache yet, or from another engine version: build below.
    blocker = null;
    age = Infinity;
  }
  if (age >= MAX_AGE_MS) refresh();
  else setTimeout(refresh, MAX_AGE_MS - age).unref?.();
}

/**
 * For a session onBeforeRequest: `{ cancel: true }`, `{ redirectURL }` (a
 * neutered stand-in script) or null. Top-level pages are never blocked.
 */
function check(details) {
  if (!blocker || details.resourceType === "mainFrame") return null;
  try {
    const { fromElectronDetails } = loadLib();
    const request = fromElectronDetails(details);
    if (request.type === "other") request.guessTypeOfRequest();
    const { redirect, match } = blocker.match(request);
    if (redirect) return { redirectURL: redirect.dataUrl };
    if (match) return { cancel: true };
  } catch {}
  return null;
}

function installHandlers() {
  if (handlersInstalled) return;
  handlersInstalled = true;
  // The preload asks for the page's cosmetic filters and scriptlets.
  ipcMain.handle(
    "@ghostery/adblocker/inject-cosmetic-filters",
    (event, url, msg) => blocker?.onInjectCosmeticFilters(event, url, msg),
  );
  ipcMain.handle(
    "@ghostery/adblocker/is-mutation-observer-enabled",
    () => blocker?.config.enableMutationObserver ?? false,
  );
}

/** Cosmetic filtering + scriptlets in every frame of `ses`. */
function attach(ses) {
  if (attached.has(ses)) return;
  attached.add(ses);
  try {
    const PRELOAD_PATH =
      require.resolve("@ghostery/adblocker-electron-preload");
    installHandlers();
    ses.registerPreloadScript({ type: "frame", filePath: PRELOAD_PATH });
  } catch (err) {
    console.warn("[adblock] cosmetic filtering unavailable:", err?.message);
  }
}

module.exports = { init, check, attach };
