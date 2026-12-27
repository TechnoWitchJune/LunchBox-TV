import { useState, useEffect, useRef, useCallback } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "./Icons";

const DOTS = 15;

/**
 * List-view home row: the usual cards-grid, one page of `pageSize` cards at a
 * time, with the carousel's ‹ › buttons and dots. Moving right past what's
 * loaded asks the feed for more (and the page after the current one is
 * prefetched, so it's usually already there). A finished list wraps to the
 * first page, like the carousel.
 */
export default function PagedGrid({
  items,
  renderItem,
  hasMore = false,
  loading = false,
  onLoadMore,
  pageSize = 20,
}) {
  const [page, setPage] = useState(0);
  const wantNextRef = useRef(false);
  const loaded = Math.ceil(items.length / pageSize);

  // Replaced by a shorter list (new feed): don't sit past its end.
  useEffect(() => {
    if (loaded > 0 && page >= loaded) setPage(0);
  }, [loaded, page]);

  // Prefetch the page after this one; finish a "next" that was waiting.
  useEffect(() => {
    if (wantNextRef.current && page + 1 < loaded) {
      wantNextRef.current = false;
      setPage(page + 1);
      return;
    }
    if (!hasMore)
      wantNextRef.current = false; // nothing more is coming
    else if (items.length < (page + 2) * pageSize) onLoadMore?.();
  }, [page, loaded, items.length, pageSize, hasMore, onLoadMore]);

  const next = useCallback(() => {
    if (page + 1 < loaded) setPage(page + 1);
    else if (hasMore) {
      wantNextRef.current = true;
      onLoadMore?.();
    } else if (loaded > 1) setPage(0);
  }, [page, loaded, hasMore, onLoadMore]);

  const prev = useCallback(() => {
    wantNextRef.current = false;
    if (page > 0) setPage(page - 1);
  }, [page]);

  const visible = items.slice(page * pageSize, (page + 1) * pageSize);
  const canNext = page + 1 < loaded || hasMore || loaded > 1;
  const dotCount = Math.min(loaded, DOTS);
  const dotStart = Math.max(
    0,
    Math.min(page - Math.floor(DOTS / 2), loaded - DOTS),
  );
  const dotsAfter = loaded - dotStart - dotCount;

  return (
    <>
      <div className="paged-grid">
        <button
          className="carousel-btn carousel-btn--left"
          onClick={prev}
          disabled={page === 0}
          aria-label="Previous"
        >
          <ChevronLeftIcon size={22} />
        </button>
        <div className="cards-grid fade-in" key={page}>
          {visible.map(renderItem)}
        </div>
        <button
          className={`carousel-btn carousel-btn--right${loading && wantNextRef.current ? " carousel-btn--busy" : ""}`}
          onClick={next}
          disabled={!canNext}
          aria-label="Next"
        >
          <ChevronRightIcon size={22} />
        </button>
      </div>
      {(loaded > 1 || hasMore) && (
        <div className="carousel-dots">
          {dotStart > 0 && (
            <span className="carousel-dots__more">{dotStart}+</span>
          )}
          {Array.from({ length: dotCount }, (_, k) => {
            const i = dotStart + k;
            return (
              <button
                key={`dot-${i}`}
                className={`carousel-dot${page === i ? " carousel-dot--active" : ""}`}
                onClick={() => {
                  wantNextRef.current = false;
                  setPage(i);
                }}
                aria-label={`Page ${i + 1}`}
              />
            );
          })}
          {(dotsAfter > 0 || hasMore) && (
            <span className="carousel-dots__more">
              {dotsAfter > 0 ? `+${dotsAfter}` : ""}
              {hasMore ? "…" : ""}
            </span>
          )}
        </div>
      )}
    </>
  );
}
