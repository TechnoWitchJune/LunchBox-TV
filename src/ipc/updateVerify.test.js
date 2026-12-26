import { describe, it, expect } from "vitest";
import {
  parseReleaseAssetUrl,
  normaliseSha256,
  parseSha256Sums,
  isTrustedAssetDownload,
  resolveExpectedSha256,
} from "./updateVerify.js";

const REPO = "TechnoWitchJune/LunchBox-TV";
const BASE = `https://github.com/${REPO}/releases/download`;
const HEX_A = "a".repeat(64);
const HEX_B = "b".repeat(64);

describe("parseReleaseAssetUrl", () => {
  it.each([
    [
      `${BASE}/v0.2.0/LunchBoxTV-0.2.0-win-x64.exe`,
      { tag: "v0.2.0", fileName: "LunchBoxTV-0.2.0-win-x64.exe" },
    ],
    [
      `https://github.com/technowitchjune/lunchbox-tv/releases/download/v1/a.deb`,
      { tag: "v1", fileName: "a.deb" },
    ],
    [
      `${BASE}/v1/name%20with%20space.AppImage`,
      { tag: "v1", fileName: "name with space.AppImage" },
    ],
  ])("accepts %s", (url, expected) => {
    expect(parseReleaseAssetUrl(url, REPO)).toEqual(expected);
  });

  it.each([
    [
      "other repo",
      "https://github.com/truelockmc/streambert/releases/download/v1/a.exe",
    ],
    [
      "repo prefix trick",
      `https://github.com/${REPO}-evil/releases/download/v1/a.exe`,
    ],
    ["http", `http://github.com/${REPO}/releases/download/v1/a.exe`],
    ["other host", `https://evil.com/${REPO}/releases/download/v1/a.exe`],
    [
      "userinfo host trick",
      `https://github.com@evil.com/${REPO}/releases/download/v1/a.exe`,
    ],
    ["extra segment", `${BASE}/v1/sub/a.exe`],
    ["missing file", `${BASE}/v1/`],
    ["query string", `${BASE}/v1/a.exe?x=1`],
    ["encoded slash", `${BASE}/v1/..%2Fa.exe`],
    ["dotfile", `${BASE}/v1/.hidden`],
    ["garbage", "not a url"],
  ])("rejects %s", (_label, url) => {
    expect(parseReleaseAssetUrl(url, REPO)).toBeNull();
  });
});

describe("normaliseSha256", () => {
  it("accepts prefixed and bare, any case", () => {
    expect(normaliseSha256(`sha256:${HEX_A.toUpperCase()}`)).toBe(HEX_A);
    expect(normaliseSha256(` ${HEX_A} `)).toBe(HEX_A);
  });
  it.each([
    null,
    undefined,
    "",
    "sha1:abc",
    "sha256:" + "a".repeat(63),
    "z".repeat(64),
  ])("rejects %s", (v) => expect(normaliseSha256(v)).toBeNull());
});

describe("parseSha256Sums", () => {
  it("parses text and binary mode lines, ignores junk", () => {
    const m = parseSha256Sums(
      `${HEX_A}  a.exe\r\n${HEX_B} *b.deb\n# comment\nnot-a-line\n${"c".repeat(64)}  ./c.AppImage\n`,
    );
    expect(Object.fromEntries(m)).toEqual({
      "a.exe": HEX_A,
      "b.deb": HEX_B,
      "c.AppImage": "c".repeat(64),
    });
  });
  it("drops a file listed twice with different hashes", () => {
    const m = parseSha256Sums(
      `${HEX_A}  a.exe\n${HEX_B}  a.exe\n${HEX_A}  a.exe\n`,
    );
    expect(m.has("a.exe")).toBe(false);
  });
  it("keeps a duplicate with the same hash", () => {
    expect(
      parseSha256Sums(`${HEX_A}  a.exe\n${HEX_A}  a.exe\n`).get("a.exe"),
    ).toBe(HEX_A);
  });
});

describe("isTrustedAssetDownload", () => {
  it.each([
    ["https://objects.githubusercontent.com/x", true],
    ["https://release-assets.githubusercontent.com/x", true],
    ["http://objects.githubusercontent.com/x", false],
    ["https://evil.githubusercontent.com.evil.com/x", false],
  ])("%s -> %s", (url, ok) => expect(isTrustedAssetDownload(url)).toBe(ok));
});

describe("resolveExpectedSha256", () => {
  const assetUrl = `${BASE}/v0.2.0/app.exe`;
  const sumsUrl = `${BASE}/v0.2.0/SHA256SUMS.txt`;
  const deps = (release, sumsText = "") => ({
    fetchJson: async (url) => {
      expect(url).toBe(
        `https://api.github.com/repos/${REPO}/releases/tags/v0.2.0`,
      );
      return release;
    },
    fetchText: async (url) => {
      expect(url).toBe(sumsUrl);
      return sumsText;
    },
  });

  it("prefers the API digest", async () => {
    const r = await resolveExpectedSha256(
      assetUrl,
      deps({ assets: [{ name: "app.exe", digest: `sha256:${HEX_A}` }] }),
      REPO,
    );
    expect(r).toEqual({ sha256: HEX_A, source: "digest" });
  });

  it("falls back to SHA256SUMS.txt", async () => {
    const r = await resolveExpectedSha256(
      assetUrl,
      deps(
        {
          assets: [
            { name: "app.exe", digest: null },
            { name: "SHA256SUMS.txt", browser_download_url: sumsUrl },
          ],
        },
        `${HEX_B}  app.exe\n`,
      ),
      REPO,
    );
    expect(r).toEqual({ sha256: HEX_B, source: "SHA256SUMS" });
  });

  it.each([
    ["no hash anywhere", { assets: [{ name: "app.exe" }] }, "", /no checksum/],
    [
      "asset missing",
      { assets: [{ name: "other.exe", digest: `sha256:${HEX_A}` }] },
      "",
      /not part/,
    ],
    ["draft release", { draft: true, assets: [] }, "", /not found/],
    [
      "sums lack entry",
      {
        assets: [
          { name: "app.exe" },
          { name: "SHA256SUMS.txt", browser_download_url: sumsUrl },
        ],
      },
      `${HEX_A}  other.exe\n`,
      /no entry/,
    ],
    [
      "sums from foreign repo",
      {
        assets: [
          { name: "app.exe" },
          {
            name: "SHA256SUMS.txt",
            browser_download_url:
              "https://github.com/x/y/releases/download/v0.2.0/SHA256SUMS.txt",
          },
        ],
      },
      "",
      /not from this repository/,
    ],
  ])("refuses when %s", async (_l, release, sums, err) => {
    await expect(
      resolveExpectedSha256(assetUrl, deps(release, sums), REPO),
    ).rejects.toThrow(err);
  });

  it("refuses a URL from another repo before any network call", async () => {
    const boom = {
      fetchJson: () => {
        throw new Error("should not fetch");
      },
    };
    await expect(
      resolveExpectedSha256(
        "https://github.com/x/y/releases/download/v1/a.exe",
        boom,
        REPO,
      ),
    ).rejects.toThrow(/Not a release asset/);
  });
});
