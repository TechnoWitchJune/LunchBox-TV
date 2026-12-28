// ── Stream state for <Player> ─────────────────────────────────────────────────
// Which source is selected, sub/dub, async (HiAnime) URL resolution with
// auto-failover, and the m3u8/subtitle URLs the player session captured.
// Extracted from MoviePage/TVPage, which each carried a copy.

import { useState, useEffect, useRef, useCallback } from "react";
import {
  sourceIsAsync,
  getNextNonAsyncSource,
  NON_ANIME_DEFAULT_SOURCE,
} from "../../utils/api";
import {
  storage,
  STORAGE_KEYS,
  getFailoverSource,
  setFailoverSource,
  clearFailoverSource,
} from "../../utils/storage";

/**
 * @param {object}  opts
 * @param {boolean} opts.playing
 * @param {string}  opts.resetKey   identifies what is being played (title,
 *                                  episode). Changing it clears the stream.
 * @param {object|null} opts.resolve  async-source request, or null when there
 *   is nothing to resolve yet:
 *   { failoverBase, title, seasonNumber, episodeNumber, isMovie?, progressKey,
 *     errors: { localPlayerFailed, notFound, generic } }
 *   The failover cache key is `${failoverBase}_${dubMode}` (upstream format).
 */
export function usePlayerStream({ playing, resetKey, resolve }) {
  const [playerSource, setPlayerSource] = useState(
    () => storage.get(STORAGE_KEYS.PLAYER_SOURCE) || NON_ANIME_DEFAULT_SOURCE,
  );
  const [dubMode, setDubMode] = useState(
    () => storage.get(STORAGE_KEYS.HIANIME_DUB_MODE) || "sub",
  );
  const [m3u8Url, setM3u8Url] = useState(null);
  // A source picked by hand for what's playing now: the source chain
  // (useSourceChain) leaves it alone. Cleared when the title/episode changes.
  const [manualPick, setManualPick] = useState(false);
  const [interceptedSubs, setInterceptedSubs] = useState([]);
  const [resolvedPlayerUrl, setResolvedPlayerUrl] = useState(null);
  const [resolvingUrl, setResolvingUrl] = useState(false);
  const [resolveError, setResolveError] = useState(null);
  // Refs mirror the above so the resolve effect can guard without stale closures
  const resolvingUrlRef = useRef(false);
  const resolvedPlayerUrlRef = useRef(null);

  const isAsync = sourceIsAsync(playerSource);
  const failoverKey = resolve ? `${resolve.failoverBase}_${dubMode}` : null;

  const resetStream = useCallback(() => {
    setM3u8Url(null);
    setInterceptedSubs([]);
    resolvedPlayerUrlRef.current = null;
    setResolvedPlayerUrl(null);
    resolvingUrlRef.current = false;
    setResolvingUrl(false);
    setResolveError(null);
  }, []);

  /** Forget captured stream/subtitle URLs but keep the resolved player URL. */
  const clearCaptured = useCallback(() => {
    setM3u8Url(null);
    setInterceptedSubs([]);
  }, []);

  // Clear the stream whenever the title/episode, source or dub mode changes
  useEffect(() => {
    resetStream();
  }, [resetKey, playerSource, dubMode, resetStream]);
  useEffect(() => setManualPick(false), [resetKey]);

  /** Manual source choice: persisted, and wins over auto-failover. */
  const selectSource = useCallback(
    (id) => {
      setManualPick(true);
      if (id === playerSource) return;
      if (failoverKey) clearFailoverSource(failoverKey);
      setPlayerSource(id);
      storage.set(STORAGE_KEYS.PLAYER_SOURCE, id);
      resetStream();
    },
    [playerSource, failoverKey, resetStream],
  );

  const toggleDub = useCallback(() => {
    const next = dubMode === "sub" ? "dub" : "sub";
    setDubMode(next);
    storage.set(STORAGE_KEYS.HIANIME_DUB_MODE, next);
    resetStream();
  }, [dubMode, resetStream]);

  // ── Async (HiAnime) URL resolution via main-process IPC ────────────────
  const resolveRef = useRef(resolve);
  resolveRef.current = resolve;

  useEffect(() => {
    const req = resolveRef.current;
    if (!playing || !req) return;

    // Auto-failover: a previous attempt taught us the async source doesn't
    // have this title, so skip straight to the cached fallback source.
    if (isAsync) {
      const cached = getFailoverSource(failoverKey);
      if (cached && cached !== playerSource) {
        resetStream();
        setPlayerSource(cached);
        return;
      }
    }
    if (!isAsync) return;
    if (resolvedPlayerUrlRef.current || resolvingUrlRef.current) return;

    resolvingUrlRef.current = true;
    setResolvingUrl(true);
    setResolveError(null);
    const startTime = storage.get("dlTime_" + req.progressKey) || 0;
    let mounted = true;
    window.electron
      .resolveHiAnime({
        title: req.title,
        seasonNumber: req.seasonNumber,
        episodeNumber: req.episodeNumber,
        ...(req.isMovie ? { isMovie: true } : {}),
        translationType: dubMode,
      })
      .then((res) => {
        if (!mounted) return;
        if (res?.ok && res.url) {
          clearFailoverSource(failoverKey);
          if (res.isDirectMp4 !== undefined) {
            window.electron
              .setPlayerVideo({
                url: res.url,
                referer: res.referer || "https://hianime.at/",
                subtitle: res.subtitle || null,
                startTime,
              })
              .then((r) => {
                if (!mounted) return;
                resolvedPlayerUrlRef.current = r.playerUrl;
                setResolvedPlayerUrl(r.playerUrl);
                // Also expose the raw url so the download button can use it
                setM3u8Url(res.url);
              })
              .catch(() => {
                if (mounted) setResolveError(req.errors.localPlayerFailed);
              });
          } else {
            resolvedPlayerUrlRef.current = res.url;
            setResolvedPlayerUrl(res.url);
          }
        } else {
          // Not available there: switch to the next source automatically
          // and remember the choice for next time.
          const next = getNextNonAsyncSource(playerSource);
          if (next) {
            setFailoverSource(failoverKey, next);
            setM3u8Url(null);
            setInterceptedSubs([]);
            resolvedPlayerUrlRef.current = null;
            setResolvedPlayerUrl(null);
            setResolveError(null);
            setPlayerSource(next);
          } else {
            setResolveError(res?.error || req.errors.notFound);
          }
        }
      })
      .catch((e) => {
        if (mounted) setResolveError(e.message || req.errors.generic);
      })
      .finally(() => {
        if (mounted) {
          resolvingUrlRef.current = false;
          setResolvingUrl(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, [playing, playerSource, dubMode, failoverKey, isAsync, resetStream]);

  // ── URLs captured by the player session (index.js onBeforeRequest) ─────
  useEffect(() => {
    if (!window.electron) return;
    const handler = window.electron.onM3u8Found((url) => {
      setM3u8Url((prev) => (prev !== url ? url : prev));
    });
    return () => window.electron.offM3u8Found(handler);
  }, []);

  useEffect(() => {
    if (!window.electron) return;
    const handler = window.electron.onSubtitleFound(({ url, lang }) => {
      // Only keep VTT, deduplicate per language (latest wins)
      if (!url || !url.toLowerCase().includes(".vtt")) return;
      setInterceptedSubs((prev) => {
        const filtered = prev.filter((s) => s.lang !== lang);
        return [...filtered, { url, lang: lang || "unknown" }];
      });
    });
    return () => window.electron.offSubtitleFound(handler);
  }, []);

  return {
    playerSource,
    setPlayerSource, // raw setter for automatic switches (anime, movie-only)
    selectSource,
    manualPick,
    dubMode,
    toggleDub,
    isAsync,
    m3u8Url,
    interceptedSubs,
    resolvedPlayerUrl,
    resolvingUrl,
    resolveError,
    resetStream,
    clearCaptured,
  };
}
