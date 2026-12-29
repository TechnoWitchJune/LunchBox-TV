// ── Source chain for <Player> (Phase 3 WP1, design §7.4) ─────────────────────
// When the source doesn't play what you picked, try the next one by itself.
// The rules are pure (utils/sourceChain.js); this samples the webview once a
// second through the main process (every frame, cross-origin included) and
// switches sources with the stream's raw setter. There's no picking a source
// by hand (Phase 4). The source that plays counts as a success on the show's
// remembered-sources board (utils/sourceCache.js), whose best is tried first
// next time; our player's handoff (the page that played when it gave up)
// goes first instead.

import { useCallback, useEffect, useRef, useState } from "react";
import { chainOrder, judge, newAttempt } from "../../utils/sourceChain";
import {
  bestSource,
  boardKeyFor,
  recordResults,
  takeEmbedHandoff,
} from "../../utils/sourceCache";

const SAMPLE_MS = 1000;
// A sample that takes longer counts as "nothing found", so the clock (and
// the move to the next source) never waits on a page that doesn't answer.
const SAMPLE_TIMEOUT_MS = 2000;
const withTimeout = (p) =>
  Promise.race([
    Promise.resolve(p).catch(() => null),
    new Promise((r) => setTimeout(() => r(null), SAMPLE_TIMEOUT_MS)),
  ]);

/**
 * @param opts.webviewRef  the player <webview>
 * @param opts.stream      usePlayerStream's result
 * @param opts.sources     the source list for this title type
 * @param opts.chainKey    what's playing (title + episode); null = off
 * @param opts.titleKey    the title (series-level), for the remembered winner
 * @param opts.isAnime
 * @param opts.paused      true while popped out (the main webview is blank)
 * @returns { status: "off"|"trying"|"playing"|"exhausted", source, index,
 *            total, retry() }
 */
export function useSourceChain({
  webviewRef,
  stream,
  sources,
  chainKey,
  titleKey,
  isAnime = false,
  paused = false,
}) {
  const { playerSource, setPlayerSource, m3u8Url } = stream;
  const boardKey = boardKeyFor(titleKey, isAnime && stream.dubMode === "dub");
  const [state, setState] = useState({ status: "off", order: [], index: 0 });
  const attempt = useRef(null);
  const nudging = useRef(false);
  // The source whose page failed to load (did-fail-load on the main frame).
  const loadFailedFor = useRef(null);
  const watched = useRef(null);
  const live = useRef({});
  live.current = { playerSource, m3u8Url, state };

  const start = useCallback(() => {
    if (!chainKey) return;
    const remembered =
      (titleKey && takeEmbedHandoff(titleKey)) ||
      bestSource(
        boardKey,
        sources.map((s) => s.id),
      );
    const order = chainOrder(sources, {
      start: remembered || live.current.playerSource,
      isAnime,
    });
    if (!order.length) return;
    attempt.current = newAttempt(Date.now());
    setState({ status: "trying", order, index: 0 });
    if (order[0] !== live.current.playerSource) setPlayerSource(order[0]);
  }, [chainKey, titleKey, boardKey, sources, isAnime, setPlayerSource]);

  // A new title / episode starts a new chain.
  useEffect(() => {
    start();
  }, [start]);

  // Every source switch (ours or the HiAnime failover's) starts its clock.
  useEffect(() => {
    attempt.current = newAttempt(Date.now());
    loadFailedFor.current = null;
  }, [playerSource]);

  // The page didn't load at all (DNS failure, refused, offline…). Listen
  // from the moment the webview exists (checked after every render): a
  // refused connection fails in milliseconds, before the first sample.
  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv || watched.current === wv) return;
    watched.current = wv;
    wv.addEventListener("did-fail-load", (e) => {
      // -3 is an aborted load (we switched source), not a failure.
      if (!e.isMainFrame || e.errorCode === -3) return;
      // Only the page we're on now; a late event from the previous
      // source's aborted load must not fail this one.
      const host = (u) => {
        try {
          return new URL(u).host;
        } catch {
          return "";
        }
      };
      if (host(e.validatedURL) !== host(wv.getAttribute("src"))) return;
      loadFailedFor.current = live.current.playerSource;
    });
  });

  const advance = useCallback(() => {
    const { state: s } = live.current;
    const next = s.index + 1;
    if (next >= s.order.length) {
      setState({ ...s, status: "exhausted" });
      return;
    }
    attempt.current = newAttempt(Date.now());
    setState({ ...s, index: next });
    setPlayerSource(s.order[next]);
  }, [setPlayerSource]);

  useEffect(() => {
    if (state.status !== "trying" || paused) return;
    const timer = setInterval(async () => {
      const wv = webviewRef.current;
      const a = attempt.current;
      if (!wv || !a || nudging.current) return;
      const loadFailed = loadFailedFor.current === live.current.playerSource;
      let video = null;
      try {
        video = await withTimeout(
          window.electron?.playerVideoState?.(wv.getWebContentsId()),
        );
      } catch {}
      const { verdict, attempt: nextAttempt } = judge(
        a,
        { stream: !!live.current.m3u8Url, video, loadFailed },
        Date.now(),
      );
      if (attempt.current !== a) return; // switched meanwhile
      attempt.current = nextAttempt;
      if (verdict === "playing") {
        const id = live.current.playerSource;
        if (boardKey) recordResults(boardKey, [{ id, ok: true }]);
        setState((s) => ({ ...s, status: "playing" }));
      } else if (verdict === "failed") {
        advance();
      } else if (verdict === "nudge") {
        nudging.current = true;
        try {
          await withTimeout(
            window.electron?.playerVideoState?.(wv.getWebContentsId(), {
              nudge: true,
            }),
          );
        } catch {}
        nudging.current = false;
      }
    }, SAMPLE_MS);
    return () => clearInterval(timer);
  }, [state.status, paused, webviewRef, boardKey, advance]);

  return {
    status: state.status,
    source: state.order[state.index] ?? playerSource,
    index: state.index,
    total: state.order.length,
    retry: start,
  };
}
