// ── Downloader auto-install ───────────────────────────────────────────────────
// Downloads need the third-party vid-dl-cli build (truelockmc/vid-dl-cli-only).
// Instead of making every user fetch and unzip it by hand, setup offers to
// install it (user decision, 2026-12-26):
//
//   1. fetch the build for this OS/arch from a PINNED release;
//   2. check its SHA-256 against the hash pinned here (not one fetched at
//      runtime, so a replaced release asset can't slip through);
//   3. extract into <userData>/downloader/<version>/;
//   4. run `<binary> --help` to prove it starts on this machine.
//
// Updating the downloader = bumping RELEASE below (tag + the four hashes from
// the release's asset `digest` fields). The renderer only gets the folder;
// it then goes through the existing `check-downloader` validation.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { extractZip } = require("./unzip");
const { RELEASE_REDIRECT_HOSTS } = require("./updateVerify");

const REPO = "truelockmc/vid-dl-cli-only";
const RELEASE = {
  tag: "v.2.3.3",
  assets: {
    "darwin-arm64": {
      name: "macOS_arm64-portable.zip",
      sha256:
        "e1e57b50a12038ca10bd9a5261116c97ff21941ca2eb3d417aa10ce2511970bc",
    },
    "darwin-x64": {
      name: "macOS_x86_64-portable.zip",
      sha256:
        "f458b68638932ba4a745e8a9cc7122e8a41b7009b3326512e4f997d1a6f40a48",
    },
    "linux-x64": {
      name: "Linux_x64-portable.zip",
      sha256:
        "742a70adc56e23960457fdeb3274dda9fdeeda71d8b320fba698fc3557064805",
    },
    "win32-x64": {
      name: "Windows_x64-portable.zip",
      sha256:
        "62c60c4e3b92a484eaa076483c65e79deee8e10f7d108ee2a5c2612c1f8c31ce",
    },
  },
};

/** The pinned asset for a platform/arch, or null if there's no build. */
function assetFor(platform, arch) {
  const a = RELEASE.assets[`${platform}-${arch}`];
  if (!a) return null;
  return {
    ...a,
    url: `https://github.com/${REPO}/releases/download/${RELEASE.tag}/${a.name}`,
  };
}

/** The folder holding `_internal` and the binary (the zip nests one level). */
function findDownloaderFolder(root, depth = 2) {
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return null;
  }
  if (entries.some((e) => e.isDirectory() && e.name === "_internal"))
    return root;
  if (depth === 0) return null;
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    const hit = findDownloaderFolder(path.join(root, e.name), depth - 1);
    if (hit) return hit;
  }
  return null;
}

/** The executable inside a downloader folder (same rule as check-downloader). */
function findBinary(folder, platform = process.platform) {
  for (const e of fs.readdirSync(folder)) {
    if (e === "_internal" || e.startsWith(".")) continue;
    const full = path.join(folder, e);
    const st = fs.statSync(full);
    if (!st.isFile()) continue;
    if (platform === "win32" ? e.endsWith(".exe") : st.mode & 0o111)
      return full;
  }
  return null;
}

function runsOk(binary, { timeoutMs = 60000, spawnFn = spawn } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(ok);
    };
    let child;
    try {
      child = spawnFn(binary, ["--help"], { stdio: "ignore" });
    } catch {
      return resolve(false);
    }
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      finish(false);
    }, timeoutMs);
    child.on("error", () => finish(false));
    child.on("exit", (code) => finish(code === 0));
  });
}

/**
 * Install the downloader. deps: { fetch, userData, platform, arch,
 * onProgress({ phase, received, total }), spawnFn }.
 * Returns { ok: true, folder, version } or { ok: false, error }.
 */
async function installDownloader(deps) {
  const {
    fetch,
    userData,
    platform = process.platform,
    arch = process.arch,
    onProgress = () => {},
    spawnFn,
  } = deps;
  const asset = assetFor(platform, arch);
  if (!asset) return { ok: false, error: "unsupported_platform" };

  const base = path.join(userData, "downloader");
  const dest = path.join(base, RELEASE.tag);
  const staging = path.join(base, `.staging-${crypto.randomUUID()}`);

  try {
    onProgress({ phase: "download", received: 0, total: 0 });
    const res = await fetch(asset.url, { redirect: "follow" });
    if (!res.ok) return { ok: false, error: `http_${res.status}` };
    const finalHost = new URL(res.url || asset.url).hostname;
    if (!RELEASE_REDIRECT_HOSTS.includes(finalHost))
      return { ok: false, error: "untrusted_host" };

    const total = Number(res.headers.get("content-length")) || 0;
    const hash = crypto.createHash("sha256");
    const chunks = [];
    let received = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      hash.update(chunk);
      chunks.push(chunk);
      received += chunk.length;
      onProgress({ phase: "download", received, total });
    }
    if (hash.digest("hex") !== asset.sha256)
      return { ok: false, error: "checksum_mismatch" };

    onProgress({ phase: "extract", received, total });
    fs.rmSync(staging, { recursive: true, force: true });
    extractZip(Buffer.concat(chunks), staging);
    const folder = findDownloaderFolder(staging);
    const binary = folder && findBinary(folder, platform);
    if (!binary) return { ok: false, error: "no_executable" };

    onProgress({ phase: "verify", received, total });
    if (!(await runsOk(binary, { spawnFn })))
      return { ok: false, error: "does_not_run" };

    // Swap into place; keep only this version.
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(base, { recursive: true });
    fs.renameSync(staging, dest);
    for (const e of fs.readdirSync(base)) {
      if (e !== RELEASE.tag)
        fs.rmSync(path.join(base, e), { recursive: true, force: true });
    }
    const installed = findDownloaderFolder(dest);
    return { ok: true, folder: installed, version: RELEASE.tag };
  } catch (e) {
    return { ok: false, error: e.message || "install_failed" };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

/** Where an earlier install lives, if any. */
function installedFolder(userData) {
  return findDownloaderFolder(path.join(userData, "downloader", RELEASE.tag));
}

function register(getMainWindow) {
  const { app, ipcMain, net } = require("electron");
  let running = null;

  ipcMain.handle("downloader:info", () => ({
    supported: !!assetFor(process.platform, process.arch),
    version: RELEASE.tag,
    repo: REPO,
    installedFolder: installedFolder(app.getPath("userData")),
    defaultDownloadPath: path.join(app.getPath("downloads"), "LunchBox TV"),
  }));

  ipcMain.handle("downloader:install", () => {
    // One install at a time; a second click joins the first.
    if (!running) {
      running = installDownloader({
        fetch: (url, opts) => net.fetch(url, opts),
        userData: app.getPath("userData"),
        onProgress: (p) =>
          getMainWindow()?.webContents.send("downloader:install-progress", p),
      }).finally(() => {
        running = null;
      });
    }
    return running;
  });

  // The default download folder may not exist yet.
  ipcMain.handle("downloader:ensure-folder", (_, folder) => {
    if (typeof folder !== "string" || !path.isAbsolute(folder)) return false;
    try {
      fs.mkdirSync(folder, { recursive: true });
      return true;
    } catch {
      return false;
    }
  });
}

module.exports = {
  RELEASE,
  assetFor,
  findDownloaderFolder,
  findBinary,
  installDownloader,
  installedFolder,
  register,
};
