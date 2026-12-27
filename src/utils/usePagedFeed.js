import { useState, useEffect, useRef, useCallback } from "react";
import { PagedFeed } from "./pagedFeed";

/**
 * React wrapper around PagedFeed. A new feed starts whenever `feedKey`
 * changes; the previous items stay on screen until its first batch lands so
 * rows don't flash empty.
 *
 * @returns { items, hasMore, loading, error, loadMore, retry }
 */
export function usePagedFeed({
  feedKey,
  enabled = true,
  sources,
  fetchJson,
  exclude,
  initial,
  pageSize,
  merge,
  filter,
}) {
  const [state, setState] = useState({
    items: [],
    hasMore: false,
    loading: false,
    error: false,
  });
  const feedRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  // Only feedKey restarts the feed; the rest is read at creation time.
  const argsRef = useRef(null);
  argsRef.current = {
    sources,
    fetchJson,
    exclude,
    initial,
    pageSize,
    merge,
    filter,
  };

  const run = useCallback(async (feed) => {
    setState((s) => ({ ...s, loading: true }));
    try {
      await feed.more();
    } catch {
      // PagedFeed swallows fetch errors; anything else leaves the old items
    }
    if (feedRef.current !== feed) return; // superseded or unmounted
    setState({
      items: feed.items,
      hasMore: feed.hasMore,
      loading: false,
      error: feed.error,
    });
  }, []);

  useEffect(() => {
    if (!enabled) {
      // Switched off (e.g. Recommended lost its last seed): drop what it
      // showed, so the row goes away instead of keeping stale items.
      feedRef.current = null;
      setState({ items: [], hasMore: false, loading: false, error: false });
      return;
    }
    const feed = new PagedFeed(argsRef.current);
    feedRef.current = feed;
    run(feed);
    return () => {
      if (feedRef.current === feed) feedRef.current = null;
    };
  }, [feedKey, enabled, run, attempt]);

  const loadMore = useCallback(() => {
    const feed = feedRef.current;
    if (feed?.canLoad()) run(feed);
  }, [run]);

  // Start over after a failure (row error card's Retry).
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { ...state, loadMore, retry };
}
