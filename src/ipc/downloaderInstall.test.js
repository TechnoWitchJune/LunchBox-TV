import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { execFileSync } from "child_process";
import { EventEmitter } from "events";
import dl from "./downloaderInstall.js";
import unzip from "./unzip.js";

const hasZip = (() => {
  try {
    execFileSync("zip", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lbtv-dl-"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** A zip shaped like the release: vid-dl/{vid-dl, _internal/{lib, link}}. */
function makeReleaseZip() {
  const src = path.join(tmp, "src");
  fs.mkdirSync(path.join(src, "vid-dl/_internal"), { recursive: true });
  fs.writeFileSync(path.join(src, "vid-dl/vid-dl"), "#!/bin/sh\nexit 0\n");
  fs.chmodSync(path.join(src, "vid-dl/vid-dl"), 0o755);
  fs.writeFileSync(path.join(src, "vid-dl/_internal/lib"), "x".repeat(5000));
  fs.symlinkSync("lib", path.join(src, "vid-dl/_internal/link"));
  const zip = path.join(tmp, "r.zip");
  execFileSync("zip", ["-qry", zip, "vid-dl"], { cwd: src });
  return fs.readFileSync(zip);
}

const fakeFetch =
  (buf, { status = 200, url } = {}) =>
  async (u) => ({
    ok: status === 200,
    status,
    url: url || u,
    headers: new Map([["content-length", String(buf.length)]]),
    body: {
      getReader() {
        let sent = false;
        return {
          read: async () =>
            sent
              ? { done: true }
              : ((sent = true), { done: false, value: new Uint8Array(buf) }),
        };
      },
    },
  });

const fakeSpawn = (code) => () => {
  const c = new EventEmitter();
  c.kill = () => {};
  setTimeout(() => c.emit("exit", code), 0);
  return c;
};

describe("assetFor", () => {
  it("pins one build per supported platform", () => {
    expect(dl.assetFor("darwin", "arm64").url).toBe(
      "https://github.com/truelockmc/vid-dl-cli-only/releases/download/v.2.3.3/macOS_arm64-portable.zip",
    );
    expect(dl.assetFor("win32", "x64").name).toBe("Windows_x64-portable.zip");
    expect(dl.assetFor("linux", "arm64")).toBe(null);
    for (const a of Object.values(dl.RELEASE.assets))
      expect(a.sha256).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("unzip", () => {
  it("rejects zip-slip paths", () => {
    expect(() => unzip.safeJoin(tmp, "../evil")).toThrow(/Unsafe/);
    expect(() => unzip.safeJoin(tmp, "/etc/passwd")).toThrow(/Unsafe/);
    expect(() => unzip.safeJoin(tmp, "C:/x")).toThrow(/Unsafe/);
    expect(unzip.safeJoin(tmp, "a/b")).toBe(path.join(tmp, "a/b"));
  });

  it.skipIf(!hasZip || process.platform === "win32")(
    "extracts files, exec bits and symlinks",
    () => {
      const out = path.join(tmp, "out");
      unzip.extractZip(makeReleaseZip(), out);
      const bin = path.join(out, "vid-dl/vid-dl");
      expect(fs.statSync(bin).mode & 0o111).toBeTruthy();
      expect(fs.readlinkSync(path.join(out, "vid-dl/_internal/link"))).toBe(
        "lib",
      );
      expect(
        fs.readFileSync(path.join(out, "vid-dl/_internal/lib"), "utf8"),
      ).toHaveLength(5000);
    },
  );
});

describe.skipIf(!hasZip || process.platform === "win32")(
  "installDownloader",
  () => {
    const install = (buf, over = {}) => {
      const sha = crypto.createHash("sha256").update(buf).digest("hex");
      const asset = dl.RELEASE.assets["darwin-arm64"];
      const real = asset.sha256;
      asset.sha256 = over.sha ?? sha;
      return dl
        .installDownloader({
          fetch: fakeFetch(buf, over),
          userData: tmp,
          platform: "darwin",
          arch: "arm64",
          spawnFn: fakeSpawn(over.code ?? 0),
        })
        .finally(() => {
          asset.sha256 = real;
        });
    };

    it("installs, verifies and reports the folder", async () => {
      const r = await install(makeReleaseZip());
      expect(r).toMatchObject({ ok: true, version: "v.2.3.3" });
      expect(r.folder).toBe(path.join(tmp, "downloader/v.2.3.3/vid-dl"));
      expect(dl.installedFolder(tmp)).toBe(r.folder);
      // no staging dirs left behind
      expect(fs.readdirSync(path.join(tmp, "downloader"))).toEqual(["v.2.3.3"]);
    });

    it("refuses a checksum mismatch", async () => {
      const r = await install(makeReleaseZip(), { sha: "0".repeat(64) });
      expect(r).toEqual({ ok: false, error: "checksum_mismatch" });
      expect(dl.installedFolder(tmp)).toBe(null);
    });

    it("refuses a redirect to an untrusted host", async () => {
      const r = await install(makeReleaseZip(), {
        url: "https://evil.example/x.zip",
      });
      expect(r.error).toBe("untrusted_host");
    });

    it("refuses a build that doesn't run", async () => {
      const r = await install(makeReleaseZip(), { code: 1 });
      expect(r.error).toBe("does_not_run");
      expect(dl.installedFolder(tmp)).toBe(null);
    });

    it("reports HTTP errors", async () => {
      const r = await install(Buffer.from(""), { status: 404 });
      expect(r.error).toBe("http_404");
    });
  },
);
