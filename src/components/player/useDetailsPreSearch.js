// ── Pre-search from a details page or Home's banner (Phase 4 speed-ups) ───────
// After PRESEARCH_DELAY_MS on a title's page (or Home), start finding the
// stream Play would play (preSearch.js). Leaving the page cancels it unless the player
// already has it. (Not when Play's target blinks out for a moment: a series
// reloads its season before the player opens. Another title's request, or a
// player opening on something else, replaces it.)

import { useEffect, useRef } from "react";
import { storage, STORAGE_KEYS } from "../../utils/storage";
import {
  requestPreSearch,
  cancelPreSearch,
  cancelPreSearchSoon,
  preSearchOn,
  PRESEARCH_DELAY_MS,
} from "./preSearch";

/**
 * @param o.runKey      the player's runKey for what Play starts, or null
 * @param o.ready       the page has what the targets need
 * @param o.playing     the player is open (nothing to start then)
 * @param o.getTargets / o.runtimeS / o.titleKey   as for the player
 * @param o.anime       HiAnime's resolver args (anime), see requestPreSearch
 * @param o.graceMs     leaving: keep it this long for whoever opens next
 *                      (Home → the details page / player); 0: cancel now
 */
export function useDetailsPreSearch(o) {
  const live = useRef(o);
  live.current = o;
  const { runKey, ready, graceMs = 0 } = o;
  useEffect(() => {
    if (!runKey || !ready) return;
    if (!preSearchOn("details")) return;
    if (storage.get(STORAGE_KEYS.PLAYER_BACKEND) === "web") return;
    const timer = setTimeout(() => {
      const c = live.current;
      if (c.playing || c.runKey !== runKey) return;
      asked.current = runKey;
      requestPreSearch({
        runKey,
        getTargets: c.getTargets,
        runtimeS: c.runtimeS,
        titleKey: c.titleKey,
        anime: c.anime || null,
        reason: c.reason || "details",
      });
    }, PRESEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [runKey, ready]);
  const asked = useRef(null);
  useEffect(
    () => () => {
      if (!asked.current) return;
      if (graceMs > 0) cancelPreSearchSoon(asked.current, graceMs);
      else cancelPreSearch(asked.current);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on leaving
    [],
  );
}
