import { describe, it, expect, beforeEach } from "vitest";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { createSourceDefs } from "./sourceDefsStore.js";
import { sign } from "./sourceSchema.js";
import SHIPPED from "../../sources/sources.json";

// The shipped bundle's sources, pinned at version 1, so these tests don't
// depend on how many times the real bundle has been bumped.
const BUILT_IN = { ...structuredClone(SHIPPED), bundle_version: 1 };

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const PUB = publicKey
  .export({ format: "der", type: "spki" })
  .toString("base64");
const URLS = [
  "https://a.example/sources.json",
  "https://b.example/sources.json",
];

const bundle = (version, mutate = () => {}) => {
  const b = structuredClone(BUILT_IN);
  b.bundle_version = version;
  mutate(b);
  return JSON.stringify(b, null, 2);
};

// A fake mirror set: url → { status, body, etag }
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, inm: init.headers?.["If-None-Match"] || null });
    const r = routes[url];
    if (!r) throw new Error("offline");
    if (r.etag && init.headers?.["If-None-Match"] === r.etag)
      return { status: 304, ok: false, headers: { get: () => null } };
    return {
      status: r.status ?? 200,
      ok: (r.status ?? 200) < 400,
      headers: { get: (h) => (h === "etag" ? r.etag || null : null) },
      text: async () => r.body,
    };
  };
  fn.calls = calls;
  return fn;
}

const serve = (text, { sig = sign(text, privateKey), etag = '"v"' } = {}) => ({
  [URLS[0]]: { body: text, etag },
  [`${URLS[0]}.sig`]: { body: sig },
});

let dir;
let t;
const make = (fetchImpl, opts = {}) =>
  createSourceDefs({
    dir,
    builtIn: BUILT_IN,
    publicKeys: [PUB],
    urls: URLS,
    fetchImpl,
    now: () => t,
    ...opts,
  });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "lbx-srcdefs-"));
  t = 1_000_000;
});

describe("source definitions store", () => {
  it("uses the built-in bundle until something newer is downloaded", async () => {
    const d = make(
      fakeFetch(serve(bundle(5, (b) => (b.sources[0].label = "New")))),
    );
    expect(d.status()).toMatchObject({
      version: 1,
      origin: "built-in",
    });
    expect(await d.syncOnce()).toEqual({ status: "updated", version: 5 });
    expect(d.status()).toMatchObject({ version: 5, origin: "downloaded" });
    expect(d.effective().sources[0].label).toBe("New");
    // survives a restart (re-verified from disk)
    expect(make(fakeFetch({})).effective().sources[0].label).toBe("New");
  });

  it("refuses a bad signature, keeps no etag, and retries in full", async () => {
    const text = bundle(5);
    const f = fakeFetch(serve(text, { sig: sign(text + "x", privateKey) }));
    const d = make(f);
    expect(await d.syncOnce()).toEqual({ status: "bad-signature" });
    expect(d.status().origin).toBe("built-in");
    t += 700;
    await d.syncOnce();
    expect(f.calls.filter((c) => c.url === URLS[0]).at(-1).inm).toBeNull();
  });

  it("never downgrades or replays", async () => {
    const d = make(fakeFetch(serve(bundle(5))));
    await d.syncOnce();
    const older = make(fakeFetch(serve(bundle(3), { etag: '"old"' })));
    expect(await older.syncOnce()).toEqual({
      status: "up-to-date",
      version: 5,
    });
    expect(older.status().version).toBe(5);
    const same = make(fakeFetch(serve(bundle(1), { etag: '"1"' })));
    // a v1 download doesn't replace the v1 built-in either
    fs.rmSync(dir, { recursive: true });
    fs.mkdirSync(dir);
    expect(await same.syncOnce()).toMatchObject({ status: "up-to-date" });
  });

  it("a newer built-in beats an older download", async () => {
    await make(fakeFetch(serve(bundle(5)))).syncOnce();
    const newer = structuredClone(BUILT_IN);
    newer.bundle_version = 9;
    const d = make(fakeFetch({}), { builtIn: newer });
    expect(d.status()).toMatchObject({ version: 9, origin: "built-in" });
  });

  it("drops a stored download that was tampered with", async () => {
    await make(fakeFetch(serve(bundle(5)))).syncOnce();
    const file = path.join(dir, "sources.json");
    fs.writeFileSync(
      file,
      fs.readFileSync(file, "utf8").replace("VidSrc", "Evil"),
    );
    expect(make(fakeFetch({})).status().origin).toBe("built-in");
  });

  it("refuses a signed but invalid bundle", async () => {
    const text = bundle(5, (b) => (b.sources[0].base_url = "http://x.example"));
    const d = make(fakeFetch(serve(text)));
    expect(await d.syncOnce()).toMatchObject({ status: "invalid" });
    expect(d.status().origin).toBe("built-in");
  });

  it("sends If-None-Match and treats 304 as success", async () => {
    const f = fakeFetch(serve(bundle(5)));
    const d = make(f);
    await d.syncOnce();
    t += 700;
    expect(await d.syncOnce()).toEqual({ status: "not-modified" });
    expect(f.calls.at(-1)).toEqual({ url: URLS[0], inm: '"v"' });
  });

  it("falls back to the second mirror and fetches its own .sig", async () => {
    const text = bundle(4);
    const f = fakeFetch({
      [URLS[1]]: { body: text },
      [`${URLS[1]}.sig`]: { body: sign(text, privateKey) },
    });
    expect(await make(f).syncOnce()).toEqual({ status: "updated", version: 4 });
    expect(f.calls.map((c) => c.url)).toEqual([
      URLS[0],
      URLS[1],
      `${URLS[1]}.sig`,
    ]);
  });

  it("is off without public keys: nothing is fetched", async () => {
    const f = fakeFetch(serve(bundle(5)));
    const d = make(f, { publicKeys: [] });
    expect(await d.syncOnce()).toEqual({ status: "disabled" });
    expect(f.calls).toEqual([]);
    expect(d.status().remoteEnabled).toBe(false);
  });

  it("hand-set domains win over any bundle, and can be cleared", async () => {
    const d = make(fakeFetch(serve(bundle(5))));
    d.setDomain("vidsrc", "https://vsembed.example/");
    expect(d.effective().sources[0].base_url).toBe("https://vsembed.example");
    await d.syncOnce();
    expect(d.effective().sources[0].base_url).toBe("https://vsembed.example");
    expect(d.status().domains[0]).toMatchObject({
      id: "vidsrc",
      base: "https://vidsrc.to",
      override: "https://vsembed.example",
    });
    expect(() => d.setDomain("vidsrc", "http://x.example")).toThrow(/https/);
    expect(() => d.setDomain("nope", "https://x.example")).toThrow(/unknown/);
    d.setDomain("vidsrc", "");
    expect(d.effective().sources[0].base_url).toBe("https://vidsrc.to");
  });

  it("schedules like the FMHY sync", async () => {
    const d = make(fakeFetch(serve(bundle(5))));
    expect(d.dueIn({ atLaunch: true })).toBe(0);
    await d.syncOnce();
    expect(d.dueIn()).toBe(12 * 3600);
    expect(d.dueIn({ atLaunch: true })).toBe(6 * 3600);
  });

  it("an offline check is an error and waits out the 600 s floor", async () => {
    const off = make(fakeFetch({}));
    expect(await off.syncOnce()).toMatchObject({ status: "error" });
    expect(off.status().last.status).toBe("error");
    expect(off.status().lastOk).toBeNull();
    t += 10;
    expect(off.dueIn({ atLaunch: true })).toBe(590);
  });
});
