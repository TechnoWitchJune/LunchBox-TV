// ── The pre-search's hidden pages (Phase 4 speed-ups) ────────────────────────
// Mounted once in the app. Runs the pre-search (preSearch.js) with the same
// stream finder as the player, one page at a time, in invisible muted
// webviews that stay put while the user moves between pages and the player.

import { useEffect, useSyncExternalStore } from "react";
import { CLEAN_USER_AGENT } from "../../utils/api";
import { useSession, playerPartitionFor } from "../../store/session";
import { useHarvest } from "./useHarvest";
import {
  getPreSearch,
  onPreSearch,
  cancelPreSearch,
  preSearchFound,
  preSearchGaveUp,
  preSearchActive,
} from "./preSearch";

const ONE_AT_A_TIME = [];

export default function PreSearchHost() {
  const job = useSyncExternalStore(onPreSearch, getPreSearch);
  const partition = playerPartitionFor(useSession((st) => st.activeProfileId));

  // Another profile: its streams and cookies aren't this one's.
  useEffect(() => () => cancelPreSearch(), [partition]);

  const runKey = job?.status === "finding" ? job.runKey : null;
  const harvest = useHarvest({
    runKey: runKey ? `pre:${runKey}` : null,
    targets: runKey ? job.targets : null,
    runtimeS: job?.runtimeS,
    partition,
    titleKey: job?.titleKey,
    maxHeight: 0,
    parallel: 1,
    extraAt: ONE_AT_A_TIME,
    queueOpen: !job?.claimed,
    onFound: (f) => preSearchFound(runKey, f),
    onGiveUp: () => preSearchGaveUp(runKey),
  });

  const ids = harvest.slots.map((s) => s.id);
  useEffect(() => {
    if (runKey) preSearchActive(runKey, ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- by value
  }, [runKey, ids.join()]);

  if (!harvest.slots.length) return null;
  return (
    <div className="presearch-pages" aria-hidden="true">
      {harvest.slots.map((s) => (
        <webview
          key={s.key}
          ref={harvest.bind(s.key)}
          data-presearch={s.id}
          src={s.url}
          partition={partition}
          useragent={s.cleanUa ? CLEAN_USER_AGENT : undefined}
          allowpopups="false"
          sandbox="allow-scripts allow-same-origin allow-forms"
          tabIndex={-1}
        />
      ))}
    </div>
  );
}
