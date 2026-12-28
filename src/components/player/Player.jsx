// ── <Player> ──────────────────────────────────────────────────────────────────
// One player surface for movies and episodes (design §7.1).
//
// Phase 4: everything plays in mpv first (<MpvStage>: find a stream in hidden
// source pages, play it through the relay in mpv + uosc). When no stream
// turns up in time, the embed player below takes over, starting with the
// best page the search saw (`EmbedPlayer`: the source's own page in a
// <webview>, with the source chain, then Tier 5 sites).
//
// Mount it only while playing; unmounting stops playback. Page-specific
// extras for the embed player (TV autoplay overlay, AniSkip prompt) are
// passed as children; mpv gets the same as data (`upNext`, `skip`).
// Pages that need the guest directly can pass their own `webviewRef`.

import { useState, useEffect, useRef } from "react";
import { useSession, playerPartitionFor } from "../../store/session";
import { useTranslation } from "react-i18next";
import {
  PLAYER_SOURCES,
  sourceSupportsProgress,
  sourceSkipsResetGuard,
  sourceProgressViaFrames,
  NEEDS_INTERCEPT,
  CLEAN_USER_AGENT,
  sourceUsesCleanUa,
} from "../../utils/api";
import { storage, STORAGE_KEYS, setFailoverSource } from "../../utils/storage";
import {
  GAMEPAD_PLAYER_SCRIPT,
  gamepadPollJs,
  GAMEPAD_CLEANUP_JS,
} from "../../utils/playerGamepadScript";
import { setPlayerGamepadActive } from "../../utils/gamepadPlayerState";
import { ShieldBlockIcon, PopOutIcon, DownloadIcon } from "../Icons";
import HiAnimeLoader from "../HiAnimeLoader";
import {
  PROBE_VIDEO_JS,
  seekToJs,
  evaluateProgressSample,
  initialProgressState,
  resumeTarget,
} from "./progress";
import { useSourceChain } from "./useSourceChain";
import MpvStage from "./MpvStage";
import SitePadCursor from "./SitePadCursor";
import { rankSites, siteUrl, siteHost, tier5Headings } from "../../utils/tier5";

const overlayStyle = (zIndex, background) => ({
  position: "absolute",
  inset: 0,
  zIndex,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  background,
  borderRadius: "inherit",
});

// Embeds take a moment to create their <video>; then sample every 5s.
const PROGRESS_START_DELAY_MS = 3000;
const PROGRESS_SAVE_INTERVAL_MS = 5000;

function useGamepadEnabled() {
  const read = () => storage.get(STORAGE_KEYS.GAMEPAD_ENABLED) !== false; // default on
  const [enabled, setEnabled] = useState(read);
  useEffect(() => {
    const handler = () => setEnabled(read());
    window.addEventListener("streambert:gamepad-settings-changed", handler);
    return () =>
      window.removeEventListener(
        "streambert:gamepad-settings-changed",
        handler,
      );
  }, []);
  return enabled;
}

/**
 * @param {object} props
 * @param {ReturnType<import("./usePlayerStream").usePlayerStream>} props.stream
 * @param {string|null} props.directUrl   embed URL for non-async sources
 * @param {string} props.streamKey        changes when title/episode/source changes
 * @param {{id, error, idLabel}} props.srcId  from useSourceId
 * @param {string} props.title            pop-out window title
 * @param {"movie"|"episode"} props.loaderWhat
 * @param {string} props.resolveErrorTitle
 * @param {Array}  props.sources          entries offered in the source menu
 * @param {boolean} props.showDubToggle
 * @param {number} props.blockedCount
 * @param {() => void} props.onShowBlocked
 * @param {object|null} props.download    existing download entry for this media
 * @param {() => void} props.onDownload   open the download dialog
 * @param {(id) => void} props.onGoToDownload
 * @param {() => void} props.onExit       controller "leave player" (B)
 * @param {string|null} props.progressKey
 * @param {string} [props.progressResetKey]  re-arms the auto-mark guard
 * @param {(key, pct, {seconds, duration}) => void} props.onSaveProgress
 * @param {number} [props.resumeAt]       saved position (s) to resume from
 * @param {(key) => void} props.onMarkWatched
 * @param {number} props.watchedThreshold seconds before the end = watched
 * @param {number} [props.tickMs]         sample interval (progress still saved every 5s)
 * @param {(result) => void} [props.onSample]  every sample, before saving
 * @param {({remaining, duration}) => void} [props.onProgressSaved]
 * @param {React.RefObject} [props.webviewRef]
 * @param {string|null} [props.chainKey]  what's playing (title + episode):
 *   turns on the source chain (useSourceChain); null = off
 * @param {string|null} [props.titleKey]  series-level key for the chain's
 *   remembered winner
 * @param {boolean} [props.isAnime]
 * @param {object|null} [props.tier5Media]  { type, tmdbId, seasonId?,
 *   episodeId? } for "Watch on ⟨site⟩" when no source plays (Tier 5)
 */
function EmbedPlayer({
  stream,
  directUrl,
  streamKey,
  srcId,
  title,
  loaderWhat,
  resolveErrorTitle,
  sources = PLAYER_SOURCES,
  showDubToggle,
  blockedCount,
  onShowBlocked,
  download,
  onDownload,
  onGoToDownload,
  onExit,
  progressKey,
  progressResetKey,
  onSaveProgress,
  resumeAt = 0,
  onMarkWatched,
  watchedThreshold,
  tickMs = PROGRESS_SAVE_INTERVAL_MS,
  onSample,
  onProgressSaved,
  webviewRef: externalWebviewRef,
  chainKey = null,
  titleKey = null,
  isAnime = false,
  tier5Media = null,
  children,
}) {
  const { t } = useTranslation();
  const ownWebviewRef = useRef(null);
  const webviewRef = externalWebviewRef ?? ownWebviewRef;

  const {
    playerSource,
    isAsync,
    dubMode,
    resolvedPlayerUrl,
    resolvingUrl,
    resolveError,
    m3u8Url,
  } = stream;
  const supportsProgress = sourceSupportsProgress(playerSource);
  const progressViaFrames = sourceProgressViaFrames(playerSource);
  const cleanUa = sourceUsesCleanUa(playerSource);
  const sourceLabel = PLAYER_SOURCES.find((s) => s.id === playerSource)?.label;

  const [loading, setLoading] = useState(true);
  // Per-profile partition (§8.2): cookies/logins on sources stay per profile.
  const partition = playerPartitionFor(useSession((st) => st.activeProfileId));
  const [fullscreen, setFullscreen] = useState(false);
  // Play opens the player filling the app window (user request 2026-12-27:
  // on the page it starts below the fold, out of the controller's reach).
  // "Exit full screen" puts it back on the page.
  const [filled, setFilled] = useState(true);
  useEffect(() => {
    const root = document.documentElement;
    if (filled) root.setAttribute("data-player-filled", "1");
    else root.removeAttribute("data-player-filled");
    return () => root.removeAttribute("data-player-filled");
  }, [filled]);
  // pipOpen: the main webview shows about:blank, the pop-out has the stream
  const [pipOpen, setPipOpen] = useState(false);
  // Tier 5: an FMHY site open in the player ({ entry, url }), or null
  const [site, setSite] = useState(null);
  // Source chain: try the next source when this one doesn't play (§7.4).
  const chain = useSourceChain({
    webviewRef,
    stream,
    sources,
    chainKey,
    titleKey,
    isAnime,
    paused: pipOpen,
  });
  const chainLabel = (id) =>
    PLAYER_SOURCES.find((s) => s.id === id)?.label ?? id;
  const pipWebContentsIdRef = useRef(null);

  // Latest callbacks, read from intervals without restarting them
  const cb = useRef({});
  cb.current = {
    resumeAt,
    onSaveProgress,
    onMarkWatched,
    onSample,
    onProgressSaved,
    onExit,
  };

  // ── Loading overlay: blank instantly on every title/source switch ──────
  useEffect(() => {
    setLoading(true);
  }, [streamKey]);

  // A resolved IMDb/Kinopoisk id swaps in the real URL: show the loader again
  useEffect(() => {
    if (srcId.id) setLoading(true);
  }, [srcId.id]);

  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv) return;
    const done = () => setLoading(false);
    wv.addEventListener("did-finish-load", done);
    wv.addEventListener("did-fail-load", done);
    return () => {
      wv.removeEventListener("did-finish-load", done);
      wv.removeEventListener("did-fail-load", done);
    };
    // playerSource: the webview is remounted when the UA mode changes
  }, [playerSource, streamKey, webviewRef]);

  // ── Teardown ───────────────────────────────────────────────────────────
  // Removing the <webview> destroys its guest, which unloads the page. Don't
  // navigate it to about:blank here: the element is already detaching, so the
  // load is aborted (ERR_FAILED) and only produces a console error. The guest
  // must NOT be destroyed manually either — see index.js.
  useEffect(() => {
    return () => window.electron?.playerStopped?.();
  }, []);

  // ── Controller: inject the in-guest gamepad loop, poll for B = exit ────
  const gamepadEnabled = useGamepadEnabled();
  useEffect(() => {
    setPlayerGamepadActive(gamepadEnabled);
    return () => setPlayerGamepadActive(false);
  }, [gamepadEnabled]);

  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv || !gamepadEnabled || site) return;
    // Is the app window focused (the page, or the player inside it)? The
    // guest's pad loop only listens while it is (not while you're in a game).
    const appFocused = () =>
      document.visibilityState !== "hidden" &&
      (document.hasFocus() || document.activeElement === wv);
    const inject = () => {
      wv.executeJavaScript(GAMEPAD_PLAYER_SCRIPT)
        .then(() => wv.executeJavaScript(gamepadPollJs(appFocused())))
        .catch(() => {});
    };
    wv.addEventListener("dom-ready", inject);
    try {
      inject();
    } catch {}
    const exitPoll = setInterval(async () => {
      try {
        const { exit, queue } =
          (await wv.executeJavaScript(gamepadPollJs(appFocused()))) || {};
        if (exit) {
          cb.current.onExit?.();
          return;
        }
        // Actions the guest couldn't do (its video is in a nested frame).
        if (queue?.length && window.electron?.videoControl) {
          const id = wv.getWebContentsId();
          for (const action of queue.slice(0, 8))
            await window.electron.videoControl(id, action);
        }
      } catch {}
    }, 120); // also the latency of a nested player's pad actions
    return () => {
      wv.removeEventListener("dom-ready", inject);
      clearInterval(exitPoll);
      try {
        wv.executeJavaScript(GAMEPAD_CLEANUP_JS);
      } catch {}
    };
    // playerSource: the webview is remounted when the UA mode changes
  }, [gamepadEnabled, playerSource, webviewRef, site]);

  // ── Fullscreen: keep the native Fullscreen API from taking the whole app
  // (vidsrc / 2embed). Other sources do fullscreen via CSS internally.
  useEffect(() => {
    if (!NEEDS_INTERCEPT.includes(playerSource)) return;
    const enterH = window.electron?.onWebviewEnterFullscreen?.(() => {
      // requestFullscreen() is rejected when Electron is already in
      // fullscreen -> use a CSS overlay instead
      setFullscreen(true);
      document.documentElement.setAttribute("data-player-fullscreen", "1");
    });
    const leaveH = window.electron?.onWebviewLeaveFullscreen?.(() => {
      setFullscreen(false);
      document.documentElement.removeAttribute("data-player-fullscreen");
      if (document.fullscreenElement) document.exitFullscreen?.();
    });
    return () => {
      if (enterH) window.electron?.offWebviewEnterFullscreen?.(enterH);
      if (leaveH) window.electron?.offWebviewLeaveFullscreen?.(leaveH);
      document.documentElement.removeAttribute("data-player-fullscreen");
    };
  }, [playerSource]);

  // ── Pop-out: only one stream active at a time ──────────────────────────
  useEffect(() => {
    const openH = window.electron?.onPipOpened?.(async () => {
      setPipOpen(true);
      pipWebContentsIdRef.current =
        (await window.electron.getPipWebContentsId?.()) ?? null;
    });
    const closeH = window.electron?.onPipClosed?.(() => {
      pipWebContentsIdRef.current = null;
      setPipOpen(false);
    });
    return () => {
      if (openH) window.electron?.offPipOpened?.(openH);
      if (closeH) window.electron?.offPipClosed?.(closeH);
    };
  }, []);

  // ── Progress ───────────────────────────────────────────────────────────
  const progressState = useRef(initialProgressState());
  useEffect(() => {
    progressState.current = initialProgressState();
  }, [progressKey, progressResetKey]);

  useEffect(() => {
    if (!progressKey || !supportsProgress) return;
    const skipResetGuard = sourceSkipsResetGuard(playerSource);
    const savesEvery = Math.max(
      1,
      Math.round(PROGRESS_SAVE_INTERVAL_MS / tickMs),
    );
    let tickCount = 0;
    let interval = null;
    // Resume once per (title, source): a source switch starts a new embed at 0.
    let resumeChecked = false;

    const seek = (wv, seconds) => {
      const wcId =
        pipWebContentsIdRef.current ??
        (progressViaFrames ? wv.getWebContentsId() : null);
      if (wcId != null && window.electron?.seekVideo)
        return window.electron.seekVideo(wcId, seconds);
      return wv.executeJavaScript(seekToJs(seconds));
    };

    const probe = async (wv) => {
      // While popped out, the main webview is about:blank: ask the pop-out.
      if (
        pipWebContentsIdRef.current != null &&
        window.electron?.queryVideoProgress
      )
        return window.electron.queryVideoProgress(pipWebContentsIdRef.current);
      // Video in a nested cross-origin iframe: main process walks the frames.
      if (progressViaFrames && window.electron?.queryVideoProgress)
        return window.electron.queryVideoProgress(wv.getWebContentsId());
      return wv.executeJavaScript(PROBE_VIDEO_JS);
    };

    const timer = setTimeout(() => {
      interval = setInterval(async () => {
        try {
          const wv = webviewRef.current;
          if (!wv) return;
          const result = await probe(wv);
          await cb.current.onSample?.(result);

          if (!resumeChecked && result?.duration > 0) {
            resumeChecked = true;
            const target = resumeTarget(result, cb.current.resumeAt, {
              watchedThreshold,
            });
            if (target != null) {
              try {
                await seek(wv, target);
                // Don't let the reset guard "correct" the jump forward.
                progressState.current.lastKnownTime = target;
              } catch {}
              return;
            }
          }

          tickCount++;
          if (tickCount % savesEvery !== 0) return;

          const r = evaluateProgressSample(result, progressState.current, {
            now: Date.now(),
            skipResetGuard,
            watchedThreshold,
          });
          if (r.kind === "seekBack") {
            try {
              await seek(wv, r.seekTo);
            } catch {}
            return;
          }
          if (r.kind !== "save") return;
          // Credits after the auto-mark: not a position worth keeping.
          if (!r.finished) {
            cb.current.onSaveProgress(progressKey, r.pct, {
              seconds: r.seconds,
              duration: result.duration,
            });
            // Seconds too, so Downloads can show the resume position
            storage.set("dlTime_" + progressKey, r.seconds);
          }
          if (r.markWatched) cb.current.onMarkWatched?.(progressKey);
          cb.current.onProgressSaved?.({
            remaining: r.remaining,
            duration: result.duration,
          });
        } catch {}
      }, tickMs);
    }, PROGRESS_START_DELAY_MS);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [
    progressKey,
    supportsProgress,
    playerSource,
    progressViaFrames,
    watchedThreshold,
    tickMs,
    webviewRef,
  ]);

  // A source page on FMHY's unsafe list is blocked in the main process; say
  // so (the chain, if on, also moves on: the load fails).
  const [unsafeBlock, setUnsafeBlock] = useState(null);
  const currentUrl = isAsync ? resolvedPlayerUrl : directUrl;
  useEffect(() => setUnsafeBlock(null), [currentUrl]);
  // Another source or title leaves the site.
  useEffect(() => setSite(null), [currentUrl]);

  // Tier 5 candidates, read from the FMHY registry once nothing played.
  const [sites, setSites] = useState(null);
  // Tier 5 opens arbitrary websites: not on kid profiles.
  const isKid = useSession((st) => !!st.profile?.is_kid);
  const exhausted = chain.status === "exhausted" && !isKid;
  useEffect(() => {
    if (!exhausted || !window.electron?.registry) return;
    let live = true;
    (async () => {
      const byHeading = {};
      for (const h of tier5Headings({ isAnime }))
        byHeading[h] = (await window.electron.registry.entries(h)) || [];
      // Check the best 20 are up (parallel, a few seconds, cached), then
      // offer the best 6 that are.
      const top = rankSites(byHeading, { isAnime, limit: 20 });
      const health =
        (await window.electron.registry.health?.(top.map((e) => e.id))) || {};
      if (live) setSites(rankSites(byHeading, { isAnime, health, limit: 6 }));
    })().catch(() => live && setSites([]));
    return () => {
      live = false;
    };
  }, [exhausted, isAnime]);
  const openSite = (entry) =>
    setSite({ entry, url: siteUrl(entry, tier5Media) });
  useEffect(() => {
    const h = window.electron?.onPlayerUnsafeBlocked?.((d) => {
      if (d?.mainFrame) setUnsafeBlock(d);
    });
    return () => h && window.electron.offPlayerUnsafeBlocked(h);
  }, []);

  // ── Render ─────────────────────────────────────────────────────────────
  const activeUrl = isAsync ? resolvedPlayerUrl : directUrl;
  const awaitingUrl = isAsync && !resolvedPlayerUrl;

  return (
    <div
      className={`player-wrap${fullscreen ? " player-wrap--fullscreen" : filled ? " player-wrap--filled" : ""}`}
    >
      {/* Source-loading overlay, shown instantly on every switch */}
      {loading && !resolveError && (
        <div
          style={{ ...overlayStyle(10, "rgba(0,0,0,0.92)"), gap: "0.875rem" }}
        >
          {isAsync ? (
            <HiAnimeLoader
              what={loaderWhat}
              playerStarting={!resolvingUrl && !!resolvedPlayerUrl}
            />
          ) : (
            <>
              <div className="spinner" />
              <span style={{ fontSize: "0.875rem", color: "var(--text2)" }}>
                {t("player.loadingSource", {
                  source: sourceLabel ?? t("player.sourceFallback"),
                })}
              </span>
            </>
          )}
        </div>
      )}

      {/* Source chain: which source it's trying (it moves on by itself) */}
      {chain.status === "trying" && !pipOpen && (
        <div className="player-chain" role="status" data-chain="trying">
          <span>
            {t("player.chain.trying", {
              source: chainLabel(chain.source),
              n: chain.index + 1,
              total: chain.total,
            })}
          </span>
        </div>
      )}
      {chain.status === "exhausted" && !pipOpen && !site && (
        <div
          className="player-chain-none"
          data-chain="exhausted"
          style={{ ...overlayStyle(12, "rgba(0,0,0,0.88)"), gap: "0.625rem" }}
        >
          <span style={{ fontSize: "1rem", color: "var(--text)" }}>
            {t("player.chain.exhausted")}
          </span>
          <span style={{ fontSize: "0.8125rem", color: "var(--text3)" }}>
            {t("player.chain.exhaustedHint")}
          </span>
          <button
            type="button"
            className="player-overlay-btn"
            data-chain-retry
            onClick={chain.retry}
          >
            {t("player.chain.retry")}
          </button>
          {sites?.length > 0 && (
            <div className="player-sites" data-tier5>
              <span style={{ fontSize: "0.8125rem", color: "var(--text2)" }}>
                {t("player.sites.title")}
              </span>
              <div className="player-sites__list">
                {sites.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    className="player-overlay-btn player-sites__item"
                    data-tier5-site={e.id}
                    onClick={() => openSite(e)}
                  >
                    {e.tier === 2 ? "🌟 " : e.tier === 1 ? "⭐ " : ""}
                    {e.name}
                  </button>
                ))}
              </div>
              <span style={{ fontSize: "0.75rem", color: "var(--text3)" }}>
                {t("player.sites.hint")}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Tier 5: a website in the player, driven with a pad cursor */}
      {site && !pipOpen && (
        <>
          <div className="player-site-bar" data-site-mode={siteHost(site.url)}>
            <span>{t("player.sites.on", { site: siteHost(site.url) })}</span>
            <span className="player-site-bar__keys">
              {t("player.sites.keys")}
            </span>
            <button
              type="button"
              className="player-overlay-btn"
              data-site-exit
              onClick={() => setSite(null)}
            >
              {t("player.sites.exit")}
            </button>
          </div>
          {gamepadEnabled && (
            <SitePadCursor
              webviewRef={webviewRef}
              onExit={() => setSite(null)}
            />
          )}
        </>
      )}

      {/* Blocked: the source is on FMHY's unsafe list */}
      {unsafeBlock && chain.status !== "trying" && !pipOpen && (
        <div
          className="player-unsafe"
          data-unsafe-block={unsafeBlock.domain}
          role="alert"
          style={{ ...overlayStyle(13, "rgba(0,0,0,0.97)"), gap: "0.625rem" }}
        >
          <span style={{ fontSize: "1rem", color: "var(--text)" }}>
            {t("player.unsafe.title", { site: unsafeBlock.domain })}
          </span>
          {unsafeBlock.reason && (
            <span
              style={{
                fontSize: "0.8125rem",
                color: "var(--text3)",
                maxWidth: "36rem",
                textAlign: "center",
              }}
            >
              {t("player.unsafe.reason", { reason: unsafeBlock.reason })}
            </span>
          )}
          <span style={{ fontSize: "0.8125rem", color: "var(--text3)" }}>
            {t("player.unsafe.hint")}
          </span>
        </div>
      )}

      {/* Async source lookup failed */}
      {isAsync && resolveError && !resolvingUrl && (
        <div
          style={{ ...overlayStyle(10, "rgba(0,0,0,0.85)"), gap: "0.625rem" }}
        >
          <span style={{ fontSize: "1.75rem" }}>⚠️</span>
          <span style={{ fontSize: "0.875rem", color: "var(--text2)" }}>
            {resolveErrorTitle}
          </span>
          <span style={{ fontSize: "0.75rem", color: "var(--text3)" }}>
            {resolveError}
          </span>
          <span style={{ fontSize: "0.75rem", color: "var(--text3)" }}>
            {t("player.tryDifferentSourceOrDub")}
          </span>
        </div>
      )}

      {/* ID conversion failed (sources that need an IMDb / Kinopoisk ID) */}
      {srcId.error && (
        <div
          style={{ ...overlayStyle(11, "rgba(0,0,0,0.85)"), gap: "0.625rem" }}
        >
          <span style={{ fontSize: "1.75rem" }}>⚠️</span>
          <span style={{ fontSize: "0.875rem", color: "var(--text2)" }}>
            {t("player.couldNotResolveId", { idLabel: srcId.idLabel })}
          </span>
          <span style={{ fontSize: "0.75rem", color: "var(--text3)" }}>
            {t("player.idErrorTryDifferent", { error: srcId.error })}
          </span>
        </div>
      )}

      {/* Pop-out active: the pop-out window has the stream */}
      {pipOpen && (
        <div style={{ ...overlayStyle(20, "rgba(0,0,0,0.92)"), gap: "1rem" }}>
          <PopOutIcon size={36} />
          <span
            style={{
              fontSize: "0.9375rem",
              color: "var(--text1)",
              fontWeight: 600,
            }}
          >
            {t("player.playingInPopout")}
          </span>
          <span
            style={{
              fontSize: "0.75rem",
              color: "var(--text2)",
              textAlign: "center",
              maxWidth: "16.25rem",
            }}
          >
            {t("player.popoutReloadHint")}
          </span>
          <button
            className="player-overlay-btn"
            onClick={() => window.electron?.closePipWindow?.()}
            style={{ marginTop: "0.25rem" }}
          >
            {t("player.closePopoutReturn")}
          </button>
        </div>
      )}

      <webview
        ref={webviewRef}
        // A fresh guest per UA mode: loadURL's userAgent override sticks
        // to the WebContents, so it can't be unset on a reused webview.
        key={cleanUa ? "ua-clean" : "ua-default"}
        useragent={cleanUa ? CLEAN_USER_AGENT : undefined}
        src={pipOpen ? "about:blank" : site?.url || activeUrl || "about:blank"}
        partition={partition}
        allowpopups="false"
        sandbox="allow-scripts allow-same-origin allow-forms"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          border: "none",
          outline: "none",
          boxShadow: "none",
          background: "black",
          visibility: loading || awaitingUrl ? "hidden" : "visible",
        }}
        tabIndex={-1}
      />

      {/* Left-side overlay button group */}
      <div className="player-overlay-group">
        <button
          className="player-overlay-btn"
          data-player-fill
          onClick={() => setFilled((f) => !f)}
          title={filled ? t("player.exitFill") : t("player.fill")}
          aria-label={filled ? t("player.exitFill") : t("player.fill")}
        >
          {filled ? "⤡" : "⤢"}
        </button>
        {showDubToggle && (
          <button
            className="player-overlay-btn"
            onClick={stream.toggleDub}
            title={t("player.toggleSubDub")}
          >
            {dubMode === "sub" ? t("player.sub") : t("player.dub")}
          </button>
        )}
        <button
          className="player-overlay-btn"
          onClick={() => onShowBlocked()}
          title={t("player.blockedAdsTrackers")}
        >
          <ShieldBlockIcon />
          {blockedCount > 0 && (
            <span className="player-blocked-badge">{blockedCount}</span>
          )}
        </button>
        <button
          className="player-overlay-btn"
          onClick={() => {
            if (pipOpen) {
              window.electron?.closePipWindow?.();
              return;
            }
            if (!activeUrl) return;
            window.electron?.openPipWindow?.(
              activeUrl,
              title,
              cleanUa ? CLEAN_USER_AGENT : null,
              partition,
            );
          }}
          title={pipOpen ? t("player.closePopout") : t("player.popOutPlayer")}
          disabled={!pipOpen && (loading || awaitingUrl)}
          style={pipOpen ? { color: "var(--accent)" } : undefined}
        >
          <PopOutIcon />
        </button>
      </div>

      <button
        className="player-overlay-btn"
        onClick={() => {
          if (download) {
            onGoToDownload?.(download.id);
          } else {
            onDownload();
          }
        }}
        title={
          download
            ? download.status === "downloading"
              ? t("player.downloadingViewInDownloads")
              : t("player.alreadyDownloadedViewInDownloads")
            : t("player.download")
        }
      >
        {download ? (
          <span
            className="player-downloaded-icon"
            style={{
              color:
                download.status === "downloading" ? "var(--accent)" : "#4caf50",
            }}
          >
            {download.status === "downloading" ? "↓" : "✓"}
          </span>
        ) : (
          <DownloadIcon />
        )}
        {!download && m3u8Url && <span className="player-overlay-dot" />}
        {!supportsProgress && (
          <span
            className="player-no-progress-hint"
            title={t("player.noTrackingTitle")}
          >
            {t("player.noTracking")}
          </span>
        )}
      </button>

      {children}
    </div>
  );
}

// ── Which player ────────────────────────────────────────────────────────────

let mpvCheck = null; // Promise<boolean>, once per run (Settings resets it)
export function resetMpvCheck() {
  mpvCheck = null;
}
function mpvAvailable() {
  if (!mpvCheck) {
    const path = storage.get(STORAGE_KEYS.MPV_PATH) || "";
    mpvCheck = Promise.resolve(window.electron?.mpv?.available?.(path))
      .then((r) => !!r?.ok)
      .catch(() => false);
  }
  return mpvCheck;
}

/** "mpv" | "web" | null (still checking). */
function useBackend() {
  const wanted = storage.get(STORAGE_KEYS.PLAYER_BACKEND) || "mpv";
  const [backend, setBackend] = useState(wanted === "web" ? "web" : null);
  useEffect(() => {
    if (wanted === "web") return;
    let alive = true;
    mpvAvailable().then((ok) => alive && setBackend(ok ? "mpv" : "web"));
    return () => {
      alive = false;
    };
  }, [wanted]);
  return backend;
}

/**
 * Props as for EmbedPlayer, plus for mpv:
 * @param {() => Promise<Array<{id, url, cleanUa}>>} [props.getHarvestTargets]
 *   the source pages to look for a stream in; without it, the embed player
 * @param {number|null} [props.runtimeS]   TMDB runtime (content check)
 * @param {object|null} [props.skipSegments] AniSkip { intro, outro, mode }
 * @param {object|null} [props.upNext]     { label, seconds, onPlay, onCancel }
 * @param {object|null} [props.episodes]   { seasons, onPick(season, ep) }
 * @param {object|null} [props.subtitleQuery] { tmdbId, mediaType, season, episode }
 * @param {React.MutableRefObject} [props.controlRef] { mode, seek } while
 *   mpv plays
 */
export default function Player(props) {
  const { chainKey, titleKey, getHarvestTargets } = props;
  const backend = useBackend();
  const partition = playerPartitionFor(useSession((st) => st.activeProfileId));
  // The embed player took over for this chainKey (mpv found nothing).
  const [embedFor, setEmbedFor] = useState(null);
  const useMpv =
    backend === "mpv" &&
    !!getHarvestTargets &&
    !!chainKey &&
    embedFor !== chainKey;

  // The app's own pad navigation stays out while mpv plays (EmbedPlayer
  // does the same for its guest).
  const gamepadEnabled = useGamepadEnabled();
  useEffect(() => {
    if (!useMpv) return;
    setPlayerGamepadActive(gamepadEnabled);
    return () => setPlayerGamepadActive(false);
  }, [useMpv, gamepadEnabled]);

  // Full-window layout, as EmbedPlayer's "filled".
  useEffect(() => {
    if (!useMpv) return;
    const root = document.documentElement;
    root.setAttribute("data-player-filled", "1");
    return () => root.removeAttribute("data-player-filled");
  }, [useMpv]);

  if (backend === null && getHarvestTargets && chainKey) {
    return <div className="player-wrap player-wrap--filled" />;
  }
  if (!useMpv) return <EmbedPlayer {...props} />;
  return (
    <div className="player-wrap player-wrap--filled" data-player-backend="mpv">
      <MpvStage
        {...props}
        runKey={chainKey}
        getTargets={getHarvestTargets}
        partition={partition}
        onFallback={(candidate) => {
          // The embed player's chain starts with the page that played.
          if (candidate && titleKey)
            setFailoverSource(`chain:${titleKey}`, candidate);
          setEmbedFor(chainKey);
        }}
      />
    </div>
  );
}
