// Endless home rows (trending, top rated, recommended) backed by TMDB paging.
//
// A feed has one or more sources. A source is a chain of list endpoints that
// are read one after another, e.g. a title's /recommendations (a few pages)
// then its /similar (many pages). Each round fetches the next page of every
// source that still has pages, interleaves them so no single source floods
// the row, drops duplicates and excluded titles, and buffers the rest. Items
// are revealed `pageSize` at a time so a row doesn't jump by 100 cards (or
// queue 100 rating lookups) at once.

export const MAX_TMDB_PAGE = 500; // TMDB rejects page > 500
const MAX_ROUNDS_PER_REVEAL = 4; // stop paging a source that only yields dupes
const RETRY_MS = 5000;

export const itemKey = (item) =>
  `${item.media_type === "tv" ? "tv" : "movie"}_${item.id}`;

export function withPage(path, page) {
  return `${path}${path.includes("?") ? "&" : "?"}page=${page}`;
}

/** Round-robin merge: [[a1,a2],[b1]] → [a1,b1,a2]. */
export function interleave(arrays) {
  const out = [];
  const max = Math.max(0, ...arrays.map((a) => a.length));
  for (let i = 0; i < max; i++)
    for (const a of arrays) if (i < a.length) out.push(a[i]);
  return out;
}

/**
 * Score-ordered merge for weighted sources (recommendations): each item
 * scores its source's `weight`, less the further down that list it sits,
 * summed over every source that suggests it. Ties keep first-seen order.
 */
export function weightedMerge(arrays, sources) {
  const score = new Map();
  const first = new Map();
  arrays.forEach((arr, i) => {
    const w = sources[i]?.weight ?? 1;
    arr.forEach((item, rank) => {
      const k = itemKey(item);
      score.set(k, (score.get(k) || 0) + w / (1 + rank * 0.15));
      if (!first.has(k)) first.set(k, item);
    });
  });
  return [...first.keys()]
    .sort((a, b) => score.get(b) - score.get(a))
    .map((k) => first.get(k));
}

export class PagedFeed {
  /**
   * @param sources   [{ media_type: "movie"|"tv", paths: [string, ...] }]
   * @param fetchJson (path) => Promise<{ results, total_pages }>
   * @param exclude   Set<"type_id"> never shown (e.g. already watched)
   * @param initial   page 1 of sources[0], already fetched elsewhere
   * @param merge     (arrays, sources) => items; default round-robin
   * @param filter    (item) => boolean; items failing it are dropped
   */
  constructor({
    sources,
    fetchJson,
    exclude = new Set(),
    pageSize = 20,
    initial = null,
    now = () => Date.now(),
    merge = null,
    filter = null,
  }) {
    this.merge = merge;
    this.filter = filter;
    this.sources = sources;
    this.fetchJson = fetchJson;
    this.exclude = exclude;
    this.pageSize = pageSize;
    this.now = now;
    this.cursors = sources.map(() => ({ stage: 0, page: 0, total: Infinity }));
    this.seen = new Set();
    this.buffer = [];
    this.items = [];
    this.error = false;
    this.retryAt = 0;
    this._pending = null;
    if (initial?.length && sources.length) {
      this.cursors[0].page = 1;
      this._accept([this._tag(initial, sources[0])], [sources[0]]);
    }
  }

  get exhausted() {
    return this.cursors.every(
      (c, i) => c.stage >= this.sources[i].paths.length,
    );
  }

  get hasMore() {
    return this.buffer.length > 0 || !this.exhausted;
  }

  get busy() {
    return this._pending !== null;
  }

  /** Reveal the next batch. Concurrent calls share one request. */
  more() {
    if (!this._pending) {
      this._pending = this._more().finally(() => {
        this._pending = null;
      });
    }
    return this._pending;
  }

  /** False while backing off after a failed round. */
  canLoad() {
    return this.hasMore && !this.busy && this.now() >= this.retryAt;
  }

  async _more() {
    this.error = false;
    for (
      let r = 0;
      r < MAX_ROUNDS_PER_REVEAL &&
      this.buffer.length < this.pageSize &&
      !this.exhausted;
      r++
    ) {
      if (!(await this._round())) {
        this.error = true;
        this.retryAt = this.now() + RETRY_MS;
        break;
      }
    }
    const batch = this.buffer.splice(0, this.pageSize);
    if (batch.length) this.items = this.items.concat(batch);
    return this.items;
  }

  _tag(results, source) {
    return (results || []).map((i) => ({
      ...i,
      media_type: source.media_type,
    }));
  }

  _accept(arrays, sources) {
    const merged = this.merge
      ? this.merge(arrays, sources)
      : interleave(arrays);
    for (const item of merged) {
      const k = itemKey(item);
      if (this.seen.has(k) || this.exclude.has(k)) continue;
      if (this.filter && !this.filter(item)) continue;
      this.seen.add(k);
      this.buffer.push(item);
    }
  }

  // One page from every live source. False if all of them failed.
  async _round() {
    const live = this.cursors
      .map((c, i) => i)
      .filter((i) => this.cursors[i].stage < this.sources[i].paths.length);
    let ok = 0;
    const arrays = await Promise.all(
      live.map(async (i) => {
        const src = this.sources[i];
        const cur = this.cursors[i];
        const page = cur.page + 1;
        try {
          const data = await this.fetchJson(
            withPage(src.paths[cur.stage], page),
          );
          ok++;
          const results = data?.results || [];
          cur.page = page;
          cur.total = Math.min(
            Number(data?.total_pages) || page,
            MAX_TMDB_PAGE,
          );
          if (results.length === 0 || cur.page >= cur.total) {
            cur.stage++;
            cur.page = 0;
            cur.total = Infinity;
          }
          return this._tag(results, src);
        } catch {
          return []; // keep the cursor; retried next round
        }
      }),
    );
    this._accept(
      arrays,
      live.map((i) => this.sources[i]),
    );
    return ok > 0 || live.length === 0;
  }
}
