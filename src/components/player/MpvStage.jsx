// ── <MpvStage>: the mpv backend of <Player> (Phase 4) ─────────────────────────
// Finds a stream (useHarvest: hidden source pages), plays it in mpv through
// the relay (useMpvPlayback: progress, menus, controller), and shows what's
// happening behind mpv in the app window. If no stream turns up it hands over
// to the embed player (`onFallback`) with the best page it saw.

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CLEAN_USER_AGENT, PLAYER_SOURCES } from "../../utils/api";
import { storage, STORAGE_KEYS } from "../../utils/storage";
import { useHarvest } from "./useHarvest";
import { useMpvPlayback } from "./useMpvPlayback";
import { resumeTarget } from "./progress";
import { useDialog } from "../../utils/useDialog";
import { setPlayerGamepadActive } from "../../utils/gamepadPlayerState";

const label = (id) => PLAYER_SOURCES.find((s) => s.id === id)?.label ?? id;

// AniSkip segments as chapters on mpv's timeline.
const chaptersFor = (seg) =>
  [
    seg?.intro && {
      title: "Intro",
      start: +seg.intro.startTime,
      end: +seg.intro.endTime,
    },
    seg?.outro && {
      title: "Credits",
      start: +seg.outro.startTime,
      end: +seg.outro.endTime,
    },
  ].filter((c) => c && Number.isFinite(c.start) && Number.isFinite(c.end));

export function mpvOptions() {
  return {
    mpvPath: storage.get(STORAGE_KEYS.MPV_PATH) || "",
    hwdec: storage.get(STORAGE_KEYS.MPV_HWDEC) || "auto-safe",
    mpvGamepad: storage.get(STORAGE_KEYS.MPV_PAD_INPUT) === "mpv",
    accent: storage.get(STORAGE_KEYS.ACCENT_COLOR) || "",
  };
}

/**
 * @param props.runKey        what's playing (title + episode)
 * @param props.getTargets    async () => [{ id, url, cleanUa }]
 * @param props.runtimeS      TMDB runtime (content check)
 * @param props.partition     the profile's player partition
 * @param props.titleKey
 * @param props.title         shown in mpv's top bar
 * @param props.resumeAt
 * @param props.watchedThreshold
 * @param props.onFallback    (sourceId | null) => void: use the embed player
 * @param props.onExit        leave the player
 * @param props.controlRef    set to { seek(seconds) } while mpv plays
 * … and the progress / upNext / skip / episodes / subtitleQuery props of
 * useMpvPlayback.
 */
export default function MpvStage(props) {
  const {
    runKey,
    getTargets,
    runtimeS,
    partition,
    titleKey,
    title,
    onFallback,
    onExit,
    controlRef,
    episodes,
  } = props;
  const { t } = useTranslation();
  // { key, list }: the pages to try for runKey `key`
  const [targets, setTargets] = useState(null);
  // { key, relayId, url, info, sourceId } once a stream played for `key`
  const [playing, setPlaying] = useState(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState(null);
  const [mpvPad, setMpvPad] = useState(false);
  const finding = !playing || playing.key !== runKey;
  const live = useRef({});
  live.current = props;
  const maxHeight =
    Number(storage.get(STORAGE_KEYS.MAX_RESOLUTION) ?? 1080) || 0;

  // The pages to try, per title / episode.
  useEffect(() => {
    let alive = true;
    setTargets(null);
    setError(null);
    Promise.resolve(getTargets?.())
      .then((list) => {
        if (!alive) return;
        const usable = (list || []).filter((x) => x?.url);
        if (!usable.length) live.current.onFallback?.(null);
        else setTargets({ key: runKey, list: usable });
      })
      .catch(() => alive && live.current.onFallback?.(null));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per title
  }, [runKey]);

  // Another episode while mpv is open: stop the old one (its host may not
  // hand out a second stream while the first is still being fetched, and it
  // shouldn't keep playing), keep the window, say what's happening.
  useEffect(() => {
    if (!finding || !playing) return;
    const m = window.electron?.mpv;
    m?.command(["stop"]).then(() =>
      m.command(["show-text", t("player.mpv.nextEpisode"), 60000]),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finding]);

  const start = async (found, startAt) => {
    const c = live.current;
    const r = await window.electron.mpv.play({
      url: found.url,
      start: startAt,
      title: c.title,
      chapters: chaptersFor(c.skipSegments),
      durationS: found.info?.durationS,
      subtitles: (found.subs || []).map((url) => ({ url })),
      ...mpvOptions(),
    });
    return r;
  };

  const harvest = useHarvest({
    runKey: finding && targets?.key === runKey ? runKey : null,
    targets: targets?.key === runKey ? targets.list : null,
    runtimeS,
    partition,
    titleKey,
    maxHeight,
    onFound: async (found) => {
      const c = live.current;
      setStarting(true);
      const startAt =
        resumeTarget(
          { currentTime: 0, duration: found.info?.durationS || 0 },
          c.resumeAt,
          { watchedThreshold: c.watchedThreshold },
        ) ?? 0;
      const r = await start(found, startAt);
      setStarting(false);
      setMpvPad(!!r?.mpvPad);
      if (!r?.ok) {
        setError(r?.error || "?");
        window.electron.relay.close(found.relayId);
        c.onFallback?.(found.sourceId);
        return;
      }
      setPlaying((prev) => {
        if (prev?.relayId && prev.relayId !== found.relayId)
          window.electron.relay.close(prev.relayId);
        return { ...found, key: c.runKey };
      });
    },
    onGiveUp: ({ candidate }) => live.current.onFallback?.(candidate),
  });

  const active = !!playing && !finding;
  // mpv's window is up (from the first stream until the player closes).
  const mpvOpen = !!playing;
  // While mpv is up it has the focus and useMpvPlayback reads the
  // controller; before that (Finding…) the app's own navigation does, and
  // the screen is a dialog: the D-pad / A reach Stop and Use the web
  // player, B leaves.
  const gamepadOn = storage.get(STORAGE_KEYS.GAMEPAD_ENABLED) !== false;
  useEffect(() => {
    setPlayerGamepadActive(gamepadOn && mpvOpen);
    return () => setPlayerGamepadActive(false);
  }, [gamepadOn, mpvOpen]);
  const dialogRef = useDialog(() => live.current.onExit?.(), {
    enabled: !mpvOpen,
    zIndex: false,
  });
  useMpvPlayback({
    ...props,
    active,
    mpvOpen,
    relayId: playing?.relayId,
    reload: (at) => playing && start(playing, at),
    // The app forwards the pad unless mpv reads it itself.
    padEnabled: storage.get(STORAGE_KEYS.GAMEPAD_ENABLED) !== false && !mpvPad,
    onBack: () => live.current.onExit?.(),
    onEnded: () => {
      if (!live.current.upNext) live.current.onExit?.();
    },
    onExit: () => live.current.onExit?.(),
    t,
  });

  // The page's handle (AniSkip seeks).
  useEffect(() => {
    if (!controlRef) return;
    controlRef.current = active
      ? {
          mode: "mpv",
          seek: (s) =>
            window.electron.mpv.command(["seek", Number(s), "absolute"]),
        }
      : null;
    return () => {
      if (controlRef) controlRef.current = null;
    };
  }, [active, controlRef]);

  // Leaving the player: mpv closes, the relay forgets the stream.
  const relayRef = useRef(null);
  relayRef.current = playing?.relayId;
  useEffect(
    () => () => {
      window.electron?.mpv?.stop();
      if (relayRef.current) window.electron?.relay?.close(relayRef.current);
    },
    [],
  );

  const status = error
    ? t("player.mpv.failed", { error })
    : starting
      ? t("player.mpv.starting")
      : finding
        ? t("player.mpv.finding")
        : t("player.mpv.playing");

  return (
    <div
      className="player-mpv"
      ref={dialogRef}
      data-mpv-stage={finding ? "finding" : "playing"}
    >
      <div className="player-mpv__pages" aria-hidden="true">
        {harvest.slots.map((s) => (
          <webview
            key={s.key}
            ref={harvest.bind(s.key)}
            data-harvest={s.id}
            src={s.url}
            partition={partition}
            useragent={s.cleanUa ? CLEAN_USER_AGENT : undefined}
            allowpopups="false"
            sandbox="allow-scripts allow-same-origin allow-forms"
            tabIndex={-1}
          />
        ))}
      </div>
      <div className="player-mpv__panel">
        <div className="player-mpv__title">{title}</div>
        <div className="player-mpv__status" data-mpv-status>
          {(finding || starting) && !error && (
            <span className="player-mpv__spinner" />
          )}
          {status}
        </div>
        {finding && harvest.tried.length > 0 && (
          <div className="player-mpv__tried">
            {t("player.mpv.findingTried", {
              sources: [...new Set(harvest.tried)].map(label).join(", "),
            })}
          </div>
        )}
        {active && (
          <div className="player-mpv__keys">
            {t(
              episodes?.seasons?.length
                ? "player.mpv.keys"
                : "player.mpv.keysMovie",
            )}
          </div>
        )}
        <div className="player-mpv__actions">
          <button
            className="btn btn-ghost"
            data-mpv-stop
            onClick={() => onExit?.()}
          >
            {t("player.mpv.stop")}
          </button>
          {finding && (
            <button
              className="btn btn-ghost"
              data-mpv-use-web
              onClick={() => onFallback?.(null)}
            >
              {t("player.mpv.useWeb")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
