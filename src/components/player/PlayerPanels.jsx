// ── Our player's menus (Phase 4 WP3) ──────────────────────────────────────────
// Panels over the video that don't pause it. Each is a dialog (useDialog):
// the ring stays inside, B / Esc closes it and focus goes back to the
// player.
//   AvPanel       Audio (+ anime Sub/Dub), Subtitles (Off, the stream's own,
//                 captured files, Search online…), timing ±0.5 s, Quality.
//   EpisodesPanel season tabs (LB / RB) and the season's episodes.
//   MorePanel     Picture in picture, Download, Open in external player.

import { createContext, useContext, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDialog } from "../../utils/useDialog";
import { setGamepadFocus } from "../../utils/focusEngine";
import { getInputDevice } from "../../utils/inputDevice";
import { BTN } from "../../utils/gamepad";

function Row({ selected, onClick, children, disabled, data }) {
  return (
    <button
      type="button"
      className={`player-panel__row${selected ? " is-selected" : ""}`}
      aria-pressed={selected ? "true" : "false"}
      disabled={disabled}
      onClick={onClick}
      data-autofocus={selected ? "" : undefined}
      {...data}
    >
      <span className="player-panel__check">{selected ? "✓" : ""}</span>
      <span className="player-panel__text">{children}</span>
    </button>
  );
}

// Buttons a menu doesn't use close it, rather than falling through to the
// app (Y would open Search over the player, View the quick-actions menu).
const CLOSES_MENU = [BTN.Y, BTN.BACK, BTN.START];

/** X in a menu: the player's play / pause (the menu stays open). */
export const PanelPlayPause = createContext(null);

function Panel({ onClose, title, wide, children, onPadButton, data }) {
  const playPause = useContext(PanelPlayPause);
  const ref = useDialog(onClose, {
    onPadButton: (i) => {
      if (onPadButton?.(i)) return true;
      if (i === BTN.X && playPause) {
        playPause();
        return true;
      }
      if (CLOSES_MENU.includes(i)) {
        onClose();
        return true;
      }
      return false;
    },
  });
  // Opened from the controller (the player hides its ring while the
  // controls are down): show the ring where the focus went in.
  const own = useRef(null);
  useEffect(() => {
    let id2 = 0;
    const id = requestAnimationFrame(() => {
      id2 = requestAnimationFrame(() => {
        const el = document.activeElement;
        if (getInputDevice() === "pad" && own.current?.contains(el))
          setGamepadFocus(el, { scroll: true });
      });
    });
    return () => {
      cancelAnimationFrame(id);
      cancelAnimationFrame(id2);
    };
  }, []);
  return (
    <div
      ref={(el) => {
        own.current = el;
        ref(el);
      }}
      className={`player-panel${wide ? " player-panel--wide" : ""}`}
      role="dialog"
      aria-label={title}
      {...data}
    >
      <div className="player-panel__title">{title}</div>
      <div className="player-panel__body">{children}</div>
    </div>
  );
}

const heightLabel = (l, t) =>
  l.height ? `${l.height}p` : t("player.direct.levelN", { n: l.index + 1 });

export function AvPanel({
  onClose,
  audioTracks,
  audioTrack,
  onAudio,
  dub,
  subtitleTracks,
  captured,
  subChoice,
  onSub,
  canSearch,
  online,
  onSearch,
  onOnline,
  offset,
  onOffset,
  levels,
  level,
  playingLevel,
  onLevel,
  videoHeight,
  better,
}) {
  const { t } = useTranslation();
  const is = (kind, key) =>
    subChoice.kind === kind &&
    (kind === "off" ||
      (kind === "stream" ? subChoice.id === key : subChoice.url === key));
  const sortedLevels = [...levels].sort((a, b) => b.height - a.height);
  const playing = levels.find((l) => l.index === playingLevel);
  // The one quality there is: the playlist's height, else the video's own.
  const onlyHeight = levels[0]?.height || videoHeight || 0;
  return (
    <Panel
      onClose={onClose}
      title={t("player.direct.av")}
      wide
      data={{ "data-player-panel": "av" }}
    >
      <div className="player-panel__cols">
        <section className="player-panel__col" data-av-audio>
          {/* Audio: only when there's a choice (anime sub / dub, or the
              stream's own tracks). Hidden entirely otherwise. */}
          {(dub || audioTracks.length > 1) && (
            <div className="player-panel__head">{t("player.direct.audio")}</div>
          )}
          {dub && (
            <>
              <Row
                selected={dub.mode === "sub"}
                onClick={() => dub.mode !== "sub" && dub.onToggle()}
                data={{ "data-av-dub": "sub" }}
              >
                {t("player.direct.dubSub")}
              </Row>
              <Row
                selected={dub.mode === "dub"}
                onClick={() => dub.mode !== "dub" && dub.onToggle()}
                data={{ "data-av-dub": "dub" }}
              >
                {t("player.direct.dubDub")}
              </Row>
            </>
          )}
          {audioTracks.length > 1 &&
            audioTracks.map((a) => (
              <Row
                key={a.id}
                selected={a.id === audioTrack}
                onClick={() => onAudio(a.id)}
                data={{ "data-av-audio-track": a.id }}
              >
                {a.name}
              </Row>
            ))}
          {/* Quality: always shown. One quality: a single row saying what
              it is (the detected height when known). */}
          <div className="player-panel__head">{t("player.direct.quality")}</div>
          {levels.length > 1 ? (
            <>
              <Row
                selected={level < 0}
                onClick={() => onLevel(-1)}
                data={{ "data-av-quality": "auto" }}
              >
                {t("player.direct.auto")}
                {level < 0 && playing?.height ? ` (${playing.height}p)` : ""}
              </Row>
              {sortedLevels.map((l) => (
                <Row
                  key={l.index}
                  selected={level === l.index}
                  onClick={() => onLevel(l.index)}
                  data={{ "data-av-quality": l.height || l.index }}
                >
                  {heightLabel(l, t)}
                </Row>
              ))}
            </>
          ) : (
            <Row
              selected
              onClick={() => {}}
              data={{
                "data-av-quality": onlyHeight || "auto",
                "data-av-quality-only": true,
              }}
            >
              {onlyHeight ? `${onlyHeight}p` : t("player.direct.auto")}
            </Row>
          )}
          {/* Find a better stream (S3): searches the other sources while
              this one plays; its minimum applies only to it. */}
          {better && (
            <>
              <button
                type="button"
                className="player-panel__row player-panel__row--action"
                data-av-better
                onClick={better.onFind}
                disabled={better.searching}
              >
                <span className="player-panel__check">⇅</span>
                <span className="player-panel__text">
                  {better.searching
                    ? t("player.direct.betterLooking")
                    : t("player.direct.better")}
                </span>
              </button>
              <Row
                onClick={better.onMin}
                data={{ "data-av-better-min": better.min }}
              >
                {t("player.direct.betterMin", {
                  value: better.min
                    ? `${better.min}p`
                    : t("player.direct.betterMinAny"),
                })}
              </Row>
            </>
          )}
        </section>
        <section className="player-panel__col" data-av-subs>
          <div className="player-panel__head">
            {t("player.direct.subtitles")}
          </div>
          <Row
            selected={is("off")}
            onClick={() => onSub({ kind: "off" })}
            data={{ "data-av-sub": "off" }}
          >
            {t("player.direct.off")}
          </Row>
          {subtitleTracks.map((s) => (
            <Row
              key={`s${s.id}`}
              selected={is("stream", s.id)}
              onClick={() => onSub({ kind: "stream", id: s.id, lang: s.lang })}
              data={{ "data-av-sub": `stream-${s.id}` }}
            >
              {s.name}
            </Row>
          ))}
          {captured.map((c) => (
            <Row
              key={c.url}
              selected={is("file", c.url)}
              onClick={() =>
                onSub({ kind: "file", url: c.url, label: c.label })
              }
              data={{ "data-av-sub": "captured" }}
            >
              {c.label}
            </Row>
          ))}
          {subChoice.kind === "file" &&
            !captured.some((c) => c.url === subChoice.url) && (
              <Row
                selected
                onClick={() => {}}
                data={{ "data-av-sub": "online" }}
              >
                {subChoice.label}
              </Row>
            )}
          {canSearch && (
            <button
              type="button"
              className="player-panel__row player-panel__row--action"
              data-av-search
              onClick={onSearch}
              disabled={online === "searching"}
            >
              <span className="player-panel__check">⌕</span>
              <span className="player-panel__text">
                {online === "searching"
                  ? t("player.direct.searching")
                  : t("player.direct.search")}
              </span>
            </button>
          )}
          {Array.isArray(online) &&
            (online.length ? (
              online.map((r, i) => (
                <Row
                  key={r.file_id || i}
                  onClick={() => onOnline(r)}
                  data={{ "data-av-online": i }}
                >
                  {[r.language, r.release].filter(Boolean).join(" · ") ||
                    t("player.direct.track", { n: i + 1 })}
                </Row>
              ))
            ) : (
              <div className="player-panel__note">
                {t("player.direct.noneFound")}
              </div>
            ))}
          {subChoice.kind !== "off" && (
            <div className="player-panel__timing" data-av-timing>
              <span>{t("player.direct.timing")}</span>
              <button
                type="button"
                className="player-panel__step"
                data-av-timing-minus
                onClick={() => onOffset(offset - 0.5)}
              >
                −0.5 s
              </button>
              <span className="player-panel__offset" data-av-offset>
                {offset > 0 ? "+" : ""}
                {offset.toFixed(1)} s
              </span>
              <button
                type="button"
                className="player-panel__step"
                data-av-timing-plus
                onClick={() => onOffset(offset + 0.5)}
              >
                +0.5 s
              </button>
            </div>
          )}
        </section>
      </div>
    </Panel>
  );
}

export function EpisodesPanel({ onClose, episodes, onPick }) {
  const { t } = useTranslation();
  const seasons = episodes.seasons || [];
  const idx = seasons.findIndex((s) => s.number === episodes.season);
  const step = (d) => {
    const next = seasons[idx + d];
    if (next) episodes.onSeason?.(next.number);
  };
  return (
    <Panel
      onClose={onClose}
      title={t("player.direct.episodes")}
      wide
      data={{ "data-player-panel": "episodes" }}
      onPadButton={(i) => {
        if (i === BTN.LB || i === BTN.RB) {
          step(i === BTN.LB ? -1 : 1);
          return true;
        }
        return false;
      }}
    >
      {seasons.length > 1 && (
        <div className="player-panel__tabs" role="tablist">
          {seasons.map((s) => (
            <button
              key={s.number}
              type="button"
              role="tab"
              aria-selected={s.number === episodes.season}
              className={`player-panel__tab${s.number === episodes.season ? " is-selected" : ""}`}
              data-episodes-season={s.number}
              onClick={() => episodes.onSeason?.(s.number)}
            >
              {s.title}
            </button>
          ))}
        </div>
      )}
      <div className="player-panel__episodes">
        {(episodes.list || []).map((e) => (
          <button
            key={e.number}
            type="button"
            className={`player-ep${e.current ? " is-current" : ""}`}
            disabled={e.disabled}
            data-episodes-ep={e.number}
            data-autofocus={e.current ? "" : undefined}
            onClick={() => onPick(e.number)}
          >
            <span
              className="player-ep__still"
              style={e.still ? { backgroundImage: `url("${e.still}")` } : null}
            >
              {e.progress > 0 && (
                <span className="player-ep__bar">
                  <span style={{ width: `${Math.min(100, e.progress)}%` }} />
                </span>
              )}
            </span>
            <span className="player-ep__text">
              <span className="player-ep__num">
                {t("player.direct.epN", { n: e.number })}
                {e.current ? ` · ${t("player.direct.nowPlaying")}` : ""}
              </span>
              <span className="player-ep__name">{e.title}</span>
            </span>
          </button>
        ))}
        {!episodes.list?.length && (
          <div className="player-panel__note">{t("player.direct.loading")}</div>
        )}
      </div>
    </Panel>
  );
}

export function MorePanel({
  onClose,
  onPip,
  download,
  onDownload,
  onExternal,
}) {
  const { t } = useTranslation();
  return (
    <Panel
      onClose={onClose}
      title={t("player.direct.more")}
      data={{ "data-player-panel": "more" }}
    >
      {document.pictureInPictureEnabled && (
        <Row onClick={onPip} data={{ "data-more-pip": true }}>
          {t("player.direct.pip")}
        </Row>
      )}
      <Row onClick={onDownload} data={{ "data-more-download": true }}>
        {download
          ? download.status === "downloading"
            ? t("player.downloadingViewInDownloads")
            : t("player.alreadyDownloadedViewInDownloads")
          : t("player.download")}
      </Row>
      <Row onClick={onExternal} data={{ "data-more-external": true }}>
        {t("player.direct.external")}
      </Row>
    </Panel>
  );
}
