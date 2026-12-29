// ── hls.js on our <video> (Phase 4 WP2) ───────────────────────────────────────
// Attaches a relay URL to the player's <video>: HLS through hls.js, a plain
// file (mp4/webm) straight in. Starts at `startPosition` (resume without a
// seek after load), recovers what it can and reports the rest as fatal
// (the player then moves on / falls back).
//
// Exposes the stream's qualities, audio tracks and subtitle tracks. Stream
// subtitles are kept "hidden" (we draw them ourselves); their cues are read
// back through `subtitleCues()`.

import { useCallback, useEffect, useRef, useState } from "react";
import Hls from "hls.js";

const NETWORK_RETRIES = 3;

// The last few hls.js events, for diagnosing a slow or failed start.
const log = (e) => {
  const l = (window.__lbxHlsLog ||= []);
  l.push({ at: Math.round(performance.now()), ...e });
  if (l.length > 120) l.splice(0, l.length - 120);
};
const MEDIA_RETRIES = 2;

const langName = (code) => {
  if (!code) return "";
  try {
    return (
      new Intl.DisplayNames([navigator.language || "en"], {
        type: "language",
      }).of(code) || code
    );
  } catch {
    return code;
  }
};

/**
 * @param videoRef
 * @param {{ src: string|null, kind?: "hls"|"file", startPosition?: number,
 *   maxHeight?: number, audioLang?: string, onFatal?: (why) => void }} o
 */
export function useHlsVideo(videoRef, o) {
  const { src, kind = "hls", startPosition = 0 } = o;
  const live = useRef(o);
  live.current = o;
  const hlsRef = useRef(null);
  // Times playback stalled waiting for data (this stream), for Find a better
  // stream.
  const stalls = useRef(0);
  const [levels, setLevels] = useState([]); // [{ index, height, bitrate }]
  const [level, setLevelState] = useState(-1); // chosen; -1 = auto
  const [playingLevel, setPlayingLevel] = useState(-1);
  const [audioTracks, setAudioTracks] = useState([]); // [{ id, name, lang }]
  const [audioTrack, setAudioTrackState] = useState(-1);
  const [subtitleTracks, setSubtitleTracks] = useState([]); // [{ id, name, lang }]

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;
    setLevels([]);
    setLevelState(-1);
    setPlayingLevel(-1);
    setAudioTracks([]);
    setAudioTrackState(-1);
    setSubtitleTracks([]);
    stalls.current = 0;
    const fatal = (why) => live.current.onFatal?.(why);

    if (kind === "file" || !Hls.isSupported()) {
      const onMeta = () => {
        if (startPosition > 0) video.currentTime = startPosition;
      };
      const onErr = () => fatal(`media error ${video.error?.code ?? "?"}`);
      let started = false;
      const onPlaying = () => (started = true);
      const onWaiting = () => started && stalls.current++;
      video.addEventListener("loadedmetadata", onMeta, { once: true });
      video.addEventListener("error", onErr);
      video.addEventListener("playing", onPlaying);
      video.addEventListener("waiting", onWaiting);
      video.src = src;
      video.play().catch(() => {});
      return () => {
        video.removeEventListener("loadedmetadata", onMeta);
        video.removeEventListener("error", onErr);
        video.removeEventListener("playing", onPlaying);
        video.removeEventListener("waiting", onWaiting);
        video.removeAttribute("src");
        video.load();
      };
    }

    const hls = new Hls({
      startPosition: startPosition > 0 ? startPosition : -1,
      // Our own subtitle renderer reads the cues (tracks stay "hidden").
      renderTextTracksNatively: true,
      subtitleDisplay: false,
      // Auto (no cap in Settings): no higher than the screen can show, so a
      // 4K master doesn't stream 4K into a 1080p TV. A manual pick still can.
      capLevelToPlayerSize: !(Number(live.current.maxHeight) > 0),
      maxBufferLength: 30,
      maxMaxBufferLength: 120,
      backBufferLength: 60,
      enableWorker: true,
    });
    hlsRef.current = hls;
    let netTries = 0;
    let mediaTries = 0;

    hls.on(Hls.Events.MANIFEST_PARSED, (_, d) => {
      const max = Number(live.current.maxHeight) || 0;
      const list = (d.levels || hls.levels || []).map((l, index) => ({
        index,
        height: l.height || 0,
        bitrate: l.bitrate || 0,
      }));
      setLevels(list);
      // A height cap: Auto never goes above it.
      if (max > 0) {
        const fit = list.filter((l) => !l.height || l.height <= max);
        if (fit.length && fit.length < list.length)
          hls.autoLevelCapping = Math.max(...fit.map((l) => l.index));
      }
      video.play().catch(() => {});
    });
    hls.on(Hls.Events.LEVEL_SWITCHED, (_, d) => {
      setPlayingLevel(d.level);
      log({ ev: "level", level: d.level });
    });
    hls.on(Hls.Events.MANIFEST_LOADED, () => log({ ev: "manifest" }));
    hls.on(Hls.Events.FRAG_LOADED, (_, d) => {
      if (d.frag?.sn <= 2 || d.frag?.sn === "initSegment")
        log({
          ev: "frag",
          sn: d.frag?.sn,
          level: d.frag?.level,
          ms: Math.round(
            (d.frag?.stats?.loading?.end || 0) -
              (d.frag?.stats?.loading?.start || 0),
          ),
        });
    });
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_, d) => {
      const tracks = (d.audioTracks || []).map((a) => ({
        id: a.id,
        name: a.name || langName(a.lang) || `Track ${a.id + 1}`,
        lang: a.lang || "",
      }));
      setAudioTracks(tracks);
      const want = (live.current.audioLang || "").toLowerCase();
      const match =
        want && tracks.find((a) => a.lang.toLowerCase().startsWith(want));
      if (match && hls.audioTrack !== match.id) hls.audioTrack = match.id;
      setAudioTrackState(hls.audioTrack);
    });
    hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_, d) => setAudioTrackState(d.id));
    hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_, d) =>
      setSubtitleTracks(
        (d.subtitleTracks || []).map((s) => ({
          id: s.id,
          name: s.name || langName(s.lang) || `Subtitles ${s.id + 1}`,
          lang: s.lang || "",
        })),
      ),
    );
    hls.on(Hls.Events.ERROR, (_, d) => {
      log({
        ev: "error",
        fatal: !!d.fatal,
        type: d.type,
        details: d.details,
        code: d.response?.code,
      });
      if (d.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) stalls.current++;
      if (!d.fatal) return;
      if (
        d.type === Hls.ErrorTypes.NETWORK_ERROR &&
        netTries < NETWORK_RETRIES
      ) {
        netTries++;
        setTimeout(
          () => hlsRef.current === hls && hls.startLoad(),
          800 * netTries,
        );
        return;
      }
      if (d.type === Hls.ErrorTypes.MEDIA_ERROR && mediaTries < MEDIA_RETRIES) {
        mediaTries++;
        if (mediaTries === 2) hls.swapAudioCodec();
        hls.recoverMediaError();
        return;
      }
      fatal(`${d.type}: ${d.details}`);
    });
    // A good stretch of playback forgives earlier hiccups.
    const forgive = () => {
      netTries = 0;
      mediaTries = 0;
    };
    hls.on(Hls.Events.FRAG_BUFFERED, forgive);

    hls.attachMedia(video);
    hls.loadSource(src);
    return () => {
      hlsRef.current = null;
      hls.destroy();
      video.removeAttribute("src");
      video.load();
    };
    // startPosition only matters when the source changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, kind, videoRef]);

  /** A quality (level index) or -1 for Auto. Keeps playing where it is. */
  const setLevel = useCallback((i) => {
    const hls = hlsRef.current;
    if (!hls) return;
    hls.currentLevel = i; // immediate switch (flushes the buffer)
    if (i < 0) hls.nextLevel = -1;
    setLevelState(i);
  }, []);

  const setAudioTrack = useCallback((id) => {
    const hls = hlsRef.current;
    if (!hls) return;
    hls.audioTrack = id;
    setAudioTrackState(id);
  }, []);

  /** Turn one of the stream's subtitle tracks on (cues load), or -1 off. */
  const setSubtitleTrack = useCallback((id) => {
    const hls = hlsRef.current;
    if (!hls) return;
    hls.subtitleTrack = id;
    hls.subtitleDisplay = false;
  }, []);

  /** The loaded cues of the stream subtitle track that's on (TextTrackCue[]). */
  const subtitleCues = useCallback(() => {
    const video = videoRef.current;
    const hls = hlsRef.current;
    if (!video || !hls || hls.subtitleTrack < 0) return null;
    const meta = hls.subtitleTracks?.[hls.subtitleTrack];
    for (const tt of Array.from(video.textTracks || [])) {
      if (tt.kind !== "subtitles" && tt.kind !== "captions") continue;
      if (meta && tt.label && meta.name && tt.label !== meta.name) continue;
      if (tt.mode === "disabled") tt.mode = "hidden";
      if (tt.mode === "showing") tt.mode = "hidden";
      return tt.cues;
    }
    return null;
  }, [videoRef]);

  /** The connection as hls.js sees it, for Find a better stream. */
  const connection = useCallback(
    () => ({
      levels,
      bandwidth: hlsRef.current?.bandwidthEstimate || 0,
      stalls: stalls.current,
      videoHeight: videoRef.current?.videoHeight || 0,
    }),
    [levels, videoRef],
  );

  return {
    connection,
    levels,
    level,
    playingLevel,
    setLevel,
    audioTracks,
    audioTrack,
    setAudioTrack,
    subtitleTracks,
    setSubtitleTrack,
    subtitleCues,
  };
}
