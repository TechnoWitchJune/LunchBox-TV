import { describe, it, expect, beforeEach } from "vitest";
import parse from "./parse.js";
import ids from "./ids.js";
import slug from "./slug.js";
import schema from "./schema.js";
import store from "./store.js";
import sync from "./sync.js";

const { parseSection, parseEntryLine } = parse;
const { normalizeUrl } = ids;

// ── A synthetic video.md (8 headings × 40 entries) ───────────────────────────

const HEADINGS = [
  "Stream Aggregators",
  "P-Stream Forks",
  "Multi-Server",
  "Free w/ Ads",
  "Anime Streaming",
  "Live TV",
  "Live Sports",
  "Film Archives",
];
function makePage({ order = (xs) => xs, edit = (l) => l, drop = 0 } = {}) {
  const out = ["---", "title: test", "---", "***", "# ► Streaming Sites", ""];
  HEADINGS.forEach((h, hi) => {
    out.push(`## ▷ ${h}`, "", "* **Note** - Use an adblocker.", "");
    let lines = [];
    for (let i = 0; i < 40; i++) {
      const n = `${hi}-${i}`;
      const star = i < 5 ? "🌟 " : i < 10 ? "⭐ " : "";
      lines.push(
        `* ${star}**[Site ${n}](https://site${n}.example/)**, [2](https://mirror${n}.example/) - 4K / Dual Audio / [Discord](https://discord.gg/${n})`,
      );
    }
    lines = lines.slice(drop);
    out.push(...order(lines, hi).map(edit), "");
  });
  return out.join("\n");
}
const parsePage = (text) => parseSection("video", "Movies / TV / Anime", text);

// ── Parser ───────────────────────────────────────────────────────────────────

describe("FMHY parser", () => {
  it("reads tier, mirrors, tags and extra links", () => {
    const [e] = parseEntryLine(
      "🌟 **[ShuttleTV](https://shuttletv.pk/)**, [2](https://shuttletv.me/) - 4K / Dual Audio / External Subs / Ad-Toggle / [Discord](https://discord.gg/x)",
      false,
    );
    expect(e).toMatchObject({
      name: "ShuttleTV",
      url: "https://shuttletv.pk/",
      tier: 2,
      kind: 0,
      mirrors: [{ label: "2", url: "https://shuttletv.me/" }],
      extra_links: [{ label: "Discord", url: "https://discord.gg/x" }],
      tags: "4K|Dual Audio|External Subs|Ad-Toggle",
      description: "4K / Dual Audio / External Subs / Ad-Toggle",
    });
  });

  it('", " and " or " start more entries; each keeps its own mirrors', () => {
    const es = parseEntryLine(
      "⭐ **[Rive](https://www.rivestream.app/)**, [2](https://rivestream.st/) or [CorsFlix](https://watch.corsflix.net), [2](https://watch.corsflix.dpdns.org) - 4K / [Status](https://rentry.co/rivestream)",
      false,
    );
    expect(es.map((e) => [e.name, e.tier, e.mirrors.length])).toEqual([
      ["Rive", 1, 1],
      ["CorsFlix", 1, 1],
    ]);
    // Description extra links belong to the first entry only
    expect(es[0].extra_links).toEqual([
      { label: "Status", url: "https://rentry.co/rivestream" },
    ]);
    expect(es[1].extra_links).toEqual([]);
  });

  it("splits tags only outside links (URLs with slashes stay whole)", () => {
    const [e] = parseEntryLine(
      "[A](https://a.example/) - Movies / [Guide](https://x.example/a/b/c) / TV",
      false,
    );
    expect(e.tags).toBe("Movies|TV");
    expect(e.extra_links).toEqual([
      { label: "Guide", url: "https://x.example/a/b/c" },
    ]);
  });

  it("index and section-link kinds, zero-width characters", () => {
    expect(
      parseEntryLine("🌐 **[Index](https://i.example/)** - x", false)[0].kind,
    ).toBe(1);
    expect(
      parseEntryLine("↪️ **[Elsewhere](https://e.example/)**", false)[0].kind,
    ).toBe(2);
    expect(
      parseEntryLine("[\u2060Inter\u200bactive](https://p.example/)", false)[0]
        .name,
    ).toBe("Interactive");
  });

  it("descriptions are plain text: tags out, nested tags can't reassemble", () => {
    const [e] = parseEntryLine(
      "[Site](https://site.example/) - Movies<br>TV / <scr<b>ipt>alert(1)</script> Live",
      false,
    );
    expect(e.description).not.toMatch(/[<>]/);
    expect(e.description).toBe("MoviesTV / iptalert(1) Live");
  });

  it("headings, notes, inline-more lines; skips fences and front matter", () => {
    const r = parsePage(
      [
        "---",
        "x: 1",
        "---",
        "# ► Live TV / Sports",
        "## ▷ Live TV",
        "> Quote note",
        "* **Note** - A note",
        "* [One](https://one.example/) - Live",
        "[Two](https://two.example/), [Three](https://three.example/)",
        ":::",
        "* [Hidden](https://hidden.example/)",
        ":::",
        "## ▷ Live TV",
      ].join("\n"),
    );
    expect(r.headings.map((h) => [h.id, h.parent_id])).toEqual([
      ["video/live-tv-sports", null],
      ["video/live-tv", "video/live-tv-sports"],
      ["video/live-tv-1", "video/live-tv-sports"],
    ]);
    expect(r.notes.map((n) => n.text_md)).toEqual(["Quote note", "A note"]);
    expect(r.entries.map((e) => [e.name, e.is_inline_more])).toEqual([
      ["One", 0],
      ["Two", 1],
      ["Three", 1],
    ]);
    expect(r.entries[0].heading_path).toBe(
      "Movies / TV / Anime › Live TV / Sports › Live TV",
    );
  });

  it("normalises URLs for ids", () => {
    expect(normalizeUrl("HTTPS://WWW.Site.ST:443/path/?utm_source=x&a=1")).toBe(
      "https://site.st/path?a=1",
    );
    expect(normalizeUrl("https://site.st/")).toBe("https://site.st");
    expect(slug.slugify("▷ Free w/ Ads")).toBe("free-w-ads");
  });
});

// ── Store ────────────────────────────────────────────────────────────────────

describe("registry store", () => {
  let db;
  const section = sync.SECTION;
  const apply = (text, rev, now) =>
    store.applySection(db, parsePage(text), { section, rev, now });

  beforeEach(() => {
    db = schema.openRegistry(":memory:");
    expect(apply(makePage(), "r1", 1000).ok).toBe(true);
  });

  it("first sync: everything in, no change feed", () => {
    expect(db.prepare("SELECT COUNT(*) n FROM entries").get().n).toBe(320);
    expect(store.recentChanges(db)).toEqual([]);
  });

  it("the daily rotation bot (reordering) produces no changes", () => {
    const rotate = (xs) => [...xs.slice(3), ...xs.slice(0, 3)];
    const r = apply(makePage({ order: rotate }), "r2", 2000);
    expect(r.ok).toBe(true);
    expect(r.changes).toEqual([]);
    expect(store.recentChanges(db)).toEqual([]);
    // …but the new order is stored
    const first = store.listEntries(db, "video/stream-aggregators")[0];
    expect(first.name).toBe("Site 0-3");
  });

  it("logs renamed, starred, unstarred, edited", () => {
    const edit = (l) =>
      l
        .replace("[Site 0-12]", "[Site Twelve]")
        .replace("* **[Site 0-20]", "* ⭐ **[Site 0-20]")
        .replace("* 🌟 **[Site 0-0]", "* **[Site 0-0]")
        .replace(/(Site 0-31\].*) - 4K \/ Dual Audio/, "$1 - 1080p");
    const r = apply(makePage({ edit }), "r2", 2000);
    const kinds = r.changes.map((c) => `${c.kind}:${c.name}`).sort();
    expect(kinds).toEqual([
      "edited:Site 0-31",
      "renamed:Site Twelve",
      "starred:Site 0-20",
      "unstarred:Site 0-0",
    ]);
  });

  it("a new URL for the same name keeps the entry's id (url_changed)", () => {
    const before = db
      .prepare("SELECT id FROM entries WHERE name = 'Site 1-7'")
      .get();
    const edit = (l) =>
      l.replace("https://site1-7.example/", "https://site1-7.new/");
    const r = apply(makePage({ edit }), "r2", 2000);
    expect(r.changes.map((c) => c.kind)).toEqual(["url_changed"]);
    const after = db
      .prepare("SELECT * FROM entries WHERE id = ?")
      .get(before.id);
    expect(after.url).toBe("https://site1-7.new/");
    // and it stays that id on the next sync too (alias)
    expect(apply(makePage({ edit }), "r3", 3000).changes).toEqual([]);
  });

  it("moved between headings, added, removed", () => {
    let text = makePage();
    const line = text.split("\n").find((l) => l.includes("[Site 2-39]"));
    text = text.replace(line + "\n", "");
    text = text.replace("## ▷ Live TV\n", `## ▷ Live TV\n\n${line}\n`);
    text = text.replace(
      "[Site 3-39](https://site3-39.example/)",
      "[Brand New](https://brandnew.example/)",
    );
    const r = apply(text, "r2", 2000);
    expect(r.changes.map((c) => `${c.kind}:${c.name}`).sort()).toEqual([
      "added:Brand New",
      "moved:Site 2-39",
      "removed:Site 3-39",
    ]);
  });

  it("guards: a page that loses too much is rejected and nothing changes", () => {
    const r = apply(makePage({ drop: 15 }), "r2", 2000); // keeps 62.5%
    expect(r).toEqual({ ok: false, reason: "would keep only 63% of entries" });
    expect(db.prepare("SELECT COUNT(*) n FROM entries").get().n).toBe(320);
    expect(
      store.applySection(db, parsePage("# a\n* [x](https://x.example/)"), {
        section,
        rev: "r3",
        now: 3,
      }).ok,
    ).toBe(false);
  });

  it("search: prefix words, substring fallback; unsafe hosts by parent domain", () => {
    const hits = store.search(db, "site4");
    expect(hits.length).toBe(40);
    expect(hits.every((e) => e.name.startsWith("Site 4-"))).toBe(true);
    expect(hits[0].tier).toBe(2); // best first
    expect(store.search(db, "dual aud").length).toBeGreaterThan(0);
    const pairs = Array.from({ length: 60 }, (_, i) => [
      `bad${i}.example`,
      "malware",
    ]);
    expect(store.applyUnsafe(db, pairs).ok).toBe(true);
    expect(store.unsafeFor(db, "cdn.bad3.example")).toEqual({
      domain: "bad3.example",
      reason: "malware",
    });
    expect(store.unsafeFor(db, "good.example")).toBe(null);
    expect(store.applyUnsafe(db, pairs.slice(0, 3)).ok).toBe(false);
  });
});

// ── Sync ─────────────────────────────────────────────────────────────────────

function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, inm: init.headers?.["If-None-Match"] || null });
    const r = routes[url];
    if (!r) throw new Error("offline");
    const {
      status = 200,
      body = "",
      etag = null,
    } = typeof r === "function" ? r(init) : r;
    return {
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (k) => (k.toLowerCase() === "etag" ? etag : null) },
      text: async () => body,
    };
  };
  fn.calls = calls;
  return fn;
}

describe("FMHY sync", () => {
  const [RAW, CDN] = sync.SOURCES.video;
  const unsafeTxt = [
    "# list",
    ...Array.from({ length: 60 }, (_, i) => `bad${i}.example`),
  ].join("\n");
  const unsafeRoutes = {
    [sync.SOURCES.unsafeDomains[0]]: { body: unsafeTxt, etag: '"u1"' },
    [sync.SOURCES.unsafeReasons[0]]: {
      body: JSON.stringify({ "bad1.example": "ads" }),
    },
  };
  let db;
  beforeEach(() => {
    db = schema.openRegistry(":memory:");
  });

  it("fetches, applies, then sends the ETag and treats 304 as a no-op", async () => {
    const fetch = fakeFetch({
      ...unsafeRoutes,
      [RAW]: (init) =>
        init.headers?.["If-None-Match"] === '"v1"'
          ? { status: 304 }
          : { body: makePage(), etag: '"v1"' },
    });
    const first = await sync.syncOnce(db, fetch, { now: 1000 });
    expect(first.video).toMatchObject({
      status: "updated",
      entries: 320,
      unparsed: 0,
    });
    expect(first.unsafe).toEqual({ status: "updated", count: 60 });
    expect(store.unsafeFor(db, "bad1.example").reason).toBe("ads");
    const second = await sync.syncOnce(db, fetch, { now: 2000 });
    expect(second.video).toEqual({ status: "not-modified" });
    expect(fetch.calls.filter((c) => c.url === RAW).map((c) => c.inm)).toEqual([
      null,
      '"v1"',
    ]);
  });

  it("falls back to jsDelivr when GitHub is unreachable", async () => {
    const fetch = fakeFetch({
      ...unsafeRoutes,
      [CDN]: { body: makePage(), etag: 'W/"c1"' },
    });
    const r = await sync.syncOnce(db, fetch, { now: 1000 });
    expect(r.video.status).toBe("updated");
  });

  it("a broken upstream copy is rejected, offline is an error; neither throws", async () => {
    await sync.syncOnce(db, fakeFetch({ [RAW]: { body: makePage() } }), {
      now: 1000,
    });
    const bad = await sync.syncOnce(
      db,
      fakeFetch({ [RAW]: { body: "# Oops\n" } }),
      { now: 2000 },
    );
    expect(bad.video).toEqual({ status: "rejected", reason: "only 0 entries" });
    expect(db.prepare("SELECT COUNT(*) n FROM entries").get().n).toBe(320);
    const off = await sync.syncOnce(db, fakeFetch({}), { now: 3000 });
    expect(off.video.status).toBe("error");
  });

  it("schedule: 12 h interval, 6 h at launch, 600 s floor", () => {
    const H = 3600;
    expect(sync.dueIn(db, { now: 100000 })).toBe(0); // never synced
    store.setMeta(db, "last_attempt", 100000);
    store.setMeta(db, "last_ok", 100000);
    expect(sync.dueIn(db, { now: 100000 + H })).toBe(11 * H);
    expect(sync.dueIn(db, { now: 100000 + 7 * H, atLaunch: true })).toBe(0);
    expect(sync.dueIn(db, { now: 100000 + 5 * H, atLaunch: true })).toBe(H);
    // failing: retry, but not before the floor
    store.setMeta(db, "last_attempt", 200000);
    expect(sync.dueIn(db, { now: 200000 + 60 })).toBe(540);
  });
});
