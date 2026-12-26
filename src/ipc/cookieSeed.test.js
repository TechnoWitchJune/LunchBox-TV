import { describe, it, expect } from "vitest";
import { toSetDetails, copyCookies, seedProfiles } from "./cookieSeed.js";

const NOW = 1_800_000_000;
const cookie = (over = {}) => ({
  name: "cf_clearance",
  value: "abc",
  domain: ".vidsrc.example",
  hostOnly: false,
  path: "/",
  secure: true,
  httpOnly: true,
  session: false,
  expirationDate: NOW + 3600,
  sameSite: "no_restriction",
  ...over,
});

// Minimal stand-in for an Electron session's cookie jar.
const jar = (cookies = []) => {
  const list = [...cookies];
  return {
    list,
    cookies: {
      get: async () => list,
      set: async (d) => {
        list.push({ ...d, domain: d.domain ?? new URL(d.url).hostname });
      },
      flushStore: async () => {},
    },
  };
};

describe("toSetDetails", () => {
  it("keeps a domain cookie's domain and attributes", () => {
    expect(toSetDetails(cookie(), NOW)).toEqual({
      url: "https://vidsrc.example/",
      name: "cf_clearance",
      value: "abc",
      path: "/",
      secure: true,
      httpOnly: true,
      expirationDate: NOW + 3600,
      domain: ".vidsrc.example",
      sameSite: "no_restriction",
    });
  });

  it("host-only cookies get no domain (so they don't widen)", () => {
    const d = toSetDetails(
      cookie({ domain: "player.example", hostOnly: true, secure: false }),
      NOW,
    );
    expect(d.domain).toBeUndefined();
    expect(d.url).toBe("http://player.example/");
  });

  it("skips session, expired and domain-less cookies", () => {
    expect(toSetDetails(cookie({ session: true }), NOW)).toBe(null);
    expect(toSetDetails(cookie({ expirationDate: NOW - 1 }), NOW)).toBe(null);
    expect(toSetDetails(cookie({ domain: "" }), NOW)).toBe(null);
  });

  it("leaves sameSite unset when unspecified", () => {
    expect(
      toSetDetails(cookie({ sameSite: "unspecified" }), NOW).sameSite,
    ).toBeUndefined();
  });
});

describe("copyCookies", () => {
  it("copies what's missing and never overwrites the profile's own", async () => {
    const from = jar([
      cookie({ value: "old" }),
      cookie({ name: "consent", value: "yes" }),
    ]);
    const to = jar([cookie({ value: "fresh" })]);
    const r = await copyCookies(from, to, NOW);
    expect(r).toEqual({ copied: 1, failed: 0 });
    expect(to.list.find((c) => c.name === "cf_clearance").value).toBe("fresh");
    expect(to.list.find((c) => c.name === "consent").value).toBe("yes");
  });
});

describe("seedProfiles", () => {
  const setup = (legacyCookies, exists = true) => {
    const flags = new Map();
    const jars = { "persist:player": jar(legacyCookies) };
    const fromPartition = (p) => (jars[p] ??= jar());
    return {
      flags,
      jars,
      opts: (ids) => ({
        profileIds: ids,
        fromPartition,
        partitionFor: (id) => `persist:profile-${id}`,
        getFlag: (k) => flags.get(k),
        setFlag: (k, v) => flags.set(k, v),
        legacyExists: () => exists,
      }),
    };
  };

  it("seeds each profile once", async () => {
    const future = Date.now() / 1000 + 3600;
    const { jars, opts } = setup([cookie({ expirationDate: future })]);
    const first = await seedProfiles(opts(["a", "b"]));
    expect(first.map((r) => r.copied)).toEqual([1, 1]);
    // The profile later clears its cookies; a second run must not refill it.
    jars["persist:profile-a"].list.length = 0;
    expect(await seedProfiles(opts(["a", "b"]))).toEqual([]);
    expect(jars["persist:profile-a"].list).toHaveLength(0);
  });

  it("with no legacy jar, just marks profiles done", async () => {
    const { flags, opts } = setup([], false);
    expect(await seedProfiles(opts(["a"]))).toEqual([]);
    expect(flags.has("player_cookies_seeded:a")).toBe(true);
  });
});
