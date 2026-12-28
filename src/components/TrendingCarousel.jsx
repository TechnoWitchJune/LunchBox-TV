import { useState, useEffect, useRef, useCallback, useMemo, memo } from "react";
import { useTranslation } from "react-i18next";
import { qaProps } from "./quickActions/triggers";
import { pressable } from "../utils/pressable";
import { ringActive } from "../utils/focusEngine";
import { imgUrl, isAnimeContent } from "../utils/api";
import { StarIcon, ChevronLeftIcon, ChevronRightIcon } from "./Icons";

const VISIBLE = 5;
const HALF = Math.floor(VISIBLE / 2);
const DOTS = 15;
// Ask for the next page this many items before the end of what's loaded.
const NEAR_END = 6;

// ── Helpers ───────────────────────────────────────────────────────────────────

// Compute visibility ratio of el inside scrollRoot (or viewport)
function visibilityRatio(el, scrollRoot) {
  const r = el.getBoundingClientRect();
  const rootTop = scrollRoot ? scrollRoot.getBoundingClientRect().top : 0;
  const rootHeight = scrollRoot
    ? scrollRoot.getBoundingClientRect().height
    : window.innerHeight;
  const visTop = Math.max(r.top, rootTop);
  const visBottom = Math.min(r.bottom, rootTop + rootHeight);
  const px = Math.max(0, visBottom - visTop);
  return r.height > 0 ? px / r.height : 0;
}

// ── Sub-components ────────────────────────────────────────────────────────────

const RatingBadge = memo(function RatingBadge({ cert, restricted }) {
  const { t } = useTranslation();
  if (!cert) return null;
  return (
    <span
      className={`carousel-rating-badge${restricted ? " carousel-rating-badge--restricted" : ""}`}
      title={
        restricted ? t("trending.ageRestricted") : t("trending.rated", { cert })
      }
    >
      {cert}
    </span>
  );
});

const CarouselSlot = memo(function CarouselSlot({
  item,
  offset,
  onSelect,
  onFocus,
  onOpen,
  animating,
  ageRating,
  restricted,
  isAnime,
  qa,
}) {
  // Hooks must run before the early return (rules-of-hooks): a slot whose
  // item becomes null would otherwise change the hook count and crash.
  // Controller A (focus engine "lbx:activate") opens the title on any slot;
  // a mouse click on a side slot still just spins it to the centre.
  const slotRef = useRef(null);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  useEffect(() => {
    const el = slotRef.current;
    if (!el) return;
    const open = (e) => {
      if (!onOpenRef.current) return;
      e.preventDefault();
      onOpenRef.current();
    };
    el.addEventListener("lbx:activate", open);
    return () => el.removeEventListener("lbx:activate", open);
  }, [item]);
  const rawDate = item?.release_date || item?.first_air_date;
  const isUnreleased = useMemo(() => {
    if (!rawDate) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return new Date(rawDate) > today;
  }, [rawDate]);

  const releaseLabel = useMemo(
    () =>
      rawDate
        ? new Date(rawDate).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "numeric",
          })
        : null,
    [rawDate],
  );

  if (!item) return null;
  const isCenter = offset === 0;
  const abs = Math.abs(offset);
  const title = item.title || item.name;
  const year = (item.release_date || item.first_air_date || "").slice(0, 4);
  const poster = imgUrl(item.poster_path, "w342");

  // Every card the same size, side by side (feedback.md): the row's five
  // fit its width (--carousel-step, global.css).
  const tx = `calc(${offset} * var(--carousel-step))`;

  return (
    <div
      className={`carousel-item${isCenter ? " carousel-item--active" : ""}${animating ? " carousel-item--animating" : ""}`}
      style={{
        "--carousel-tx": tx,
        transform: `translateX(${tx})`,
        zIndex: isCenter ? 10 : abs === 1 ? 6 : 2,
        cursor: "pointer",
        pointerEvents: "auto",
      }}
      ref={slotRef}
      {...pressable(isCenter ? onSelect : onFocus, { onKey: onOpen })}
      data-focus-default={isCenter || undefined}
      data-focus-key={`${item.media_type || (item.title ? "movie" : "tv")}_${item.id}`}
      data-qa={qa}
    >
      <div className="carousel-poster-wrap">
        {poster ? (
          <img
            src={poster}
            alt={title}
            className="carousel-poster"
            draggable={false}
            loading={abs > 1 ? "lazy" : "eager"}
          />
        ) : (
          <div className="carousel-poster carousel-poster--placeholder">
            <span>{title}</span>
          </div>
        )}

        {isUnreleased && (
          <div className="carousel-unreleased-overlay">
            <span className="carousel-unreleased-label">🔒 Coming Soon</span>
            {releaseLabel && (
              <span className="carousel-unreleased-date">{releaseLabel}</span>
            )}
          </div>
        )}

        {isCenter && item.vote_average > 0 && (
          <div className="carousel-score">
            <StarIcon size={10} />
            {item.vote_average.toFixed(1)}
          </div>
        )}
        {isCenter && (
          <div className="carousel-badge-wrap">
            <RatingBadge cert={ageRating} restricted={restricted} />
          </div>
        )}
        {isCenter && isAnime && (
          <div className="carousel-anime-badge">ANIME</div>
        )}
      </div>

      {item._progress > 0 && (
        <div className="card-progress carousel-progress">
          <div
            className="card-progress-fill"
            style={{ width: `${Math.min(item._progress, 100)}%` }}
          />
        </div>
      )}
      {isCenter && (
        <div className="carousel-info">
          <div className="carousel-info__title">{title}</div>
          {item._caption ? (
            <div className="carousel-info__meta">
              <span>{item._caption}</span>
            </div>
          ) : (
            <div className="carousel-info__meta">
              {year && <span>{year}</span>}
              {item.media_type && (
                <span className="carousel-info__type">
                  {item.media_type === "tv" ? "Series" : "Movie"}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

// ── Main component ────────────────────────────────────────────────────────────

// Rows don't move on their own (user request 2026-12-26): the carousel only
// advances when you page it. Set a period in ms to bring the idle cycle back.
const AUTO_CYCLE_MS = 0;

export default function TrendingCarousel({
  items,
  onSelect,
  title,
  titleHighlight,
  ratingsMap = {},
  // Endless rows: more pages exist; called when the user nears the end.
  hasMore = false,
  onNearEnd,
  surface = "home",
  // Extra header content, e.g. a "See all" link.
  headerExtra,
}) {
  const { t } = useTranslation();
  const count = items.length;
  const short = !hasMore && count < VISIBLE;
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  // Only the user's own navigation pages in more items; the idle auto-cycle
  // loops over what's loaded instead of fetching forever.
  const manualRef = useRef(false);
  const activeRef = useRef(0);
  const [active, setActive] = useState(0);
  const [direction, setDirection] = useState(1);
  const [animating, setAnimating] = useState(false);

  const intervalRef = useRef(null);
  const isFocusedRef = useRef(false);
  const focusInsideRef = useRef(false);
  const wheelThrottle = useRef(false);
  const touchStartX = useRef(null);
  const containerRef = useRef(null);
  const animTimeout = useRef(null);
  const sectionRef = useRef(null);

  // ── Navigation ─────────────────────────────────────────────────────────────

  const go = useCallback(
    (idx, { auto = false } = {}) => {
      if (count === 0) return;
      manualRef.current = !auto;
      // With more pages to come, stepping past the loaded end waits there
      // (the next page is already on its way) rather than wrapping to 0.
      const next =
        idx >= count && hasMoreRef.current && !auto
          ? count - 1
          : ((idx % count) + count) % count;
      const curr = activeRef.current;
      if (next === curr) return;
      const fwd = (next - curr + count) % count;
      setDirection(fwd <= count / 2 ? 1 : -1);
      setAnimating(true);
      clearTimeout(animTimeout.current);
      animTimeout.current = setTimeout(() => setAnimating(false), 420);
      activeRef.current = next;
      setActive(next);
    },
    [count],
  );

  const goNext = useCallback(() => go(activeRef.current + 1), [go]);
  const goPrev = useCallback(() => go(activeRef.current - 1), [go]);

  const startCycle = useCallback(() => {
    clearInterval(intervalRef.current);
    if (!AUTO_CYCLE_MS || focusInsideRef.current) return;
    intervalRef.current = setInterval(() => {
      // Nothing moves under the controller / keyboard ring: row memory
      // and Back restore point at tiles that must still be there.
      if (ringActive()) return;
      go(activeRef.current + 1, { auto: true });
    }, AUTO_CYCLE_MS);
  }, [go]);

  // resetInterval: always restarts cycle (used after manual interaction)
  const resetInterval = useCallback(() => startCycle(), [startCycle]);

  // A replaced (shorter) list must not leave the active index past its end.
  useEffect(() => {
    if (count > 0 && activeRef.current >= count) {
      activeRef.current = 0;
      setActive(0);
    }
  }, [count]);

  // ── Endless rows: load the next page as the user approaches the end ──────

  useEffect(() => {
    if (!hasMore || !onNearEnd || !manualRef.current) return;
    if (count - 1 - active < NEAR_END) onNearEnd();
  }, [active, count, hasMore, onNearEnd]);

  // ── Focus-aware auto-cycle ─────────────────────────────────────────────────
  // Only the carousel that is MOST visible in .main cycles automatically.

  useEffect(() => {
    if (!AUTO_CYCLE_MS || count <= 1) return;
    const sectionEl = sectionRef.current;
    if (!sectionEl) return;
    const scrollRoot = document.querySelector(".main");

    const updateFocus = () => {
      const allSections = document.querySelectorAll(".carousel-section");
      let bestEl = null;
      let bestRatio = -1;
      allSections.forEach((el) => {
        const r = visibilityRatio(el, scrollRoot);
        if (r > bestRatio) {
          bestRatio = r;
          bestEl = el;
        }
      });

      const should = bestEl === sectionEl && bestRatio > 0.1;
      if (should && !isFocusedRef.current) {
        isFocusedRef.current = true;
        startCycle();
      } else if (!should && isFocusedRef.current) {
        isFocusedRef.current = false;
        clearInterval(intervalRef.current);
      }
    };

    const scrollEl = scrollRoot || window;
    scrollEl.addEventListener("scroll", updateFocus, { passive: true });
    window.addEventListener("resize", updateFocus, { passive: true });

    // IntersectionObserver for out-of-view fast-path (stop immediately when hidden)
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) {
          isFocusedRef.current = false;
          clearInterval(intervalRef.current);
        } else {
          updateFocus();
        }
      },
      { root: scrollRoot, threshold: 0 },
    );
    observer.observe(sectionEl);

    // Initial check after first paint
    const id = requestAnimationFrame(updateFocus);

    return () => {
      scrollEl.removeEventListener("scroll", updateFocus);
      window.removeEventListener("resize", updateFocus);
      observer.disconnect();
      cancelAnimationFrame(id);
      clearInterval(intervalRef.current);
    };
  }, [count, startCycle]);

  // ── Wheel ──────────────────────────────────────────────────────────────────

  const handleWheel = useCallback(
    (e) => {
      // Only capture the event when the gesture is horizontal.
      const isHorizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!isHorizontal) return;

      e.preventDefault();
      if (wheelThrottle.current) return;
      wheelThrottle.current = true;
      setTimeout(() => {
        wheelThrottle.current = false;
      }, 600);
      if (e.deltaX > 0) {
        goNext();
      } else {
        goPrev();
      }
      resetInterval();
    },
    [goNext, goPrev, resetInterval],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [handleWheel]);

  // ── Touch ──────────────────────────────────────────────────────────────────

  const onTouchStart = useCallback((e) => {
    touchStartX.current = e.touches[0].clientX;
  }, []);
  const onTouchEnd = useCallback(
    (e) => {
      if (touchStartX.current === null) return;
      const dx = e.changedTouches[0].clientX - touchStartX.current;
      touchStartX.current = null;
      if (Math.abs(dx) < 40) return;
      dx < 0 ? goNext() : goPrev();
      resetInterval();
    },
    [goNext, goPrev, resetInterval],
  );

  const handlePrev = useCallback(() => {
    goPrev();
    resetInterval();
  }, [goPrev, resetInterval]);
  const handleNext = useCallback(() => {
    goNext();
    resetInterval();
  }, [goNext, resetInterval]);
  const handleDot = useCallback(
    (i) => {
      go(i);
      resetInterval();
    },
    [go, resetInterval],
  );

  // ── Slot & rating data ─────────────────────────────────────────────────────

  // Stable slot array — only rebuilt when active or count changes
  const slots = useMemo(
    () =>
      Array.from({ length: VISIBLE }, (_, i) => {
        const offset = i - HALF;
        // Nothing to the right of the last loaded item while more is coming
        // (wrapping would show the first items as if they came next).
        if (hasMore && active + offset >= count) return { offset, idx: -1 };
        // A short, finished list (Continue Watching with 2 titles) shows
        // each title once: the slots past either end stay empty rather
        // than repeating it.
        if (short && (active + offset < 0 || active + offset >= count))
          return { offset, idx: -1 };
        const idx = (((active + offset) % count) + count) % count;
        return { offset, idx };
      }),
    [active, count, hasMore, short],
  );

  // Stable per-slot onSelect/onFocus handlers — keyed by offset so memo works
  const slotHandlers = useMemo(() => {
    const handlers = {};
    for (let i = 0; i < VISIBLE; i++) {
      const offset = i - HALF;
      const idx = (((active + offset) % count) + count) % count;
      if (offset === 0) {
        handlers[offset] = {
          onSelect: () => onSelect(items[idx]),
          onFocus: null,
          onOpen: () => onSelect(items[idx]),
        };
      } else {
        const captured = idx;
        handlers[offset] = {
          onSelect: null,
          onFocus: () => {
            go(captured);
            resetInterval();
          },
          onOpen: () => onSelect(items[captured]),
        };
      }
    }
    return handlers;
  }, [active, count, items, onSelect, go, resetInterval]);

  const activeItem = items[active];
  const activeType = activeItem?.media_type === "tv" ? "tv" : "movie";
  const activeRatingKey = activeItem ? `${activeType}_${activeItem.id}` : null;
  const activeRating = activeRatingKey ? ratingsMap[activeRatingKey] || {} : {};

  // Long rows show a window of dots that follows the active item.
  const dotCount = Math.min(count, DOTS);
  const dotStart = Math.max(
    0,
    Math.min(active - Math.floor(DOTS / 2), count - DOTS),
  );
  const dotsAfter = count - dotStart - dotCount;

  if (!items || count === 0) return null;

  return (
    <div className="carousel-section" ref={sectionRef}>
      <div className="section-title">
        {titleHighlight ? (
          <>
            {title}&nbsp;
            <span style={{ color: "var(--accent)" }}>{titleHighlight}</span>
          </>
        ) : (
          title
        )}
        {headerExtra}
      </div>

      <div
        className="carousel-wrapper"
        ref={containerRef}
        data-focus-clip
        onFocus={() => {
          // The controller ring (or keyboard) is on a tile: hold still.
          focusInsideRef.current = true;
          clearInterval(intervalRef.current);
        }}
        onBlur={(e) => {
          if (e.currentTarget.contains(e.relatedTarget)) return;
          focusInsideRef.current = false;
          if (isFocusedRef.current) startCycle();
        }}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <button
          className="carousel-btn carousel-btn--left"
          data-focus-end="prev"
          onClick={handlePrev}
          aria-label={t("trending.previous")}
        >
          <ChevronLeftIcon size={22} />
        </button>

        <div
          className={`carousel-track${animating ? ` carousel-track--dir-${direction > 0 ? "fwd" : "bwd"}` : ""}`}
        >
          {slots.map(({ offset, idx }) => {
            const isCenter = offset === 0;
            const ratingData = isCenter ? activeRating : {};
            const h = slotHandlers[offset];
            return (
              <CarouselSlot
                key={offset}
                item={idx < 0 ? null : items[idx]}
                offset={offset}
                onSelect={h.onSelect}
                onFocus={h.onFocus}
                onOpen={h.onOpen}
                animating={animating}
                ageRating={isCenter ? ratingData.cert : null}
                restricted={isCenter ? ratingData.restricted : false}
                isAnime={
                  isCenter && idx >= 0 ? isAnimeContent(items[idx]) : false
                }
                qa={
                  idx < 0
                    ? undefined
                    : qaProps(items[idx], surface, {
                        restricted:
                          !!ratingsMap[
                            `${items[idx].media_type === "tv" ? "tv" : "movie"}_${items[idx].id}`
                          ]?.restricted,
                      })["data-qa"]
                }
              />
            );
          })}
        </div>

        <button
          className="carousel-btn carousel-btn--right"
          data-focus-end="next"
          onClick={handleNext}
          aria-label={t("trending.next")}
        >
          <ChevronRightIcon size={22} />
        </button>
      </div>

      {/* Mouse affordances: the pad pages with left/right on the tiles. */}
      <div className="carousel-dots" data-gamepad-ignore>
        {dotStart > 0 && (
          <span className="carousel-dots__more">{dotStart}+</span>
        )}
        {Array.from({ length: dotCount }, (_, k) => {
          const i = dotStart + k;
          return (
            <button
              key={`dot-${i}`}
              className={`carousel-dot${active === i ? " carousel-dot--active" : ""}`}
              onClick={() => handleDot(i)}
              aria-label={t("trending.goTo", { number: i + 1 })}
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
    </div>
  );
}
