import { describe, it, expect } from "vitest";
import health from "./health.js";
import schema from "./schema.js";

const { classify, healthFor } = health;
const hdr = (o) => ({ get: (k) => o[k.toLowerCase()] || null });

describe("source health", () => {
  it("classifies answers", () => {
    expect(classify({ status: 200, headers: hdr({}), ms: 300 })).toBe("ok");
    expect(classify({ status: 200, headers: hdr({}), ms: 4000 })).toBe("slow");
    expect(
      classify({
        status: 403,
        headers: hdr({ server: "cloudflare" }),
        ms: 300,
      }),
    ).toBe("cf_blocked");
    expect(classify({ status: 404, headers: hdr({}), ms: 300 })).toBe(
      "http_error",
    );
    expect(classify({ error: "net::ERR_NAME_NOT_RESOLVED" })).toBe("dns_fail");
    expect(classify({ error: "This operation was aborted" })).toBe(
      "http_error",
    );
  });

  it("probes in parallel, caches, and marks unsafe hosts without contacting them", async () => {
    const db = schema.openRegistry(":memory:");
    db.exec(`INSERT INTO sections VALUES ('video','V','video.md',0)`);
    const ins = db.prepare(
      "INSERT INTO entries(id, section_id, ord, name, url, first_seen, last_changed) VALUES (?, 'video', 0, ?, ?, 0, 0)",
    );
    ins.run("up", "Up", "https://up.example/");
    ins.run("gone", "Gone", "https://gone.example/");
    ins.run("bad", "Bad", "https://bad.example/");
    const calls = [];
    const fetchImpl = async (url) => {
      calls.push(url);
      if (url.includes("gone")) throw new Error("net::ERR_NAME_NOT_RESOLVED");
      return { status: 200, headers: hdr({}), body: { cancel() {} } };
    };
    const unsafeFor = (u) =>
      u.includes("bad") ? { domain: "bad.example" } : null;
    const r = await healthFor(db, ["up", "gone", "bad", "missing"], fetchImpl, {
      unsafeFor,
    });
    expect(r).toEqual({ up: "ok", gone: "dns_fail", bad: "unsafe" });
    expect(calls.sort()).toEqual([
      "https://gone.example/",
      "https://up.example/",
    ]);
    // Fresh results come from the cache
    await healthFor(db, ["up", "gone"], fetchImpl, { unsafeFor });
    expect(calls.length).toBe(2);
  });
});
