import { useState, useEffect, useRef, useCallback } from "react";
import { PagedFeed } from "./pagedFeed";

/**
 * React wrapper around PagedFeed. A new feed starts whenever `feedKey`
 * changes; the previous items stay on screen until its first batch lands so
 * rows don't flash empty.
 *
 * @returns { items, hasMore, loading, error, loadMore }
 */
export function usePagedFeed({
  feedKey,
  enabled = true,
  sources,
  fetchJson,
  exclude,
  initial,
  pageSize,
}) {
  const [state, setState] = useState({
    items: [],
    hasMore: false,
    loading: false,
    error: false,
  });
  const feedRef = useRef(null);
  // Only feedKey restarts the feed; the rest is read at creation time.
  const argsRef = useRef(null);
  argsRef.current = { sources, fetchJson, exclude, initial, pageSize };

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
      feedRef.current = null;
      return;
    }
    const feed = new PagedFeed(argsRef.current);
    feedRef.current = feed;
    run(feed);
    return () => {
      if (feedRef.current === feed) feedRef.current = null;
    };
  }, [feedKey, enabled, run]);

  const loadMore = useCallback(() => {
    const feed = feedRef.current;
    if (feed?.canLoad()) run(feed);
  }, [run]);

  return { ...state, loadMore };
}
