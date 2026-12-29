import { describe, it, expect, beforeEach } from "vitest";
import {
  boardKeyFor,
  isDubRun,
  rankBoard,
  foldResult,
  bestSource,
  recordResults,
  getBoard,
  loadSourceCache,
  forgetSourceCache,
  takeLegacy,
  setEmbedHandoff,
  takeEmbedHandoff,
  TRANSIENT_WEIGHT,
  _resetSourceCache,
} from "./sourceCache";
import { storage, STORAGE_KEYS } from "./storage";

const fakeBackend = (rows = []) => {
  const saved = [];
  return {
    saved,
    forgot: 0,
    list: async () => rows,
    save: (key, stats) => saved.push([key, stats]),
    async forget() {
      this.forgot++;
    },
  };
};

// No DOM in these tests: a bare localStorage.
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
};

beforeEach(() => {
  _resetSourceCache();
  localStorage.clear();
});

describe("ranking", () => {
  it("most reliable first", () => {
    expect(
      rankBoard({
        a: { ok: 1, fail: 3, ms: 1000 },
        b: { ok: 4, fail: 0, ms: 9000 },
        c: { ok: 2, fail: 1, ms: 2000 },
      }),
    ).toEqual(["b", "c", "a"]);
  });
  it("within 0.10, the faster one", () => {
    // 5/6 = 0.83 vs 6/8 = 0.75
    expect(
      rankBoard({
        slow: { ok: 4, fail: 0, ms: 9000 },
        fast: { ok: 5, fail: 1, ms: 3000 },
      }),
    ).toEqual(["fast", "slow"]);
  });
  it("within 0.10, the higher picture (up to 1080p) before the faster", () => {
    expect(
      rankBoard({
        fast720: { ok: 3, fail: 0, ms: 1000, height: 720 },
        slow1080: { ok: 3, fail: 0, ms: 5000, height: 1080 },
      }),
    ).toEqual(["slow1080", "fast720"]);
    // 2160 shows as 1080 on a 1080p screen: speed decides.
    expect(
      rankBoard({
        uhd: { ok: 3, fail: 0, ms: 5000, height: 2160 },
        hd: { ok: 3, fail: 0, ms: 1000, height: 1080 },
      }),
    ).toEqual(["hd", "uhd"]);
    // Reliability still comes first.
    expect(
      rankBoard({
        flaky1080: { ok: 1, fail: 3, ms: 1000, height: 1080 },
        solid480: { ok: 5, fail: 0, ms: 9000, height: 480 },
      }),
    ).toEqual(["solid480", "flaky1080"]);
  });
  it("a timed success beats an untimed one at the same rate", () => {
    expect(
      rankBoard({
        a: { ok: 1, fail: 0, ms: null },
        b: { ok: 1, fail: 0, ms: 8000 },
      }),
    ).toEqual(["b", "a"]);
  });
});

describe("foldResult", () => {
  it("counts successes and averages time", () => {
    let s = foldResult(null, { ok: true, ms: 10000 });
    s = foldResult(s, { ok: true, ms: 20000 });
    expect(s).toEqual({ ok: 2, fail: 0, ms: 13000 });
  });
  it("weights failures", () => {
    let s = foldResult(null, { ok: false });
    s = foldResult(s, { ok: false, weight: TRANSIENT_WEIGHT });
    expect(s.fail).toBe(1.5);
  });
  it("keeps the height of the latest success", () => {
    const s = foldResult(
      { ok: 1, fail: 0, ms: 1, height: 720 },
      { ok: true, height: 1080 },
    );
    expect(s.height).toBe(1080);
    expect(foldResult(s, { ok: false }).height).toBe(1080);
  });
  it("a success without a time keeps the time", () => {
    const s = foldResult({ ok: 1, fail: 0, ms: 4000 }, { ok: true });
    expect(s).toEqual({ ok: 2, fail: 0, ms: 4000 });
  });
  it("halves old results once there are many (no expiry)", () => {
    const s = foldResult({ ok: 20, fail: 0, ms: 1 }, { ok: false });
    expect(s).toEqual({ ok: 10, fail: 0.5, ms: 1 });
  });
});

describe("the board", () => {
  it("keys dubbed anime apart", () => {
    expect(boardKeyFor("tv:1", isDubRun("tv:1:s1e1|dub"))).toBe("tv:1|dub");
    expect(boardKeyFor("tv:1", isDubRun("tv:1:s1e1|sub"))).toBe("tv:1");
    expect(boardKeyFor(null, true)).toBe(null);
  });

  it("records, saves and picks the best", async () => {
    const b = fakeBackend();
    await loadSourceCache(b);
    recordResults("tv:1", [
      { id: "a", ok: false },
      { id: "b", ok: true, ms: 4000 },
    ]);
    expect(bestSource("tv:1")).toBe("b");
    expect(b.saved.at(-1)).toEqual([
      "tv:1",
      { a: { ok: 0, fail: 1, ms: null }, b: { ok: 1, fail: 0, ms: 4000 } },
    ]);
    // A source that never played isn't "best".
    recordResults("tv:2", [{ id: "a", ok: false }]);
    expect(bestSource("tv:2")).toBe(null);
    expect(bestSource("tv:1", ["a"])).toBe(null);
  });

  it("a dead best source is overtaken by the one that played instead", async () => {
    await loadSourceCache(fakeBackend());
    recordResults("movie:1", [{ id: "a", ok: true, ms: 3000 }]);
    recordResults("movie:1", [
      { id: "a", ok: false },
      { id: "b", ok: true, ms: 6000 },
    ]);
    expect(bestSource("movie:1")).toBe("b");
  });

  it("loads stored rows and forgets", async () => {
    const b = fakeBackend([
      { title_key: "tv:5", source_id: "x", ok: 2, fail: 0, ms: 100 },
    ]);
    await loadSourceCache(b);
    expect(getBoard("tv:5")).toEqual({ x: { ok: 2, fail: 0, ms: 100 } });
    await forgetSourceCache();
    expect(getBoard("tv:5")).toEqual({});
    expect(b.forgot).toBe(1);
  });
});

describe("the old caches", () => {
  it("come in as one success each and are removed", async () => {
    storage.set(STORAGE_KEYS.HARVEST_MEMORY, { "tv:1": "a", "movie:2": "b" });
    storage.set(STORAGE_KEYS.SOURCE_FAILOVER_CACHE, {
      "chain:tv:1": { sourceId: "c", ts: 1 },
      "chain:tv:3": { sourceId: "d", ts: 1 },
      "hianime-ep-key_sub": { sourceId: "e", ts: 1 },
    });
    const b = fakeBackend([
      { title_key: "tv:3", source_id: "d", ok: 4, fail: 0, ms: 1 },
    ]);
    await loadSourceCache(b);
    expect(getBoard("tv:1")).toEqual({
      a: { ok: 1, fail: 0, ms: null },
      c: { ok: 1, fail: 0, ms: null },
    });
    expect(getBoard("movie:2")).toEqual({ b: { ok: 1, fail: 0, ms: null } });
    // Already stored: not counted again.
    expect(getBoard("tv:3")).toEqual({ d: { ok: 4, fail: 0, ms: 1 } });
    expect(b.saved.map(([k]) => k).sort()).toEqual(["movie:2", "tv:1"]);
    expect(storage.get(STORAGE_KEYS.HARVEST_MEMORY)).toBe(null);
    // The embed player's per-episode HiAnime skip stays.
    expect(storage.get(STORAGE_KEYS.SOURCE_FAILOVER_CACHE)).toEqual({
      "hianime-ep-key_sub": { sourceId: "e", ts: 1 },
    });
    expect(takeLegacy()).toEqual({});
  });
});

describe("embed handoff", () => {
  it("is taken once", () => {
    setEmbedHandoff("tv:1", "a");
    expect(takeEmbedHandoff("tv:1")).toBe("a");
    expect(takeEmbedHandoff("tv:1")).toBe(null);
  });
});
