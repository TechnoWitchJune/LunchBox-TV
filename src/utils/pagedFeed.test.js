import { describe, it, expect } from "vitest";
import { PagedFeed, withPage, interleave, MAX_TMDB_PAGE } from "./pagedFeed.js";

// Fake TMDB: endpoints[path] = { total, perPage, start } → ids start+...
function fakeTmdb(endpoints, { fail = new Set() } = {}) {
  const calls = [];
  const fetchJson = async (url) => {
    calls.push(url);
    const [path, q] = url.split("?");
    const page = Number(new URLSearchParams(q).get("page"));
    if (fail.has(path)) throw new Error("boom");
    const ep = endpoints[path];
    if (!ep) return { results: [], total_pages: 0 };
    const per = ep.perPage ?? 20;
    const base = (ep.start ?? 0) + (page - 1) * per;
    const results =
      page > ep.total
        ? []
        : Array.from({ length: per }, (_, i) => ({ id: base + i }));
    return { results, total_pages: ep.total };
  };
  return { fetchJson, calls };
}

const ids = (items) => items.map((i) => i.id);

describe("helpers", () => {
  it("withPage appends with ? or &", () => {
    expect(withPage("/trending/movie/week", 2)).toBe(
      "/trending/movie/week?page=2",
    );
    expect(withPage("/discover/movie?sort_by=x", 3)).toBe(
      "/discover/movie?sort_by=x&page=3",
    );
  });
  it("interleave round-robins uneven arrays", () => {
    expect(interleave([[1, 2, 3], [4], [5, 6]])).toEqual([1, 4, 5, 2, 6, 3]);
    expect(interleave([])).toEqual([]);
  });
});

describe("PagedFeed", () => {
  it("pages one source 20 at a time and stops at total_pages", async () => {
    const { fetchJson, calls } = fakeTmdb({
      "/trending/movie/week": { total: 3 },
    });
    const feed = new PagedFeed({
      sources: [{ media_type: "movie", paths: ["/trending/movie/week"] }],
      fetchJson,
    });
    await feed.more();
    expect(ids(feed.items)).toEqual([...Array(20).keys()]);
    expect(feed.items[0].media_type).toBe("movie");
    await feed.more();
    await feed.more();
    expect(feed.items).toHaveLength(60);
    expect(feed.hasMore).toBe(false);
    await feed.more();
    expect(feed.items).toHaveLength(60);
    expect(calls).toEqual(
      [1, 2, 3].map((p) => `/trending/movie/week?page=${p}`),
    );
  });

  it("interleaves sources and buffers the overflow", async () => {
    const { fetchJson, calls } = fakeTmdb({
      "/movie/top_rated": { total: 100, start: 0 },
      "/tv/top_rated": { total: 100, start: 1000 },
    });
    const feed = new PagedFeed({
      sources: [
        { media_type: "movie", paths: ["/movie/top_rated"] },
        { media_type: "tv", paths: ["/tv/top_rated"] },
      ],
      fetchJson,
    });
    await feed.more();
    expect(feed.items.slice(0, 4).map((i) => `${i.media_type}${i.id}`)).toEqual(
      ["movie0", "tv1000", "movie1", "tv1001"],
    );
    expect(feed.items).toHaveLength(20);
    await feed.more(); // served from the buffer, no new request
    expect(feed.items).toHaveLength(40);
    expect(calls).toHaveLength(2);
    await feed.more();
    expect(calls).toHaveLength(4);
  });

  it("drops duplicates across pages/sources and excluded titles", async () => {
    const { fetchJson } = fakeTmdb({
      "/a": { total: 2, perPage: 4, start: 0 }, // 0-3, 4-7
      "/b": { total: 1, perPage: 4, start: 2 }, // 2-5 overlaps
    });
    const feed = new PagedFeed({
      sources: [
        { media_type: "movie", paths: ["/a"] },
        { media_type: "movie", paths: ["/b"] },
      ],
      fetchJson,
      exclude: new Set(["movie_1"]),
      pageSize: 100,
    });
    await feed.more();
    expect(ids(feed.items).sort((x, y) => x - y)).toEqual([
      0, 2, 3, 4, 5, 6, 7,
    ]);
    // same id as a different media type is a different title
    expect(feed.hasMore).toBe(false);
  });

  it("moves to the next path in a chain (recommendations → similar)", async () => {
    const { fetchJson, calls } = fakeTmdb({
      "/movie/9/recommendations": { total: 1, perPage: 5, start: 0 },
      "/movie/9/similar": { total: 50, perPage: 20, start: 100 },
    });
    const feed = new PagedFeed({
      sources: [
        {
          media_type: "movie",
          paths: ["/movie/9/recommendations", "/movie/9/similar"],
        },
      ],
      fetchJson,
    });
    await feed.more();
    // 5 recs were not enough for a batch, so it kept going into /similar
    expect(calls).toEqual([
      "/movie/9/recommendations?page=1",
      "/movie/9/similar?page=1",
    ]);
    expect(ids(feed.items).slice(0, 6)).toEqual([0, 1, 2, 3, 4, 100]);
    expect(feed.items).toHaveLength(20);
    expect(feed.hasMore).toBe(true);
  });

  it("skips an empty endpoint straight to the fallback", async () => {
    const { fetchJson } = fakeTmdb({
      "/tv/5/similar": { total: 2, start: 50 },
    });
    const feed = new PagedFeed({
      sources: [
        { media_type: "tv", paths: ["/tv/5/recommendations", "/tv/5/similar"] },
      ],
      fetchJson,
    });
    await feed.more();
    expect(feed.items[0]).toMatchObject({ id: 50, media_type: "tv" });
  });

  it("seeds page 1 from initial and continues at page 2", async () => {
    const { fetchJson, calls } = fakeTmdb({
      "/trending/tv/week": { total: 5 },
    });
    const initial = Array.from({ length: 20 }, (_, i) => ({ id: i }));
    const feed = new PagedFeed({
      sources: [{ media_type: "tv", paths: ["/trending/tv/week"] }],
      fetchJson,
      initial,
    });
    await feed.more();
    expect(calls).toEqual([]);
    expect(feed.items[0].media_type).toBe("tv");
    await feed.more();
    expect(calls).toEqual(["/trending/tv/week?page=2"]);
    expect(feed.items).toHaveLength(40);
  });

  it("caps at TMDB's 500-page limit", async () => {
    const { fetchJson } = fakeTmdb({ "/x": { total: 10_000, perPage: 1 } });
    const feed = new PagedFeed({
      sources: [{ media_type: "movie", paths: ["/x"] }],
      fetchJson,
    });
    feed.cursors[0].page = MAX_TMDB_PAGE - 1;
    feed.pageSize = 1;
    await feed.more();
    expect(feed.hasMore).toBe(false);
  });

  it("backs off after a failed round and keeps the cursor", async () => {
    let t = 0;
    const fail = new Set(["/t"]);
    const { fetchJson, calls } = fakeTmdb({ "/t": { total: 9 } }, { fail });
    const feed = new PagedFeed({
      sources: [{ media_type: "movie", paths: ["/t"] }],
      fetchJson,
      now: () => t,
    });
    await feed.more();
    expect(feed.error).toBe(true);
    expect(feed.items).toHaveLength(0);
    expect(feed.hasMore).toBe(true);
    expect(feed.canLoad()).toBe(false);
    t += 6000;
    expect(feed.canLoad()).toBe(true);
    fail.clear();
    await feed.more();
    expect(feed.error).toBe(false);
    expect(feed.items).toHaveLength(20);
    expect(calls.at(-1)).toBe("/t?page=1");
  });

  it("shares one request between concurrent more() calls", async () => {
    const { fetchJson, calls } = fakeTmdb({ "/c": { total: 9 } });
    const feed = new PagedFeed({
      sources: [{ media_type: "movie", paths: ["/c"] }],
      fetchJson,
    });
    await Promise.all([feed.more(), feed.more(), feed.more()]);
    expect(calls).toHaveLength(1);
    expect(feed.items).toHaveLength(20);
  });

  it("gives up after a few rounds that only yield excluded titles", async () => {
    const { fetchJson, calls } = fakeTmdb({ "/e": { total: 100, perPage: 1 } });
    const feed = new PagedFeed({
      sources: [{ media_type: "movie", paths: ["/e"] }],
      fetchJson,
      exclude: new Set(Array.from({ length: 50 }, (_, i) => `movie_${i}`)),
    });
    await feed.more();
    expect(feed.items).toHaveLength(0);
    expect(calls).toHaveLength(4);
    expect(feed.hasMore).toBe(true);
  });
});
