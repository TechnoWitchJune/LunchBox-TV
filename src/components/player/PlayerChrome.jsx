// ── Our player's controls (Phase 4 WP3) ───────────────────────────────────────
// Top: ← Back and the title line. Bottom: the scrubber (buffered range,
// intro / credits markers), then Play/Pause, −10 s, +10 s, the time, and on
// the right Next episode, Episodes, Audio & subtitles, Volume and More.
// Presentational: DirectPlayer owns the state, the auto-hide and the input
// map; the focus engine moves the ring between these buttons.

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BackIcon, SettingsIcon } from "../Icons";
import { formatTime } from "../../utils/playerInput";

const Svg = ({ children, size = 26 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
  >
    {children}
  </svg>
);
const PlayGlyph = () => (
  <Svg>
    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
  </Svg>
);
const PauseGlyph = () => (
  <Svg>
    <rect x="6" y="5" width="4" height="14" rx="1" />
    <rect x="14" y="5" width="4" height="14" rx="1" />
  </Svg>
);
const SkipGlyph = ({ back }) => (
  <Svg>
    <g transform={back ? "" : "translate(24 0) scale(-1 1)"}>
      <path d="M12 5V2L7 6l5 4V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z" />
    </g>
    <text
      x="12"
      y="16.2"
      fontSize="6.4"
      fontWeight="700"
      textAnchor="middle"
      fontFamily="sans-serif"
    >
      10
    </text>
  </Svg>
);
const NextGlyph = () => (
  <Svg>
    <path d="M6 6.5v11a.8.8 0 0 0 1.2.7l8.3-5.5a.8.8 0 0 0 0-1.4L7.2 5.8A.8.8 0 0 0 6 6.5z" />
    <rect x="16" y="6" width="2.4" height="12" rx="1" />
  </Svg>
);
// Episodes: two screens, one behind the other (like the pad's View button).
const EpisodesGlyph = () => (
  <svg
    width={26}
    height={26}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M8 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h10A1.5 1.5 0 0 1 21 5.5v7a1.5 1.5 0 0 1-1.5 1.5h-2" />
    <rect x="3" y="9" width="14" height="11" rx="1.5" />
  </svg>
);
// Settings (quality, subtitles, sub / dub): a gear.
const GearGlyph = () => (
  <span className="player-btn__icon" aria-hidden="true">
    <SettingsIcon />
  </span>
);
const VolumeGlyph = ({ level }) => (
  <Svg>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    {level > 0 && (
      <path
        d="M15 9a4 4 0 0 1 0 6"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
    )}
    {level > 0.5 && (
      <path
        d="M17.5 6.5a7.5 7.5 0 0 1 0 11"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
    )}
    {level === 0 && (
      <path
        d="M16 9.5l5 5m0-5l-5 5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    )}
  </Svg>
);
const MoreGlyph = () => (
  <Svg>
    <circle cx="5.5" cy="12" r="2" />
    <circle cx="12" cy="12" r="2" />
    <circle cx="18.5" cy="12" r="2" />
  </Svg>
);

function Scrubber({ time, duration, buffered, markers, onSeek, onSeekBy }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [hover, setHover] = useState(null); // fraction
  const [drag, setDrag] = useState(null); // fraction
  const pct = (s) => (duration > 0 ? Math.min(100, (s / duration) * 100) : 0);
  const at = (e) => {
    const r = ref.current.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  };
  useEffect(() => {
    if (drag == null) return;
    const move = (e) => setDrag(at(e));
    const up = (e) => {
      onSeek(at(e) * duration);
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [drag != null, duration]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = drag != null ? drag * duration : time;
  const mark = (seg, kind) => {
    const a = Number(seg?.startTime);
    const b = Number(seg?.endTime);
    if (!(duration > 0) || !Number.isFinite(a) || !(b > a)) return null;
    return (
      <span
        key={kind}
        className={`player-scrub__mark player-scrub__mark--${kind}`}
        style={{ left: `${pct(a)}%`, width: `${pct(b) - pct(a)}%` }}
      />
    );
  };
  return (
    <div
      ref={ref}
      className="player-scrub"
      data-player-scrubber
      role="slider"
      tabIndex={0}
      aria-label={t("player.direct.seek")}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(time)}
      aria-valuetext={`${formatTime(time)} / ${formatTime(duration)}`}
      onPointerDown={(e) => {
        e.preventDefault();
        setDrag(at(e));
      }}
      onPointerMove={(e) => setHover(at(e))}
      onPointerLeave={() => setHover(null)}
      onKeyDown={(e) => {
        if (e.key === "Home") onSeek(0);
        else if (e.key === "End") onSeek(duration - 1);
        else if (e.key === "PageUp") onSeekBy(60);
        else if (e.key === "PageDown") onSeekBy(-60);
        else return;
        e.preventDefault();
      }}
    >
      <div className="player-scrub__track">
        <span
          className="player-scrub__buffered"
          style={{ width: `${pct(buffered)}%` }}
        />
        {mark(markers?.intro, "intro")}
        {mark(markers?.outro, "outro")}
        <span
          className="player-scrub__played"
          style={{ width: `${pct(shown)}%` }}
        />
        <span
          className="player-scrub__thumb"
          style={{ left: `${pct(shown)}%` }}
        />
      </div>
      {(hover != null || drag != null) && duration > 0 && (
        <span
          className="player-scrub__tip"
          style={{ left: `${(drag ?? hover) * 100}%` }}
        >
          {formatTime((drag ?? hover) * duration)}
        </span>
      )}
    </div>
  );
}

export default function PlayerChrome({
  visible,
  peek,
  title,
  subtitle,
  time,
  duration,
  buffered,
  paused,
  volume,
  markers,
  playBtnRef,
  hasEpisodes,
  nextEpisode,
  onBack,
  onPause,
  onSeek,
  onSeekBy,
  onVolume,
  onMute,
  onPanel,
  flash,
}) {
  const { t } = useTranslation();
  // A short-lived note (volume level, "Subtitles added").
  const [note, setNote] = useState(null);
  useEffect(() => {
    if (!flash) return;
    setNote(flash.text === "volume" ? null : flash.text);
    const id = setTimeout(() => setNote(null), 2200);
    return () => clearTimeout(id);
  }, [flash]);
  const [volFlash, setVolFlash] = useState(false);
  useEffect(() => {
    if (flash?.text !== "volume") return;
    setVolFlash(true);
    const id = setTimeout(() => setVolFlash(false), 1400);
    return () => clearTimeout(id);
  }, [flash]);

  const btn = (props, glyph, labelKey, extra = {}) => (
    <button
      type="button"
      className="player-btn"
      aria-label={t(labelKey)}
      tabIndex={visible ? 0 : -1}
      {...props}
      {...extra}
    >
      {glyph}
    </button>
  );

  return (
    <>
      <div
        className="player-chrome"
        data-player-chrome={visible ? "shown" : peek ? "peek" : "hidden"}
        aria-hidden={!visible}
      >
        <div className="player-chrome__top">
          {btn(
            { onClick: onBack, "data-player-back": true },
            <BackIcon />,
            "player.direct.back",
          )}
          <div className="player-chrome__title">
            <span className="player-chrome__name">{title}</span>
            {subtitle && <span className="player-chrome__ep">{subtitle}</span>}
          </div>
        </div>
        <div className="player-chrome__bottom">
          <Scrubber
            time={time}
            duration={duration}
            buffered={buffered}
            markers={markers}
            onSeek={onSeek}
            onSeekBy={onSeekBy}
          />
          <div className="player-chrome__row">
            <div className="player-chrome__group">
              {btn(
                {
                  ref: playBtnRef,
                  onClick: onPause,
                  "data-player-play": paused ? "paused" : "playing",
                },
                paused ? <PlayGlyph /> : <PauseGlyph />,
                paused ? "player.direct.play" : "player.direct.pause",
              )}
              {btn(
                { onClick: () => onSeekBy(-10), "data-player-back10": true },
                <SkipGlyph back />,
                "player.direct.back10",
              )}
              {btn(
                { onClick: () => onSeekBy(10), "data-player-fwd10": true },
                <SkipGlyph />,
                "player.direct.fwd10",
              )}
              <span className="player-chrome__time" data-player-time>
                {formatTime(time)} / {formatTime(duration)}
              </span>
            </div>
            <div className="player-chrome__group">
              {nextEpisode &&
                btn(
                  { onClick: nextEpisode.onPlay, "data-player-next": true },
                  <NextGlyph />,
                  "player.direct.next",
                )}
              {hasEpisodes &&
                btn(
                  {
                    onClick: () => onPanel("episodes"),
                    "data-player-episodes": true,
                  },
                  <EpisodesGlyph />,
                  "player.direct.episodes",
                )}
              {btn(
                { onClick: () => onPanel("av"), "data-player-av": true },
                <GearGlyph />,
                "player.direct.av",
              )}
              {btn(
                {
                  onClick: onMute,
                  onWheel: (e) =>
                    onVolume(
                      Math.max(
                        0,
                        Math.min(1, volume + (e.deltaY < 0 ? 0.1 : -0.1)),
                      ),
                    ),
                  "data-player-volume": Math.round(volume * 100),
                },
                <VolumeGlyph level={volume} />,
                volume === 0 ? "player.direct.unmute" : "player.direct.mute",
              )}
              {btn(
                { onClick: () => onPanel("more"), "data-player-more": true },
                <MoreGlyph />,
                "player.direct.more",
              )}
            </div>
          </div>
        </div>
      </div>
      {(volFlash || note) && (
        <div className="player-osd" data-player-osd role="status">
          {volFlash ? (
            <>
              <VolumeGlyph level={volume} />
              <span className="player-osd__bar">
                <span style={{ width: `${Math.round(volume * 100)}%` }} />
              </span>
              <span>{Math.round(volume * 100)}%</span>
            </>
          ) : (
            note
          )}
        </div>
      )}
    </>
  );
}
