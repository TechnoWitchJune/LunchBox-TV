import { describe, it, expect } from "vitest";
import vm from "node:vm";
import siteTweaks from "./siteTweaks.js";

const { findRule, MW_NO_ADS_JS } = siteTweaks;

function page(stored, { adsLoaded = false } = {}) {
  const store = new Map(stored ? [["__MW::preferences", stored]] : []);
  const ctx = {
    reloads: 0,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    document: {
      getElementById: (id) =>
        adsLoaded && id === "profiton-pops-script" ? {} : null,
    },
  };
  ctx.location = { reload: () => ctx.reloads++ };
  vm.runInNewContext(MW_NO_ADS_JS, ctx);
  return { ctx, prefs: JSON.parse(store.get("__MW::preferences")) };
}

describe("siteTweaks: Aether no-ads preference", () => {
  it("applies to both Aether domains", () => {
    expect(findRule("https://aether.st/media/tmdb-tv-1/1/1").js).toBe(
      MW_NO_ADS_JS,
    );
    expect(findRule("https://aether.ist/").js).toBe(MW_NO_ADS_JS);
  });

  it("turns ads off on a fresh profile without reloading", () => {
    const { ctx, prefs } = page(null);
    expect(prefs.state.enableAds).toBe(false);
    expect(ctx.reloads).toBe(0);
  });

  it("keeps the site's other preferences", () => {
    const { prefs } = page(
      JSON.stringify({
        state: { enableAds: true, audioVolume: 0.5 },
        version: 0,
      }),
    );
    expect(prefs).toEqual({
      state: { enableAds: false, audioVolume: 0.5 },
      version: 0,
    });
  });

  it("reloads once when the ad scripts already loaded", () => {
    expect(page(null, { adsLoaded: true }).ctx.reloads).toBe(1);
    const off = JSON.stringify({ state: { enableAds: false }, version: 0 });
    expect(page(off, { adsLoaded: true }).ctx.reloads).toBe(0);
  });
});

describe("site tweaks follow a source's current domain", () => {
  it("matches the host the source definitions say a source lives on", () => {
    expect(findRule("https://vsembed.example/embed/movie/1")).toBeNull();
    siteTweaks.setHostFor((id) => (id === "vidsrc" ? "vsembed.example" : null));
    try {
      expect(findRule("https://vsembed.example/embed/movie/1")?.source).toBe(
        "vidsrc",
      );
      // the shipped host still matches too
      expect(findRule("https://vsembed.su/embed/movie/1")?.source).toBe(
        "vidsrc",
      );
    } finally {
      siteTweaks.setHostFor(null);
    }
    expect(findRule("https://vsembed.example/embed/movie/1")).toBeNull();
  });
});
