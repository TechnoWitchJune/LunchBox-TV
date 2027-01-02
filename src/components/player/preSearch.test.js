import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import {
  requestPreSearch,
  cancelPreSearch,
  cancelPreSearchSoon,
  claimPreSearch,
  releasePreSearch,
  preSearchFound,
  preSearchGaveUp,
  preSearchActive,
  getPreSearch,
  onPreSearch,
  preSearchOn,
  PRESEARCH_TTL_MS,
  _resetPreSearch,
} from "./preSearch";
import { storage, STORAGE_KEYS } from "../../utils/storage";

const targets = [{ id: "vidfast", url: "https://example.test/movie/1" }];
const flush = () => new Promise((r) => setTimeout(r, 0));
let closed;

beforeEach(() => {
  _resetPreSearch();
  closed = [];
  globalThis.window = globalThis.window || {};
  window.electron = { relay: { close: (id) => closed.push(id) } };
  const m = new Map();
  globalThis.localStorage = {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
});
afterEach(() => vi.useRealTimers());

const start = async (runKey = "movie:1|sub") => {
  requestPreSearch({
    runKey,
    getTargets: async () => targets,
    reason: "details",
  });
  await flush();
  return getPreSearch();
};

describe("preSearch", () => {
  it("builds the targets, then searches", async () => {
    requestPreSearch({ runKey: "a", getTargets: async () => targets });
    expect(getPreSearch().status).toBe("targets");
    await flush();
    expect(getPreSearch()).toMatchObject({ status: "finding", targets });
  });

  it("no targets: gives up", async () => {
    requestPreSearch({ runKey: "a", getTargets: async () => [] });
    await flush();
    expect(getPreSearch().status).toBe("gaveUp");
    expect(claimPreSearch("a")).toBeNull();
  });

  it("the same title again keeps the running search", async () => {
    const j = await start("a");
    requestPreSearch({ runKey: "a", getTargets: async () => targets });
    expect(getPreSearch()).toBe(j);
  });

  it("a found stream is handed to the player (who then owns its relay)", async () => {
    await start("a");
    preSearchFound("a", { relayId: "r1", url: "u" });
    const got = claimPreSearch("a");
    expect(got.found).toMatchObject({ relayId: "r1" });
    expect(getPreSearch()).toBeNull();
    expect(closed).toEqual([]);
  });

  it("claimed while searching: no new pages, a cancel from the page is ignored", async () => {
    await start("a");
    preSearchActive("a", ["vidfast"]);
    const got = claimPreSearch("a");
    expect(got).toEqual({ found: null, activeIds: ["vidfast"] });
    expect(getPreSearch().claimed).toBe(true);
    cancelPreSearch("a");
    expect(getPreSearch()).not.toBeNull();
    // It finds one: the player takes it with a second claim.
    preSearchFound("a", { relayId: "r2" });
    expect(claimPreSearch("a").found.relayId).toBe("r2");
  });

  it("the player's own search won: release stops it and frees its stream", async () => {
    await start("a");
    claimPreSearch("a");
    preSearchFound("a", { relayId: "r3" });
    releasePreSearch("a");
    expect(getPreSearch()).toBeNull();
    expect(closed).toEqual(["r3"]);
  });

  it("another title replaces an unclaimed search and frees its stream", async () => {
    await start("a");
    preSearchFound("a", { relayId: "r4" });
    await start("b");
    expect(getPreSearch().runKey).toBe("b");
    expect(closed).toEqual(["r4"]);
  });

  it("a player opening on another title drops an unclaimed one (soon)", async () => {
    vi.useFakeTimers();
    requestPreSearch({ runKey: "a", getTargets: async () => targets });
    await vi.advanceTimersByTimeAsync(0);
    preSearchFound("a", { relayId: "r7" });
    expect(claimPreSearch("b")).toBeNull();
    // A passing state: its own player follows at once and still gets it.
    expect(claimPreSearch("a").found.relayId).toBe("r7");
    requestPreSearch({ runKey: "c", getTargets: async () => targets });
    await vi.advanceTimersByTimeAsync(0);
    preSearchFound("c", { relayId: "r8" });
    expect(claimPreSearch("d")).toBeNull();
    vi.advanceTimersByTime(3001);
    expect(getPreSearch()).toBeNull();
    expect(closed).toEqual(["r8"]);
  });

  it("leaving Home: kept a while for whoever asks for it next", async () => {
    vi.useFakeTimers();
    requestPreSearch({ runKey: "a", getTargets: async () => targets });
    await vi.advanceTimersByTimeAsync(0);
    cancelPreSearchSoon("a", 5000);
    vi.advanceTimersByTime(1000);
    requestPreSearch({ runKey: "a", getTargets: async () => targets }); // the details page
    vi.advanceTimersByTime(5000);
    expect(getPreSearch()?.runKey).toBe("a");
    cancelPreSearchSoon("a", 5000);
    vi.advanceTimersByTime(5001);
    expect(getPreSearch()).toBeNull(); // nobody asked again
  });

  it("cancel only for its own title", async () => {
    await start("a");
    cancelPreSearch("b");
    expect(getPreSearch().runKey).toBe("a");
    cancelPreSearch("a");
    expect(getPreSearch()).toBeNull();
  });

  it("a late find for a title no longer searched is let go", async () => {
    await start("a");
    cancelPreSearch("a");
    preSearchFound("a", { relayId: "r5" });
    expect(closed).toEqual(["r5"]);
  });

  it("a found stream nobody claims expires", async () => {
    vi.useFakeTimers();
    requestPreSearch({ runKey: "a", getTargets: async () => targets });
    await vi.runAllTimersAsync();
    preSearchFound("a", { relayId: "r6" });
    vi.advanceTimersByTime(PRESEARCH_TTL_MS + 1);
    expect(getPreSearch()).toBeNull();
    expect(closed).toEqual(["r6"]);
  });

  it("gave up: the player searches as usual", async () => {
    await start("a");
    preSearchGaveUp("a");
    expect(claimPreSearch("a")).toBeNull();
  });

  it("notifies subscribers", async () => {
    const fn = vi.fn();
    const off = onPreSearch(fn);
    await start("a");
    expect(fn).toHaveBeenCalled();
    off();
  });

  it("settings: on unless turned off", () => {
    expect(preSearchOn("details")).toBe(true);
    expect(preSearchOn("next")).toBe(true);
    storage.set(STORAGE_KEYS.PLAYER_PRESEARCH_NEXT, false);
    expect(preSearchOn("next")).toBe(false);
    expect(preSearchOn("details")).toBe(true);
  });
});
