// ── mpv playback, seen from the app (Phase 4) ─────────────────────────────────
// While mpv plays: mpv's events become the player's progress contract (the
// same onSample / onSaveProgress / onMarkWatched / onProgressSaved the embed
// player calls), the controller is read here and forwarded to mpv, and the
// app's menus (audio & subtitles, quality, episodes, Up Next) open as uosc
// menus. mpv.js forwards `script-message lbx-…` from the menus and keys.

import { useEffect, useRef } from "react";
import { createPadReader } from "../../utils/padReader";
import { normalizePad } from "../../utils/padNormalize";
import {
  MENU,
  avMenu,
  episodesMenu,
  upNextMenu,
  subResultsMenu,
  padAction,
} from "../../utils/mpvMenus";
import { evaluateProgressSample, initialProgressState } from "./progress";
import { storage, secureStorage, STORAGE_KEYS } from "../../utils/storage";

const PROGRESS_SAVE_INTERVAL_MS = 5000;
const PAD_POLL_MS = 16;

const mpv = () => window.electron?.mpv;
const run = (args) => mpv()?.command(args);
const openMenu = (menu) =>
  run(["script-message-to", "uosc", "open-menu", JSON.stringify(menu)]);

/**
 * @param o.active        mpv is playing this title
 * @param o.relayId       the relay entry (quality menu)
 * @param o.reload        (startSeconds) => replay the stream (quality change)
 * @param o.progressKey / onSaveProgress / onMarkWatched / onSample /
 *        onProgressSaved / watchedThreshold / tickMs   as for <Player>
 * @param o.upNext        { label, seconds, onPlay, onCancel } | null
 * @param o.skipSegments  { intro?, outro?: { startTime, endTime }, mode:
 *                        "auto" | "manual" } | null (AniSkip)
 * @param o.episodes      { seasons, onPick(season, episode) } | null
 * @param o.subtitleQuery { tmdbId, mediaType, season?, episode? } | null
 * @param o.padEnabled    forward the controller (off: mpv reads it itself)
 * @param o.onBack        B / Esc: leave the player
 * @param o.onEnded       the file played to the end
 * @param o.onExit        mpv closed by itself (window closed, crashed)
 * @param o.t             i18n t()
 * @returns ref with the latest { time, duration, paused, tracks, menu }
 */
export function useMpvPlayback(o) {
  const live = useRef({});
  live.current = o;
  const st = useRef({
    time: null,
    duration: null,
    paused: false,
    tracks: [],
    menu: null,
    eof: false,
    pin: null,
    subResults: [],
  });

  const labels = () => {
    const t = live.current.t || ((k) => k);
    const m = (k, v) => t(`player.mpv.menu.${k}`, v);
    return {
      title: m("av"),
      audio: m("audio"),
      subtitles: m("subtitles"),
      off: m("off"),
      quality: m("quality"),
      auto: m("auto"),
      search: m("search"),
      none: m("none"),
      track: m("track"),
      lang: document.documentElement.lang || "en",
      upNext: m("upNext"),
      startsIn: (seconds) => m("startsIn", { seconds }),
      playNow: m("playNow"),
      cancel: m("cancel"),
    };
  };

  // ── Menus ──────────────────────────────────────────────────────────
  const showAv = async () => {
    const { relayId, subtitleQuery } = live.current;
    const variants = relayId
      ? (await window.electron.relay.variants(relayId)) || []
      : [];
    openMenu(
      avMenu({
        tracks: st.current.tracks,
        variants,
        pin: st.current.pin,
        t: labels(),
        canSearch: !!subtitleQuery?.tmdbId,
      }),
    );
  };

  const showEpisodes = () => {
    const eps = live.current.episodes;
    if (!eps?.seasons?.length) return;
    const t = live.current.t || ((k) => k);
    openMenu(
      episodesMenu(eps.seasons, { title: t("player.mpv.menu.episodes") }),
    );
  };

  const searchSubs = async () => {
    const q = live.current.subtitleQuery;
    if (!q?.tmdbId || !window.electron?.searchSubtitles) return;
    const t = live.current.t || ((k) => k);
    run(["show-text", t("player.mpv.menu.searching"), 4000]);
    const [subdl, wyzie] = await Promise.all([
      secureStorage.get(STORAGE_KEYS.SUBDL_API_KEY),
      secureStorage.get(STORAGE_KEYS.WYZIE_API_KEY),
    ]);
    const res = await window.electron
      .searchSubtitles({
        ...q,
        languages: storage.get(STORAGE_KEYS.SUBTITLE_LANG) || "en",
        subdlApiKey: subdl || "",
        wyzieApiKey: wyzie || "",
      })
      .catch(() => null);
    st.current.subResults = res?.ok ? res.results || [] : [];
    run(["show-text", "", 1]);
    openMenu(
      subResultsMenu(st.current.subResults, {
        title: t("player.mpv.menu.online"),
        none: t("player.mpv.menu.none"),
      }),
    );
  };

  const pickSub = async (i) => {
    const r = st.current.subResults[Number(i)];
    if (!r) return;
    const t = live.current.t || ((k) => k);
    const got = await window.electron
      .getSubtitleUrl({ fileId: r.file_id })
      .catch(() => null);
    const ok =
      got?.ok &&
      (
        await run([
          "sub-add",
          got.url,
          "select",
          r.release || r.language || "",
          r.language || "",
        ])
      )?.ok;
    run([
      "show-text",
      t(ok ? "player.mpv.menu.loaded" : "player.mpv.menu.subFailed"),
      2500,
    ]);
  };

  const setQuality = async (v) => {
    const { relayId, reload } = live.current;
    if (!relayId) return;
    const index = v === "auto" ? null : Number(v);
    st.current.pin = index;
    await window.electron.relay.setVariant(relayId, index);
    reload?.(st.current.time || 0);
  };

  // ── App actions (controller, keys, menu picks) ─────────────────────
  const act = (what, arg) => {
    const c = live.current;
    switch (what) {
      case "back":
        c.onBack?.();
        break;
      case "av":
        showAv();
        break;
      case "episodes":
        showEpisodes();
        break;
      case "skip": {
        const p = prompt.current;
        if (p) {
          run(["seek", p.end, "absolute"]);
          prompt.current = null;
          run(["show-text", "", 1]);
        }
        break;
      }
      default:
        void arg;
    }
  };

  // ── mpv events ─────────────────────────────────────────────────────
  useEffect(() => {
    const off = mpv()?.onEvent((ev) => {
      const s = st.current;
      const c = live.current;
      if (ev.type === "property") {
        switch (ev.name) {
          case "time-pos":
            s.time = ev.value;
            break;
          case "duration":
            s.duration = ev.value;
            break;
          case "pause":
            s.paused = !!ev.value;
            break;
          case "track-list":
            s.tracks = Array.isArray(ev.value) ? ev.value : [];
            break;
          case "user-data/uosc/menu/type":
            s.menu = ev.value || null;
            break;
          case "eof-reached":
            if (ev.value === true && !s.eof && c.active) {
              s.eof = true;
              c.onEnded?.();
            } else if (!ev.value) s.eof = false;
            break;
        }
      } else if (ev.type === "message") {
        const [name, a, b] = ev.args;
        switch (name) {
          case "lbx-back":
            act("back");
            break;
          case "lbx-av":
            act("av");
            break;
          case "lbx-episodes":
            act("episodes");
            break;
          case "lbx-aid":
            run(["set_property", "aid", /^\d+$/.test(a) ? Number(a) : "no"]);
            break;
          case "lbx-sid":
            run(["set_property", "sid", /^\d+$/.test(a) ? Number(a) : "no"]);
            break;
          case "lbx-quality":
            setQuality(a);
            break;
          case "lbx-subsearch":
            searchSubs();
            break;
          case "lbx-subpick":
            pickSub(a);
            break;
          case "lbx-episode":
            c.episodes?.onPick?.(Number(a), Number(b));
            break;
          case "lbx-upnext":
            if (a === "play") c.upNext?.onPlay?.();
            else c.upNext?.onCancel?.();
            break;
        }
      } else if (ev.type === "file-loaded") {
        s.eof = false;
      } else if (ev.type === "exit") {
        s.time = null;
        s.menu = null;
        c.onExit?.();
      }
    });
    return () => off?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads refs
  }, []);

  // A new title: a fresh state.
  useEffect(() => {
    Object.assign(st.current, {
      time: null,
      duration: null,
      eof: false,
      pin: null,
      tracks: [],
    });
  }, [o.progressKey, o.relayId]);

  // ── Progress ───────────────────────────────────────────────────────
  const progress = useRef(initialProgressState());
  useEffect(() => {
    progress.current = initialProgressState();
  }, [o.progressKey]);

  useEffect(() => {
    if (!o.active || !o.progressKey) return;
    const tickMs = o.tickMs || PROGRESS_SAVE_INTERVAL_MS;
    const savesEvery = Math.max(
      1,
      Math.round(PROGRESS_SAVE_INTERVAL_MS / tickMs),
    );
    let n = 0;
    const timer = setInterval(async () => {
      const s = st.current;
      const c = live.current;
      if (s.time == null || !(s.duration > 0) || s.paused) return;
      const result = { currentTime: s.time, duration: s.duration };
      try {
        await c.onSample?.(result);
      } catch {}
      if (++n % savesEvery !== 0) return;
      const r = evaluateProgressSample(result, progress.current, {
        now: Date.now(),
        skipResetGuard: true,
        watchedThreshold: c.watchedThreshold,
      });
      if (r.kind !== "save") return;
      if (!r.finished) {
        c.onSaveProgress?.(c.progressKey, r.pct, {
          seconds: r.seconds,
          duration: s.duration,
        });
        storage.set("dlTime_" + c.progressKey, r.seconds);
      }
      if (r.markWatched) c.onMarkWatched?.(c.progressKey);
      c.onProgressSaved?.({ remaining: r.remaining, duration: s.duration });
    }, tickMs);
    return () => clearInterval(timer);
  }, [o.active, o.progressKey, o.tickMs]);

  // ── Up Next in mpv ─────────────────────────────────────────────────
  const upNextShown = useRef(false);
  const upLabel = o.upNext?.label;
  const upSeconds = o.upNext?.seconds;
  useEffect(() => {
    if (!o.active) return;
    if (upLabel) {
      const menu = upNextMenu({ label: upLabel, seconds: upSeconds }, labels());
      if (!upNextShown.current || st.current.menu !== MENU.upNext)
        openMenu(menu);
      else
        run(["script-message-to", "uosc", "update-menu", JSON.stringify(menu)]);
      upNextShown.current = true;
    } else if (upNextShown.current) {
      upNextShown.current = false;
      if (st.current.menu === MENU.upNext)
        run(["script-message-to", "uosc", "close-menu", MENU.upNext]);
    }
  }, [o.active, upLabel, upSeconds]);

  // ── AniSkip in mpv: skip by itself ("auto") or prompt for A ────────
  const prompt = useRef(null); // { kind, end } while A would skip
  const skipKey = o.skipSegments
    ? JSON.stringify([
        o.skipSegments.intro,
        o.skipSegments.outro,
        o.skipSegments.mode,
      ])
    : null;
  useEffect(() => {
    prompt.current = null;
    if (!o.active || !skipKey) return;
    const done = new Set();
    let shownAt = 0;
    const timer = setInterval(() => {
      const seg = live.current.skipSegments;
      const ct = st.current.time;
      if (!seg || ct == null) return;
      const t = live.current.t || ((k) => k);
      const inSeg = (x) =>
        x &&
        Number.isFinite(+x.startTime) &&
        Number.isFinite(+x.endTime) &&
        ct >= +x.startTime &&
        ct < +x.endTime - 1;
      const kind = inSeg(seg.intro)
        ? "intro"
        : inSeg(seg.outro)
          ? "outro"
          : null;
      if (!kind) {
        if (prompt.current) run(["show-text", "", 1]);
        prompt.current = null;
        return;
      }
      const end = +seg[kind].endTime;
      if (seg.mode === "auto") {
        if (!done.has(kind)) {
          done.add(kind);
          run(["seek", end, "absolute"]);
        }
        return;
      }
      prompt.current = { kind, end };
      const now = Date.now();
      if (now - shownAt > 2500) {
        shownAt = now;
        run([
          "show-text",
          t(kind === "intro" ? "player.mpv.skipIntro" : "player.mpv.skipOutro"),
          3000,
        ]);
      }
    }, 500);
    return () => {
      clearInterval(timer);
      if (prompt.current) run(["show-text", "", 1]);
      prompt.current = null;
    };
  }, [o.active, skipKey]);

  // ── Controller ─────────────────────────────────────────────────────
  // The app window is behind mpv (and unthrottled by mpv.js), so this polls
  // on a timer, not requestAnimationFrame, and ignores window focus. In the
  // background macOS hands over the raw controller layout (an Xbox pad's Y
  // is button 4, the D-pad a hat axis): normalizePad turns it back.
  // Only while mpv is open (o.mpvOpen); before that the app's own
  // navigation drives the Finding screen.
  const hinted = useRef(new Set());
  useEffect(() => {
    if (!o.padEnabled || !o.mpvOpen) return;
    const reader = createPadReader();
    const log = (line, fresh) => window.electron?.mpv?.padLog?.(line, fresh);
    const seen = new Map();
    log("mpv open: pad loop started", true);
    const timer = setInterval(() => {
      const raw = navigator.getGamepads ? navigator.getGamepads() : [];
      const pads = [];
      for (const p of raw) {
        if (!p) continue;
        const sig = padSignature(p);
        if (seen.get(p.index) !== sig) {
          seen.set(p.index, sig);
          log(`pad ${p.index} "${p.id}" mapping="${p.mapping}" ${sig}`);
        }
        const { pad, unmapped } = normalizePad(p);
        pads.push(pad);
        for (const b of unmapped) {
          const key = `${p.id}|${b}`;
          if (hinted.current.has(key)) continue;
          hinted.current.add(key);
          (window.__lbxPadLog ||= []).push({
            id: p.id,
            mapping: p.mapping,
            button: b,
          });
          run([
            "show-text",
            `Controller button ${b} isn't mapped (${p.id.slice(0, 60)})`,
            4000,
          ]);
        }
      }
      for (const e of reader.step(pads, performance.now(), true)) {
        if (e.type !== "down" && e.type !== "dir") continue;
        const c = live.current;
        const input = e.type === "dir" ? { dir: e.dir } : { button: e.button };
        // Next episode being found (mpv open, nothing playing): B leaves.
        if (!c.active) {
          if (input.button === 1) c.onBack?.();
          continue;
        }
        const a = padAction(input, {
          menuOpen: !!st.current.menu,
          prompt: prompt.current ? "skip" : null,
          hasEpisodes: !!c.episodes?.seasons?.length,
        });
        log(
          `  → ${JSON.stringify(input)} menu=${!!st.current.menu} ⇒ ${JSON.stringify(a)}`,
        );
        if (a.app) act(a.app);
        for (const args of a.mpv || [])
          Promise.resolve(run(args)).then((r) =>
            log(`  mpv ${JSON.stringify(args)} → ${JSON.stringify(r)}`),
          );
      }
    }, PAD_POLL_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads refs
  }, [o.padEnabled, o.mpvOpen]);

  return st;
}

// What a pad sends right now, for the controller log: pressed buttons (with
// analog values) and every axis off its rest position.
function padSignature(p) {
  const b = [];
  (p.buttons || []).forEach((x, i) => {
    if (x && (x.pressed || x.value > 0.05))
      b.push(x.value && x.value < 0.99 ? `${i}:${x.value.toFixed(2)}` : i);
  });
  const a = (p.axes || []).map((v) => (Math.abs(v) < 0.2 ? 0 : +v.toFixed(2)));
  return `buttons=[${b.join(",")}] (${p.buttons?.length}) axes=[${a.join(",")}]`;
}
