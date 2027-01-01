import { describe, it, expect } from "vitest";
import crypto from "crypto";
import {
  validateBundle,
  parseBundle,
  verifySignature,
  sign,
  withOverrides,
  httpsOrigin,
} from "./sourceSchema.js";
import BUILT_IN from "../../sources/sources.json";

const clone = () => structuredClone(BUILT_IN);
const bad = (mutate) => {
  const b = clone();
  mutate(b);
  return () => validateBundle(b);
};
const src = (b, id) => b.sources.find((s) => s.id === id);

describe("validateBundle", () => {
  it("accepts the built-in bundle", () => {
    expect(() => validateBundle(clone())).not.toThrow();
  });

  it("rejects unknown fields at every level", () => {
    expect(bad((b) => (b.extra = 1))).toThrow(/unknown field "extra"/);
    expect(bad((b) => (b.sources[0].script = "x"))).toThrow(/unknown field/);
    expect(bad((b) => (b.sources[0].embed.run = true))).toThrow(/unknown/);
    expect(bad((b) => (b.sources[0].templates.trailer = "{base}/"))).toThrow(
      /unknown/,
    );
  });

  it("checks recipe sites like sources (F3)", () => {
    expect(clone().recipes.length).toBeGreaterThan(0);
    expect(() =>
      validateBundle({ ...clone(), recipes: undefined }),
    ).not.toThrow();
    expect(bad((b) => (b.recipes = {}))).toThrow(/recipes must list/);
    expect(bad((b) => (b.recipes[0].script = "x"))).toThrow(/unknown field/);
    expect(
      bad((b) => (b.recipes[0].templates.tv = "https://evil.example/{id}")),
    ).toThrow(/start/);
    expect(bad((b) => (b.recipes[0].id = b.sources[0].id))).toThrow(
      /listed twice/,
    );
  });

  it("rejects __proto__ keys from JSON", () => {
    const text = JSON.stringify(clone()).replace(
      '"schema_version":1',
      '"__proto__":{"polluted":1},"schema_version":1',
    );
    expect(() => parseBundle(text)).toThrow(/unknown field "__proto__"/);
    expect({}.polluted).toBeUndefined();
  });

  it("base_url must be a bare https origin on a DNS name", () => {
    for (const u of [
      "http://vsembed.su",
      "https://vsembed.su/embed",
      "https://vsembed.su?x=1",
      "https://user:pw@vsembed.su",
      "https://127.0.0.1",
      "https://localhost",
      "javascript:alert(1)",
    ]) {
      expect(
        bad((b) => (b.sources[0].base_url = u)),
        u,
      ).toThrow(/base_url/);
    }
  });

  it("templates must start at {base} and use only their placeholders", () => {
    const t = (v, kind = "movie") =>
      bad((b) => (src(b, "vidsrc").templates[kind] = v));
    expect(t("https://evil.example/{id}")).toThrow(/start with \{base\}/);
    expect(t("{base}.evil.example/{id}")).toThrow(/start with \{base\}/);
    expect(t("{base}//evil.example/{id}")).toThrow(/\/\//);
    expect(t("{base}/{season}")).toThrow(/\{season\} isn't allowed/);
    expect(t("{base}/{base}")).toThrow(/\{base\} isn't allowed/);
    expect(t("{base}/{id")).toThrow(/invalid characters|unmatched/);
    expect(t("{base}/<script>")).toThrow(/invalid characters/);
    expect(t("{base}/x/{anilistId}", "anime")).toThrow(); // anime_route off
    expect(t("{base}/embed/tv/{id}/{season}/{episode}", "tv")).not.toThrow();
  });

  it("checks types, ids and counts", () => {
    expect(bad((b) => (b.schema_version = 2))).toThrow(/schema_version/);
    expect(bad((b) => (b.bundle_version = 0))).toThrow(/bundle_version/);
    expect(bad((b) => (b.bundle_version = "2"))).toThrow(/bundle_version/);
    expect(bad((b) => (b.sources = []))).toThrow(/sources/);
    expect(bad((b) => (b.sources[1].id = b.sources[0].id))).toThrow(/twice/);
    expect(bad((b) => (b.sources[0].id = "Bad Id"))).toThrow(/bad id/);
    expect(bad((b) => (b.sources[0].embed.async = "yes"))).toThrow(
      /true or false/,
    );
    expect(bad((b) => (b.sources[0].id_space = "x"))).toThrow(/id_space/);
    expect(bad((b) => (b.sources[0].label = "<b>"))).toThrow(/invalid/);
    expect(
      bad((b) => (src(b, "vidrift").embed.popup_stub_hosts = ["*.x"])),
    ).toThrow(/bad host/);
    expect(bad((b) => (b.sources[0].query_params.fixed["a b"] = "1"))).toThrow(
      /bad name/,
    );
  });

  it("parseBundle rejects non-JSON and oversized text", () => {
    expect(() => parseBundle("{")).toThrow(/valid JSON/);
    expect(() => parseBundle(" ".repeat(300 * 1024))).toThrow(/too large/);
  });
});

describe("signatures", () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const pub = publicKey
    .export({ format: "der", type: "spki" })
    .toString("base64");
  const other = crypto
    .generateKeyPairSync("ed25519")
    .publicKey.export({ format: "der", type: "spki" })
    .toString("base64");
  const text = JSON.stringify(BUILT_IN);

  it("verifies against any listed key, over the exact bytes", () => {
    const sig = sign(text, privateKey);
    expect(verifySignature(text, sig, [pub])).toBe(true);
    expect(verifySignature(text, sig + "\n", [other, pub])).toBe(true);
    expect(verifySignature(text + " ", sig, [pub])).toBe(false);
    expect(verifySignature(text, sig, [other])).toBe(false);
    expect(verifySignature(text, sig, [])).toBe(false);
  });

  it("never throws on junk", () => {
    expect(verifySignature(text, "not base64!!", [pub])).toBe(false);
    expect(verifySignature(text, null, ["garbage"])).toBe(false);
    const rsa = crypto
      .generateKeyPairSync("rsa", { modulusLength: 1024 })
      .publicKey.export({ format: "der", type: "spki" })
      .toString("base64");
    expect(verifySignature(text, sign(text, privateKey), [rsa])).toBe(false);
  });
});

describe("withOverrides", () => {
  it("swaps base_url for valid hand-set domains only", () => {
    const b = withOverrides(clone(), {
      vidsrc: "https://vsembed.example/",
      vidfast: "http://insecure.example",
      nope: "https://x.example",
    });
    expect(src(b, "vidsrc").base_url).toBe("https://vsembed.example");
    expect(src(b, "vidfast").base_url).toBe("https://vidfast.vc");
    expect(src(BUILT_IN, "vidsrc").base_url).toBe("https://vidsrc.to");
  });

  it("httpsOrigin normalises", () => {
    expect(httpsOrigin("https://Example.COM/", "x")).toBe(
      "https://example.com",
    );
  });
});
