// ── <DirectPlayer>: our own player (Phase 4 WP2–WP6) ──────────────────────────
// Finds a stream (useHarvest: hidden source pages), plays it in the app
// window through the relay (useHlsVideo: <video> + hls.js) with our own
// controls (PlayerChrome) and menus (PlayerPanels). If no stream turns up it
// hands over to the embed player (`onFallback`) with the best page it saw.
// A stream that dies mid-play is replaced from another source at the same
// spot (MAX_RETRIES times) before the embed player is tried.
//
// Input: the player is a dialog in the app's focus engine (useDialog). While
// its controls are hidden it claims the controller and keys
// (utils/playerInput.js); while they show, the ring moves between its
// buttons as everywhere else. B / Esc: closes a menu, then a prompt, then
// hides the controls (even when paused), then leaves (progress is saved as
// it plays). X is play / pause.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CLEAN_USER_AGENT, PLAYER_SOURCES } from "../../utils/api";
import { storage, STORAGE_KEYS, secureStorage } from "../../utils/storage";
import { useHarvest } from "./useHarvest";
import { acceptStream } from "../../utils/harvest";
import {
  RECIPE_MS,
  isNowhere,
  markNowhere,
  recipeLabel,
} from "../../utils/recipeTier";
import {
  boardKeyFor,
  isDubRun,
  recordResults,
  getBoard,
  rate,
} from "../../utils/sourceCache";
import {
  MIN_QUALITIES,
  BETTER_MS,
  bestCandidate,
  isTop,
  pickBetter,
  compareCap,
  currentStream,
  speedTest,
} from "../../utils/betterStream";
import { useHlsVideo } from "./useHlsVideo";
import {
  claimPreSearch,
  releasePreSearch,
  requestPreSearch,
  getPreSearch,
  onPreSearch,
  preSearchOn,
  PRESEARCH_NEXT_AT,
} from "./preSearch";
import {
  evaluateProgressSample,
  initialProgressState,
  resumeTarget,
} from "./progress";
import { useDialog } from "../../utils/useDialog";
import {
  setGamepadFocus,
  clearGamepadFocus,
  getGamepadFocus,
} from "../../utils/focusEngine";
import { getInputDevice } from "../../utils/inputDevice";
import { isTextField } from "../../utils/osk";
import {
  padButtonAction,
  padDirAction,
  keyAction,
} from "../../utils/playerInput";
import {
  parseSubtitles,
  fromTextTrackCues,
  cueTextAt,
} from "../../utils/subtitleCues";
import {
  readDiscordRpcSettings,
  sendWatchingActivity,
} from "../../utils/discordPresence";
import PlayerChrome from "./PlayerChrome";
import {
  AvPanel,
  EpisodesPanel,
  MorePanel,
  PanelPlayPause,
} from "./PlayerPanels";
import {
  readSubStyle,
  subStyleCss,
  qualityCap,
  stillWatchingAfter,
  alwaysSubsLang,
  langMatches,
  guessSubLang,
} from "./playerPrefs";

const label = (id) =>
  recipeLabel(id) ?? PLAYER_SOURCES.find((s) => s.id === id)?.label ?? id;

// Find a better stream's steps, in the harvest log (window.__lbxHarvestLog).
const logBetter = (entry) => {
  const l = (window.__lbxHarvestLog ||= []);
  l.push({ at: Date.now(), ...entry });
  if (l.length > 80) l.splice(0, l.length - 80);
};

const toggleWindowFullscreen = async () => {
  const s = await window.electron?.getFullscreen?.().catch(() => null);
  if (s) window.electron.setFullscreen(!s.active);
};

const HIDE_AFTER_MS = 3000;
const MAX_RETRIES = 4; // sources can share a CDN that rate-limits us
const TICK_MS = 1000;
const SAVE_EVERY_TICKS = 5;
// "Still watching?" counts episodes that started with no input since the
// one before (shared across remounts within a run).
const autoRun = { count: 0, lastInput: Date.now(), lastStart: 0 };

/**
 * @param props.runKey        what's playing (title + episode)
 * @param props.getTargets    async () => [{ id, url, cleanUa }]
 * @param props.runtimeS      TMDB runtime (content check, resume fallback)
 * @param props.partition     the profile's player partition
 * @param props.titleKey      series-level key (memory, subtitle offset)
 * @param props.title         the show / movie
 * @param props.subtitle      "S1 · E2 · Name" for episodes
 * @param props.backdrop      image URL behind "Finding a stream…"
 * @param props.posterUrl     for Discord
 * @param props.progressKey / progressResetKey / resumeAt / watchedThreshold
 *   / onSaveProgress / onMarkWatched / onSample / onProgressSaved
 * @param props.onExit        leave the player
 * @param props.onFallback    (sourceId | null) => use the embed player
 * @param props.skipSegments  AniSkip { intro?, outro?, mode: auto|manual }
 * @param props.upNext        { title, label, still, seconds, onPlay,
 *   onCancel } while the next-episode countdown runs
 * @param props.nextEpisode   { label, onPlay } (the Next button), or null
 * @param props.episodes      { seasons: [{ number, title }], season,
 *   list: [{ number, title, still, progress, current, disabled }],
 *   onSeason(n), onPick(number) }
 * @param props.subtitleQuery { tmdbId, mediaType, season?, episode? }
 * @param props.dub           { mode: "sub"|"dub", onToggle } (anime)
 * @param props.download / onDownload / onGoToDownload
 * @param props.controlRef    set to { mode: "direct", seek(s) } while playing
 * @param props.onStream      (url) => the found stream's own URL (Download)
 * @param props.animeResolve  { title, seasonNumber, episodeNumber, isMovie? }
 *   for HiAnime's resolver (anime only)
 * @param props.preSearchNext { runKey, getTargets, runtimeS, titleKey } for
 *   the next episode: its search starts once PRESEARCH_NEXT_AT has played
 */
export default function DirectPlayer(props) {
  const {
    runKey,
    getTargets,
    runtimeS,
    partition,
    titleKey,
    title,
    subtitle,
    backdrop,
    onExit,
    onFallback,
    controlRef,
    episodes,
    upNext,
    nextEpisode,
    skipSegments,
  } = props;
  const { t } = useTranslation();
  const live = useRef({});
  live.current = props;

  // ── Finding a stream ────────────────────────────────────────────────
  const [targets, setTargets] = useState(null); // { key, list }
  const [found, setFound] = useState(null); // { key, relayId, url, info, sourceId, subs, startAt }
  // A stream that dies mid-play: search the other sources again and carry on
  // from the same spot (WP8). { run, n, exclude: [sourceId], at: seconds }
  const [retry, setRetry] = useState(null);
  const retryNow = retry?.run === runKey ? retry : null;
  const searchKey = retryNow ? `${runKey}#retry${retryNow.n}` : runKey;
  const finding = !found || found.key !== searchKey;

  // A stream found (by our search, the pre-search or HiAnime's resolver) for
  // the search `key`: play it from the resume point.
  const takeFound = (f, key) => {
    const c = live.current;
    const duration = f.info?.durationS || c.runtimeS || 0;
    const startAt =
      c.retryAt ??
      resumeTarget({ currentTime: 0, duration }, c.resumeAt, {
        watchedThreshold: c.watchedThreshold,
      }) ??
      0;
    setFound((prev) => {
      if (prev?.key === key) {
        // Already have one for this search: keep it.
        if (prev.relayId !== f.relayId) window.electron.relay.close(f.relayId);
        return prev;
      }
      if (prev?.relayId && prev.relayId !== f.relayId)
        window.electron.relay.close(prev.relayId);
      return { ...f, key, startAt };
    });
    c.onStream?.(f.originalUrl);
  };

  // The pre-search (preSearch.js) for this title: its stream plays at once,
  // or, still searching, our search leaves its page's source to it.
  // { key, ids } while it's still searching for runKey.
  const [preWait, setPreWait] = useState(null);
  const claimed = useRef(null); // { key, pre } (a remount mustn't claim twice)
  useEffect(() => {
    if (claimed.current?.key !== runKey)
      claimed.current = { key: runKey, pre: claimPreSearch(runKey) };
    const pre = claimed.current.pre;
    if (pre?.found) {
      takeFound(pre.found, runKey);
      setPreWait(null);
      return;
    }
    if (!pre) {
      setPreWait(null);
      return;
    }
    setPreWait({ key: runKey, ids: pre.activeIds });
    const check = () => {
      // (Gave up: our search is already on the other sources. Its list
      // stays as it is, or the run would start over.)
      const j = getPreSearch();
      if (!j || j.runKey !== runKey || j.status !== "found") return;
      const got = claimPreSearch(runKey);
      if (got?.found && live.current.searchKey === runKey)
        takeFound(got.found, runKey);
      else if (got?.found) window.electron.relay.close(got.found.relayId);
    };
    const off = onPreSearch(check);
    check();
    return () => {
      off();
      releasePreSearch(runKey);
    };
  }, [runKey]);

  useEffect(() => {
    let alive = true;
    setTargets(null);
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

  const searchTargets = useMemo(() => {
    if (targets?.key !== runKey) return null;
    if (!retryNow) {
      const pre = preWait?.key === runKey ? preWait.ids : [];
      return pre.length
        ? targets.list.filter((x) => !pre.includes(x.id))
        : targets.list;
    }
    return targets.list.filter((x) => !retryNow.exclude.includes(x.id));
  }, [targets, runKey, retryNow, preWait]);
  live.current.searchKey = searchKey;
  live.current.retryAt = retryNow?.at ?? null;

  const boardKey = boardKeyFor(
    titleKey,
    !!props.animeResolve && isDubRun(runKey),
  );
  const harvest = useHarvest({
    runKey: finding && searchTargets?.length ? searchKey : null,
    targets: searchTargets,
    runtimeS,
    partition,
    boardKey,
    maxHeight: 0, // hls.js caps instead (so Quality can still go higher)
    onFound: (f) => {
      const key = live.current.searchKey;
      if (key === runKey) releasePreSearch(runKey); // ours won
      takeFound(f, key);
    },
    onGiveUp: ({ candidate }) => startRecipes(candidate),
  });

  // ── The recipe tier (F3): FMHY sites by URL pattern, after the sources ──
  // Their own time limit; same board (as fmhy:<site>). None of them playing
  // it is remembered for a few hours, so a reopen goes straight on to the
  // web player. { key, list, candidate } for the search `key`.
  const [recipes, setRecipes] = useState(null);
  const recipesRef = useRef(null);
  recipesRef.current = recipes;
  const startRecipes = (candidate) => {
    const c = live.current;
    const key = c.searchKey;
    const dub = isDubRun(runKey);
    let list = [];
    if (c.getRecipeTargets && !dub && (retryNow || !isNowhere(runKey))) {
      try {
        list = (c.getRecipeTargets() || []).filter(
          (x) => x?.url && !retryNow?.exclude.includes(x.id),
        );
      } catch {}
    }
    if (!list.length) return c.onFallback?.(candidate);
    setRecipes({ key, list, candidate });
  };
  const recipeOn = finding && recipes?.key === searchKey;
  const recipeRun = useHarvest({
    runKey: recipeOn ? `${searchKey}#recipes` : null,
    targets: recipeOn ? recipes.list : null,
    runtimeS,
    partition,
    boardKey,
    maxHeight: 0,
    totalMs: RECIPE_MS,
    onFound: (f) => takeFound(f, live.current.searchKey),
    onGiveUp: () => {
      const r = recipesRef.current;
      if (r?.key === runKey) markNowhere(runKey); // (not after a retry)
      live.current.onFallback?.(r?.candidate ?? null);
    },
  });

  // Anime: HiAnime's own resolver runs next to the page search (it has no
  // embed page to search); whichever usable stream comes first plays.
  const animeResolve = props.animeResolve;
  const dubMode = props.dub?.mode || "sub";
  useEffect(() => {
    if (!finding || !animeResolve || !window.electron?.resolveHiAnime) return;
    if (retryNow?.exclude.includes("hianime")) return;
    let alive = true;
    const key = searchKey;
    (async () => {
      const res = await window.electron
        .resolveHiAnime({ ...animeResolve, translationType: dubMode })
        .catch(() => null);
      if (!alive || !res?.ok || !res.url) return;
      const kind = res.isDirectMp4 ? "file" : "hls";
      const opened = await window.electron.relay
        .open({
          url: res.url,
          partition,
          kind,
          referer: res.referer || "https://hianime.at/",
        })
        .catch(() => null);
      if (!alive || !opened?.ok) return;
      const info = await window.electron.relay
        .info(opened.id)
        .catch(() => null);
      if (!alive || !acceptStream(info, live.current.runtimeS).ok) {
        window.electron.relay.close(opened.id);
        return;
      }
      if (live.current.searchKey !== key) {
        window.electron.relay.close(opened.id);
        return;
      }
      takeFound(
        {
          sourceId: "hianime",
          relayId: opened.id,
          url: opened.url,
          originalUrl: res.url,
          info,
          subs: res.subtitle ? [res.subtitle] : [],
        },
        key,
      );
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per run
  }, [finding, searchKey]);

  // Leaving: the relay forgets the stream.
  const relayRef = useRef(null);
  relayRef.current = found?.relayId;
  useEffect(
    () => () => {
      if (relayRef.current) window.electron?.relay?.close(relayRef.current);
    },
    [],
  );

  // ── Playback ────────────────────────────────────────────────────────
  const videoRef = useRef(null);
  const active = !finding;
  const [failed, setFailed] = useState(null);
  const hls = useHlsVideo(videoRef, {
    src: active ? found.url : null,
    kind: found?.info?.file ? "file" : "hls",
    startPosition: found?.startAt || 0,
    maxHeight: qualityCap(),
    audioLang: storage.get(STORAGE_KEYS.PLAYER_AUDIO_ORIGINAL)
      ? ""
      : storage.get(STORAGE_KEYS.TMDB_LANG)?.split?.("-")[0] || "",
    onFatal: (why) => {
      // The stream died. Look for another source and carry on from here
      // (up to MAX_RETRIES times per title); after that, or when no other
      // source is left, the embed player takes over with this source's page
      // (it may still play there).
      const dead = found?.sourceId ?? null;
      // A stream that dies counts against its source for this show.
      if (dead && dead !== "hianime")
        recordResults(boardKey, [{ id: dead, ok: false }]);
      const prev = retryNow;
      const exclude = [...new Set([...(prev?.exclude || []), dead])].filter(
        Boolean,
      );
      const left = (targets?.list || []).filter(
        (x) => !exclude.includes(x.id),
      ).length;
      const anime = !!live.current.animeResolve && !exclude.includes("hianime");
      if ((prev?.n || 0) < MAX_RETRIES && (left > 0 || anime)) {
        const at = videoRef.current?.currentTime || found?.startAt || 0;
        setRetry({ run: runKey, n: (prev?.n || 0) + 1, exclude, at });
        return;
      }
      setFailed(why);
      live.current.onFallback?.(dead);
    },
  });
  useEffect(() => setFailed(null), [found?.url]);
  // An empty retry list (every other source was already left out): hand over.
  useEffect(() => {
    if (
      retryNow &&
      searchTargets &&
      !searchTargets.length &&
      !props.animeResolve
    )
      live.current.onFallback?.(retryNow.exclude.at(-1) ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per retry
  }, [retryNow, searchTargets]);

  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [paused, setPaused] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(() => {
    const raw = storage.get(STORAGE_KEYS.PLAYER_VOLUME);
    const v = Number(raw);
    return raw != null && Number.isFinite(v) && v >= 0 && v <= 1 ? v : 1;
  });
  const [muted, setMuted] = useState(
    () => !!storage.get(STORAGE_KEYS.PLAYER_MUTED),
  );
  const [flash, setFlash] = useState(null); // { text, at }

  // ── Find a better stream (S3) ───────────────────────────────────────
  // Gear panel › Find a better stream: the other sources' pages are
  // searched (not stopping at the first stream) while this one keeps
  // playing. Each stream found gets a short speed test, and the best one,
  // if it beats what's playing (utils/betterStream.js), takes over at the
  // same spot. Only when asked; "Minimum quality" (the row under it, this
  // device) only applies here.
  const [betterMin, setBetterMin] = useState(() => {
    const v = Number(storage.get(STORAGE_KEYS.PLAYER_BETTER_MIN));
    return MIN_QUALITIES.includes(v) ? v : 0;
  });
  const cycleBetterMin = () => {
    const i = MIN_QUALITIES.indexOf(betterMin);
    const v = MIN_QUALITIES[(i + 1) % MIN_QUALITIES.length];
    setBetterMin(v);
    storage.set(STORAGE_KEYS.PLAYER_BETTER_MIN, v);
  };
  // { key (the search it's for), n, sourceId (playing when asked) }
  const [better, setBetter] = useState(null);
  // The run's working state: { n, best, pending: Set, found, done }
  const betterRef = useRef(null);
  const betterSeq = useRef(0);
  const betterOn = !!better && better.key === searchKey && !finding;
  const betterTargets = useMemo(
    () =>
      betterOn
        ? (targets?.list || []).filter((x) => x.id !== better.sourceId)
        : null,
    [betterOn, targets, better],
  );
  const betterOpts = () => ({
    min: betterMin,
    cap: compareCap(qualityCap()),
  });
  const closeRelay = (id) => id && window.electron?.relay?.close(id);
  const betterCandidate = (f) => {
    const b = betterRef.current;
    if (!b || b.done) return closeRelay(f.relayId);
    const p = (
      f.info?.file
        ? Promise.resolve({ height: 0, x: null })
        : speedTest(f.url, { cap: betterOpts().cap })
    ).then((s) => {
      const cand = {
        ...f,
        height: s.height || 0,
        x: s.x ?? null,
        rate: rate(getBoard(boardKey)[f.sourceId]),
      };
      logBetter({ event: "better-test", source: f.sourceId, ...s });
      if (s.error || b.done) return closeRelay(f.relayId);
      b.found++;
      const keep = bestCandidate(
        b.best ? [b.best, cand] : [cand],
        betterOpts(),
      );
      const drop = keep === cand ? b.best : cand;
      b.best = keep;
      if (drop) closeRelay(drop.relayId);
      // As good as it gets: no need to wait for the other pages.
      if (isTop(keep, betterOpts())) betterDone();
    });
    b.pending.add(p);
    p.finally(() => b.pending.delete(p));
  };
  const betterDone = async () => {
    const b = betterRef.current;
    if (!b || b.done) return;
    b.done = true;
    await Promise.all([...b.pending]);
    if (betterRef.current !== b) return closeRelay(b.best?.relayId);
    betterRef.current = null;
    setBetter(null);
    const opts = betterOpts();
    const cur = currentStream(hls.connection(), opts.cap);
    const pick = b.best ? pickBetter(cur, [b.best], opts) : null;
    logBetter({
      event: "better-done",
      current: cur,
      best: b.best && {
        source: b.best.sourceId,
        height: b.best.height,
        x: b.best.x,
      },
      switched: !!pick,
    });
    if (!pick || live.current.searchKey !== b.key) {
      closeRelay(b.best?.relayId);
      setFlash({
        text: t(
          b.found ? "player.direct.betterNone" : "player.direct.betterNoOther",
        ),
        at: Date.now(),
      });
      return;
    }
    const at = videoRef.current?.currentTime || 0;
    setFound((prev) => {
      if (!prev || prev.key !== b.key) {
        closeRelay(pick.relayId);
        return prev;
      }
      if (prev.relayId && prev.relayId !== pick.relayId)
        closeRelay(prev.relayId);
      return { ...pick, key: prev.key, startAt: at };
    });
    live.current.onStream?.(pick.originalUrl);
    // Chosen over the others: one more success for this show.
    recordResults(boardKey, [
      { id: pick.sourceId, ok: true, height: pick.height || undefined },
    ]);
    setFlash({
      text: pick.height
        ? t("player.direct.betterSwitched", {
            height: pick.height,
            source: label(pick.sourceId),
          })
        : t("player.direct.betterSwitchedTo", { source: label(pick.sourceId) }),
      at: Date.now(),
    });
  };
  const startBetter = () => {
    if (finding || betterRef.current) return;
    const n = ++betterSeq.current;
    betterRef.current = {
      n,
      key: searchKey,
      best: null,
      pending: new Set(),
      found: 0,
      done: false,
    };
    setBetter({ key: searchKey, n, sourceId: found.sourceId });
    logBetter({ event: "better-start", from: found.sourceId });
  };
  const betterRun = useHarvest({
    runKey:
      betterOn && betterTargets?.length
        ? `${searchKey}#better${better.n}`
        : null,
    targets: betterTargets,
    runtimeS,
    partition,
    boardKey,
    maxHeight: 0,
    collect: true,
    totalMs: BETTER_MS,
    onFound: (f) => betterCandidate(f),
    onGiveUp: () => betterDone(),
  });
  // No other source to try: done at once.
  useEffect(() => {
    if (betterOn && betterTargets && !betterTargets.length) betterDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- per run
  }, [betterOn, betterTargets]);
  // Another episode / a retry / leaving: the search stops, its best goes.
  useEffect(() => {
    if (betterRef.current && betterRef.current.key !== searchKey) {
      betterRef.current.done = true;
      closeRelay(betterRef.current.best?.relayId);
      betterRef.current = null;
      setBetter(null);
    }
  }, [searchKey]);
  useEffect(
    () => () => {
      const b = betterRef.current;
      if (b) {
        b.done = true;
        closeRelay(b.best?.relayId);
      }
    },
    [],
  );

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
    storage.set(STORAGE_KEYS.PLAYER_VOLUME, volume);
    storage.set(STORAGE_KEYS.PLAYER_MUTED, muted);
  }, [volume, muted]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => setTime(v.currentTime);
    const onDur = () =>
      setDuration(Number.isFinite(v.duration) ? v.duration : 0);
    const onPlay = () => setPaused(false);
    const onPause = () => setPaused(true);
    const onWait = () => setBuffering(true);
    const onGo = () => setBuffering(false);
    const onProg = () => {
      const b = v.buffered;
      for (let i = 0; i < b.length; i++)
        if (b.start(i) <= v.currentTime + 0.5 && b.end(i) >= v.currentTime) {
          setBuffered(b.end(i));
          return;
        }
    };
    const onEnd = () => {
      if (!live.current.upNext) live.current.onExit?.();
    };
    const map = {
      timeupdate: onTime,
      durationchange: onDur,
      loadedmetadata: onDur,
      play: onPlay,
      playing: onGo,
      pause: onPause,
      waiting: onWait,
      canplay: onGo,
      progress: onProg,
      ended: onEnd,
    };
    for (const [k, f] of Object.entries(map)) v.addEventListener(k, f);
    return () => {
      for (const [k, f] of Object.entries(map)) v.removeEventListener(k, f);
    };
  }, []);

  const video = () => videoRef.current;
  const seekTo = useCallback((s) => {
    const v = videoRef.current;
    if (!v) return;
    const d = Number.isFinite(v.duration) ? v.duration : Infinity;
    v.currentTime = Math.max(0, Math.min(d - 0.5, s));
    setTime(v.currentTime);
  }, []);
  const seekBy = (by) => seekTo((video()?.currentTime || 0) + by);
  const togglePause = () => {
    const v = video();
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  // ── Progress (one contract with the embed player, §7.5) ─────────────
  const progressState = useRef(initialProgressState());
  useEffect(() => {
    progressState.current = initialProgressState();
  }, [props.progressKey, props.progressResetKey]);

  const nextAsked = useRef(null);
  useEffect(() => {
    if (!active) return;
    let ticks = 0;
    const timer = setInterval(() => {
      const v = videoRef.current;
      const c = live.current;
      if (!v || !(v.duration > 0) || !Number.isFinite(v.duration)) return;
      const sample = {
        currentTime: v.currentTime,
        duration: v.duration,
        recentUserSeek: false,
        lastUserSeekTo: null,
      };
      c.onSample?.(sample);
      // Most of it played: find the next episode's stream now.
      const next = c.preSearchNext;
      if (
        next?.runKey &&
        nextAsked.current !== next.runKey &&
        v.currentTime >= v.duration * PRESEARCH_NEXT_AT &&
        preSearchOn("next")
      ) {
        nextAsked.current = next.runKey;
        requestPreSearch({ ...next, reason: "next" });
      }
      if (v.paused || ++ticks % SAVE_EVERY_TICKS !== 0 || !c.progressKey)
        return;
      const r = evaluateProgressSample(sample, progressState.current, {
        now: Date.now(),
        skipResetGuard: true, // we own the player: no bogus resets
        watchedThreshold: c.watchedThreshold,
      });
      if (r.kind !== "save") return;
      if (!r.finished) {
        c.onSaveProgress?.(c.progressKey, r.pct, {
          seconds: r.seconds,
          duration: v.duration,
        });
        storage.set("dlTime_" + c.progressKey, r.seconds);
      }
      if (r.markWatched) c.onMarkWatched?.(c.progressKey);
      c.onProgressSaved?.({ remaining: r.remaining, duration: v.duration });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [active, runKey]);

  // The page's handle (TVPage's AniSkip seeks, anything else).
  useEffect(() => {
    if (!controlRef) return;
    controlRef.current = active ? { mode: "direct", seek: seekTo } : null;
    return () => {
      if (controlRef) controlRef.current = null;
    };
  }, [active, controlRef, seekTo]);

  // ── Discord: driven by real playback ────────────────────────────────
  useEffect(() => {
    if (!active) return;
    const settings = readDiscordRpcSettings();
    if (!settings.enabled) return;
    const v = videoRef.current;
    sendWatchingActivity(
      {
        title,
        subtitle: paused
          ? `${t("player.direct.paused")} · ${subtitle || t("player.direct.film")}`
          : subtitle || t("player.direct.film"),
        posterUrl: props.posterUrl || null,
        startedAt: paused ? null : Date.now() - (v?.currentTime || 0) * 1000,
      },
      { ...settings, showTimestamp: settings.showTimestamp && !paused },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, paused, runKey]);

  // ── Subtitles (drawn by us) ─────────────────────────────────────────
  // choice: { kind: "off" } | { kind: "stream", id, lang } |
  //         { kind: "file", url, lang, label }
  const [subChoice, setSubChoice] = useState({ kind: "off" });
  const subChoiceRef = useRef(subChoice);
  subChoiceRef.current = subChoice;
  const subsTurnedOffRef = useRef(false); // picked Off for this stream
  const cuesRef = useRef([]);
  const [subText, setSubText] = useState("");
  const [offsets, setOffsets] = useState(
    () => storage.get(STORAGE_KEYS.PLAYER_SUB_OFFSETS) || {},
  );
  const offset = Number(offsets[titleKey]) || 0;
  const setOffset = (v) => {
    const next = { ...offsets, [titleKey]: Math.round(v * 10) / 10 };
    if (!next[titleKey]) delete next[titleKey];
    setOffsets(next);
    storage.set(STORAGE_KEYS.PLAYER_SUB_OFFSETS, next);
  };
  const [subStyle, setSubStyleState] = useState(readSubStyle);
  useEffect(() => {
    const h = () => setSubStyleState(readSubStyle());
    window.addEventListener("lbx:player-prefs", h);
    return () => window.removeEventListener("lbx:player-prefs", h);
  }, []);

  // Subtitle files the source loaded. Their language: what the URL says;
  // HiAnime's is its default track, English.
  const captured = useMemo(
    () =>
      (found?.subs || [])
        .filter((u) => !/thumb|sprite|storyboard/i.test(u))
        .map((url, i) => ({
          url,
          lang:
            guessSubLang(url) ||
            (found?.sourceId === "hianime" && i === 0 ? "en" : ""),
          label: `${t("player.direct.captured")} ${i + 1}`,
        })),
    [found?.subs, found?.sourceId, t],
  );

  const loadFileSub = useCallback(
    async (choice) => {
      setSubChoice(choice);
      cuesRef.current = [];
      const r = await window.electron
        ?.subtitleText?.({ url: choice.url, partition })
        .catch(() => null);
      if (!r?.ok) {
        setFlash({ text: t("player.direct.subFailed"), at: Date.now() });
        setSubChoice({ kind: "off" });
        return false;
      }
      cuesRef.current = parseSubtitles(r.text);
      return cuesRef.current.length > 0;
    },
    [partition, t],
  );

  const pickSub = useCallback(
    (choice) => {
      if (choice.kind !== "stream") hls.setSubtitleTrack(-1);
      if (choice.kind === "off") {
        subsTurnedOffRef.current = true; // "Always start with subtitles" leaves it off
        setSubChoice(choice);
        cuesRef.current = [];
        storage.set(STORAGE_KEYS.PLAYER_SUB_PREF, "off");
        return;
      }
      if (choice.lang) storage.set(STORAGE_KEYS.PLAYER_SUB_PREF, choice.lang);
      if (choice.kind === "stream") {
        hls.setSubtitleTrack(choice.id);
        cuesRef.current = [];
        setSubChoice(choice);
        return;
      }
      loadFileSub(choice);
    },
    [hls, loadFileSub],
  );

  // A new stream: subtitles off, then the remembered language if the
  // stream has it. "Always start with subtitles" (profile setting) uses the
  // profile's subtitle language instead, even after subtitles were turned
  // off last time.
  useEffect(() => {
    setSubChoice({ kind: "off" });
    cuesRef.current = [];
    setSubText("");
    subsTurnedOffRef.current = false;
  }, [found?.url]);
  // The stream's own track in that language first, else a file the source
  // loaded in it (HiAnime's subtitles come as a file).
  useEffect(() => {
    const pref = alwaysSubsLang() || storage.get(STORAGE_KEYS.PLAYER_SUB_PREF);
    if (!pref || pref === "off" || subChoiceRef.current.kind !== "off") return;
    if (subsTurnedOffRef.current) return;
    const tr = hls.subtitleTracks.find(
      (s) => langMatches(s.lang, pref) || langMatches(s.name, pref),
    );
    if (tr) return pickSub({ kind: "stream", id: tr.id, lang: tr.lang });
    const file = captured.find((c) => langMatches(c.lang, pref));
    if (file) pickSub({ kind: "file", ...file });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hls.subtitleTracks, captured]);

  useEffect(() => {
    if (subChoice.kind === "off") {
      setSubText("");
      return;
    }
    const timer = setInterval(() => {
      const v = videoRef.current;
      if (!v) return;
      let cues = cuesRef.current;
      if (subChoice.kind === "stream")
        cues = fromTextTrackCues(hls.subtitleCues());
      setSubText(cueTextAt(cues, v.currentTime, offset));
    }, 120);
    return () => clearInterval(timer);
  }, [subChoice, offset, hls]);

  const cycleCaptions = () => {
    const opts = [
      { kind: "off" },
      ...hls.subtitleTracks.map((s) => ({
        kind: "stream",
        id: s.id,
        lang: s.lang,
      })),
      ...captured.map((c) => ({ kind: "file", ...c })),
    ];
    const i = opts.findIndex(
      (o) =>
        o.kind === subChoice.kind &&
        (o.kind === "off" || o.id === subChoice.id || o.url === subChoice.url),
    );
    pickSub(opts[(i + 1) % opts.length]);
  };

  // Online search (SubDL / Wyzie, the profile's language).
  const [online, setOnline] = useState(null); // null | "searching" | []
  const searchOnline = async () => {
    const q = live.current.subtitleQuery;
    if (!q?.tmdbId || !window.electron?.searchSubtitles) return;
    setOnline("searching");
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
    setOnline(res?.ok ? (res.results || []).slice(0, 30) : []);
  };
  const pickOnline = async (r) => {
    const got = await window.electron
      .getSubtitleUrl({ fileId: r.file_id })
      .catch(() => null);
    if (!got?.ok) {
      setFlash({ text: t("player.direct.subFailed"), at: Date.now() });
      return;
    }
    const ok = await loadFileSub({
      kind: "file",
      url: got.url,
      lang: r.language || "",
      label: r.release || r.language || t("player.direct.online"),
    });
    if (ok) {
      if (r.language) storage.set(STORAGE_KEYS.PLAYER_SUB_PREF, r.language);
      setFlash({ text: t("player.direct.subLoaded"), at: Date.now() });
    }
  };

  // "Always start with subtitles": the stream has no track in the
  // profile's language (the effect above would have picked it by now), so
  // fetch the best online one (SubDL / Wyzie), quietly if there's none.
  const foundUrlRef = useRef(null);
  foundUrlRef.current = found?.url || null;
  useEffect(() => {
    const lang = alwaysSubsLang();
    const url = found?.url;
    const q = live.current.subtitleQuery;
    if (!url || !lang || !q?.tmdbId || !window.electron?.searchSubtitles)
      return;
    const still = () =>
      foundUrlRef.current === url &&
      subChoiceRef.current.kind === "off" &&
      !subsTurnedOffRef.current;
    const timer = setTimeout(async () => {
      if (!still()) return;
      const [subdl, wyzie] = await Promise.all([
        secureStorage.get(STORAGE_KEYS.SUBDL_API_KEY),
        secureStorage.get(STORAGE_KEYS.WYZIE_API_KEY),
      ]);
      if (!subdl && !wyzie) return;
      const res = await window.electron
        .searchSubtitles({
          ...q,
          languages: lang,
          subdlApiKey: subdl || "",
          wyzieApiKey: wyzie || "",
        })
        .catch(() => null);
      const r = res?.ok ? (res.results || [])[0] : null;
      if (!r || !still()) return;
      const got = await window.electron
        .getSubtitleUrl({ fileId: r.file_id })
        .catch(() => null);
      if (!got?.ok || !still()) return;
      const ok = await loadFileSub({
        kind: "file",
        url: got.url,
        lang: r.language || lang,
        label: r.release || r.language || t("player.direct.online"),
      });
      if (ok) setFlash({ text: t("player.direct.subLoaded"), at: Date.now() });
    }, 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found?.url]);

  // ── Prompts: skip intro / credits, Up Next, Still watching ──────────
  const [skipDismissed, setSkipDismissed] = useState(null); // "intro"|"outro"
  useEffect(() => setSkipDismissed(null), [runKey]);
  const segment = useMemo(() => {
    if (!skipSegments || skipSegments.mode === "off") return null;
    for (const kind of ["intro", "outro"]) {
      const s = skipSegments[kind];
      if (!s) continue;
      const a = Number(s.startTime);
      const b = Number(s.endTime);
      if (Number.isFinite(a) && Number.isFinite(b) && time >= a && time < b - 1)
        return { kind, end: b };
    }
    return null;
  }, [skipSegments, time]);
  const autoSkipped = useRef(new Set());
  useEffect(() => {
    if (!segment || skipSegments?.mode !== "auto") return;
    const key = `${runKey}|${segment.kind}`;
    if (autoSkipped.current.has(key)) return;
    autoSkipped.current.add(key);
    seekTo(segment.end);
    setFlash({
      text: t(
        segment.kind === "intro"
          ? "player.direct.skippedIntro"
          : "player.direct.skippedCredits",
      ),
      at: Date.now(),
    });
  }, [segment, skipSegments?.mode, runKey, seekTo, t]);
  const skipPrompt =
    segment && skipSegments?.mode === "manual" && skipDismissed !== segment.kind
      ? segment
      : null;
  const doSkip = () => {
    if (skipPrompt) seekTo(skipPrompt.end);
  };

  const [stillAsk, setStillAsk] = useState(false);
  const countedRun = useRef(null);
  useEffect(() => {
    if (!active) return;
    // Once per episode: a replaced stream (retry) isn't another start.
    if (countedRun.current === runKey) return;
    countedRun.current = runKey;
    const n = stillWatchingAfter();
    const now = Date.now();
    if (autoRun.lastStart && autoRun.lastInput < autoRun.lastStart)
      autoRun.count += 1;
    else autoRun.count = 0;
    autoRun.lastStart = now;
    if (n > 0 && autoRun.count >= n) {
      setStillAsk(true);
      videoRef.current?.pause();
    }
  }, [active, runKey]);
  // While it asks, the video stays paused, even if the stream only starts
  // after the prompt went up.
  const stillRef = useRef(false);
  stillRef.current = stillAsk;
  useEffect(() => {
    const v = videoRef.current;
    if (!stillAsk || !v) return;
    const hold = () => stillRef.current && v.pause();
    hold();
    v.addEventListener("play", hold);
    return () => v.removeEventListener("play", hold);
  }, [stillAsk]);
  const stillContinue = () => {
    autoRun.count = 0;
    autoRun.lastInput = Date.now();
    stillRef.current = false;
    setStillAsk(false);
    videoRef.current?.play().catch(() => {});
  };

  // ── Controls visibility ─────────────────────────────────────────────
  const [controls, setControls] = useState(false);
  const [panel, setPanel] = useState(null); // "av" | "episodes" | "more"
  const hideTimer = useRef(null);
  const rootRef = useRef(null);
  const playBtnRef = useRef(null);
  const promptRef = useRef(null);
  // B hid the controls while paused / buffering: they stay hidden until
  // asked for again (or the next pause).
  const [userHid, setUserHid] = useState(false);
  useEffect(() => {
    if (paused) setUserHid(false);
  }, [paused]);
  const forceShow =
    finding || ((paused || buffering) && !userHid) || !!panel || !!failed;

  const focusPlay = () => {
    const el = playBtnRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    if (getInputDevice() === "pad") setGamepadFocus(el, { scroll: false });
  };
  const showControls = (focus = true) => {
    const was = controls;
    setControls(true);
    setUserHid(false);
    // After React shows them (a hidden button can't take focus).
    if (!was && focus)
      requestAnimationFrame(() => requestAnimationFrame(focusPlay));
  };
  const hideControls = () => {
    setControls(false);
    const el = getGamepadFocus();
    if (el && rootRef.current?.contains(el) && el !== promptRef.current)
      clearGamepadFocus();
    if (promptRef.current) promptRef.current.focus({ preventScroll: true });
    else rootRef.current?.focus({ preventScroll: true });
  };
  const poke = () => {
    autoRun.lastInput = Date.now();
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (!live.current.__forceShow) hideControlsRef.current();
    }, HIDE_AFTER_MS);
  };
  // A seek shows the timeline for a moment without taking the D-pad (the
  // next ←/→ seeks again).
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef(null);
  const peekTimeline = () => {
    setPeek(true);
    clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(false), 1800);
  };
  useEffect(() => () => clearTimeout(peekTimer.current), []);
  const hideControlsRef = useRef(hideControls);
  hideControlsRef.current = hideControls;
  live.current.__forceShow = forceShow;
  useEffect(() => {
    if (forceShow) clearTimeout(hideTimer.current);
    else if (controls) poke();
  }, [forceShow, controls]);
  useEffect(() => () => clearTimeout(hideTimer.current), []);
  const visible = controls || (forceShow && !stillAsk);

  // A prompt takes the focus (A presses it).
  useEffect(() => {
    if (!(skipPrompt || upNext || stillAsk)) return;
    const id = requestAnimationFrame(() => {
      const el = promptRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      if (getInputDevice() === "pad") setGamepadFocus(el, { scroll: false });
    });
    return () => cancelAnimationFrame(id);
  }, [!!skipPrompt, !!upNext, stillAsk]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Actions ─────────────────────────────────────────────────────────
  const hasEpisodes = !!episodes?.list?.length;
  const act = (a) => {
    poke();
    switch (a.type) {
      case "pause": {
        const pausing = !video()?.paused;
        togglePause();
        // Pausing: the controls come up with the ring on Play (A resumes).
        // Resuming with them hidden keeps them hidden.
        if (pausing && !controls) showControls();
        break;
      }
      case "seek":
        seekBy(a.by);
        peekTimeline();
        break;
      case "volume":
        setMuted(false);
        setVolume((v) =>
          Math.max(0, Math.min(1, Math.round((v + a.by) * 10) / 10)),
        );
        setFlash({ text: "volume", at: Date.now() });
        break;
      case "mute":
        setMuted((m) => !m);
        break;
      case "show":
        showControls();
        break;
      case "toggle":
        if (controls) hideControls();
        else showControls();
        break;
      case "av":
        setPanel("av");
        break;
      case "episodes":
        if (hasEpisodes) setPanel("episodes");
        break;
      case "next":
        live.current.nextEpisode?.onPlay?.();
        break;
      case "jump":
        if (duration > 0) seekTo((duration * a.pct) / 100);
        peekTimeline();
        break;
      case "captions":
        cycleCaptions();
        break;
      case "fullscreen":
        toggleWindowFullscreen();
        break;
      default:
    }
  };

  const repeat = useRef({ dir: null, at: 0, n: 0 });
  const onScrubber = () => {
    const el = getGamepadFocus() || document.activeElement;
    return !!el?.closest?.("[data-player-scrubber]");
  };
  const promptShowing = !!(skipPrompt || upNext || stillAsk);

  // The controls' own D-pad map. The focus engine goes by distance, and from
  // −10 / +10 the timeline is nearer than the buttons across the time, so →
  // went up to the timeline (where ←/→ scrub) and stuck. Here: ←/→ walk the
  // whole bottom row; ↑ from it goes to a prompt (Skip / Up next) if one
  // shows, else the timeline; the timeline's ↑ is Back and its ↓ the button
  // you were last on (Play at first); Back's ↓ is the timeline.
  const lastRowBtn = useRef(0);
  const chromeNav = (dir) => {
    const el = getGamepadFocus();
    const chrome = rootRef.current?.querySelector("[data-player-chrome]");
    if (!el || !chrome?.contains(el)) return false;
    const row = [
      ...chrome.querySelectorAll(".player-chrome__bottom .player-btn"),
    ].filter((b) => b.offsetParent !== null);
    const scrub = chrome.querySelector("[data-player-scrubber]");
    const back = chrome.querySelector("[data-player-back]");
    const go = (target) => {
      if (target && target !== el) {
        setGamepadFocus(target, { scroll: false });
        target.focus({ preventScroll: true });
      }
      return true;
    };
    const i = row.indexOf(el);
    if (i >= 0) {
      lastRowBtn.current = i;
      if (dir === "left") return go(row[i - 1]);
      if (dir === "right") return go(row[i + 1]);
      if (dir === "up") {
        const prompt = promptRef.current;
        return go(prompt?.isConnected ? prompt : scrub || back);
      }
      return true; // down: nothing below the row
    }
    if (el === scrub) {
      if (dir === "up") return go(back);
      if (dir === "down")
        return go(row[Math.min(lastRowBtn.current, row.length - 1)] || row[0]);
      return false; // ←/→ scrub (padDirAction)
    }
    if (el === back) {
      if (dir === "down") return go(scrub || row[0]);
      return true;
    }
    return false;
  };

  // B / Esc: menu (its own dialog) → prompt → controls → leave.
  const onClose = () => {
    poke();
    if (stillAsk) {
      live.current.onExit?.();
      return;
    }
    if (skipPrompt) {
      setSkipDismissed(skipPrompt.kind);
      return;
    }
    if (upNext) {
      upNext.onCancel?.();
      return;
    }
    if (visible && !finding && !failed) {
      setUserHid(true);
      hideControls();
      return;
    }
    live.current.onExit?.();
  };

  const dialogRef = useDialog(onClose, {
    zIndex: false,
    autoFocus: false,
    onPadButton: (i) => {
      // A on a prompt (Still watching?, Up Next, Skip) presses its focused
      // button straight away, even with no ring showing yet: it appears
      // after a long stretch of no input, and a first A that only shows the
      // ring would look like it did nothing.
      if (i === 0 && promptShowing && !getGamepadFocus()) {
        const el = promptRef.current;
        if (el?.isConnected) {
          el.click();
          return true;
        }
      }
      if (finding || stillAsk) return false;
      poke();
      const a = padButtonAction(i, {
        controls: visible,
        prompt: promptShowing,
        hasEpisodes,
      });
      if (!a) return false;
      act(a);
      return true;
    },
    onPadDirection: (dir) => {
      if (finding || stillAsk) return false;
      poke();
      const now = performance.now();
      const r = repeat.current;
      r.n = r.dir === dir && now - r.at < 400 ? r.n + 1 : 0;
      r.dir = dir;
      r.at = now;
      if (visible && !panel && chromeNav(dir)) return true;
      const a = padDirAction(dir, {
        controls: visible,
        prompt: promptShowing,
        scrubber: onScrubber(),
        repeat: r.n,
      });
      if (!a) return false;
      act(a);
      return true;
    },
  });
  const setRoot = (el) => {
    rootRef.current = el;
    dialogRef(el);
  };

  // Keys (capture: before the app's arrow-key focus moves).
  useEffect(() => {
    const onKey = (e) => {
      if (finding || stillAsk || panel) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (isTextField(e.target)) return;
      const root = rootRef.current;
      if (!root || !root.isConnected) return;
      poke();
      const a = keyAction(e.key, e.shiftKey, {
        controls: visible,
        scrubber: !!e.target?.closest?.("[data-player-scrubber]"),
        hasEpisodes,
        hasNext: !!live.current.nextEpisode,
        onButton: e.target?.tagName === "BUTTON",
      });
      if (!a) {
        // Any other key shows the controls (arrows then move the focus).
        if (!visible && /^Arrow/.test(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          showControls();
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      act(a);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  // Focus starts on the player (keys reach it) once it's playing.
  useEffect(() => {
    if (active) rootRef.current?.focus({ preventScroll: true });
  }, [active]);

  const triedAll = [...harvest.tried, ...(recipeOn ? recipeRun.tried : [])];
  const status = finding
    ? triedAll.length
      ? t("player.direct.findingTried", {
          sources: [...new Set(triedAll)].map(label).join(", "),
        })
      : null
    : null;

  return (
    <div
      ref={setRoot}
      className={`player-direct${visible ? " player-direct--ui" : ""}`}
      data-direct-stage={finding ? "finding" : "playing"}
      data-direct-source={finding ? undefined : found.sourceId}
      data-direct-relay={finding ? undefined : found.relayId}
      tabIndex={-1}
      onMouseMove={() => {
        if (finding) return;
        poke();
        if (!controls) showControls(false);
      }}
    >
      {betterOn && (
        <div
          className="player-osd player-osd--better"
          data-better-status
          role="status"
        >
          <span className="player-direct__spinner" />
          {t("player.direct.betterSearching", {
            n: betterRun.tried.length,
            total: betterTargets?.length || 0,
          })}
        </div>
      )}
      {/* The source pages being searched: invisible, muted */}
      <div className="player-direct__pages" aria-hidden="true">
        {betterRun.slots.map((s) => (
          <webview
            key={s.key}
            ref={betterRun.bind(s.key)}
            data-better={s.id}
            src={s.url}
            partition={partition}
            useragent={s.cleanUa ? CLEAN_USER_AGENT : undefined}
            allowpopups="false"
            sandbox="allow-scripts allow-same-origin allow-forms"
            tabIndex={-1}
          />
        ))}
        {recipeRun.slots.map((s) => (
          <webview
            key={s.key}
            ref={recipeRun.bind(s.key)}
            data-harvest={s.id}
            data-recipe={s.id}
            src={s.url}
            partition={partition}
            useragent={s.cleanUa ? CLEAN_USER_AGENT : undefined}
            allowpopups="false"
            sandbox="allow-scripts allow-same-origin allow-forms"
            tabIndex={-1}
          />
        ))}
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

      <video
        ref={videoRef}
        className="player-direct__video"
        data-direct-video
        playsInline
        onClick={() => {
          poke();
          togglePause();
        }}
        onDoubleClick={() => toggleWindowFullscreen()}
      />

      {subText && (
        <div
          className="player-direct__subs"
          data-direct-subs
          style={subStyleCss(subStyle, visible)}
        >
          {subText.split("\n").map((line, i) => (
            <span key={i}>{line}</span>
          ))}
        </div>
      )}

      {finding && (
        <div className="player-direct__finding" data-direct-finding>
          {backdrop && (
            <div
              className="player-direct__backdrop"
              style={{ backgroundImage: `url("${backdrop}")` }}
            />
          )}
          <div className="player-direct__finding-panel">
            <div className="player-direct__title">{title}</div>
            {subtitle && <div className="player-direct__sub">{subtitle}</div>}
            <div className="player-direct__status" data-direct-status>
              <span className="player-direct__spinner" />
              {retryNow
                ? t("player.direct.findingAgain")
                : t("player.direct.finding")}
            </div>
            {status && <div className="player-direct__tried">{status}</div>}
            <div className="player-direct__actions">
              <button
                type="button"
                className="btn btn-ghost"
                data-direct-stop
                data-autofocus
                onClick={() => onExit?.()}
              >
                {t("player.direct.stop")}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                data-direct-use-web
                onClick={() => onFallback?.(null)}
              >
                {t("player.direct.useWeb")}
              </button>
            </div>
          </div>
        </div>
      )}

      {active && buffering && !paused && (
        <div className="player-direct__buffering" data-direct-buffering>
          <span className="player-direct__spinner player-direct__spinner--big" />
        </div>
      )}

      {active && (
        <PlayerChrome
          visible={visible}
          peek={peek && !visible}
          title={title}
          subtitle={subtitle}
          time={time}
          duration={duration}
          buffered={buffered}
          paused={paused}
          volume={muted ? 0 : volume}
          markers={skipSegments}
          playBtnRef={playBtnRef}
          hasEpisodes={hasEpisodes}
          nextEpisode={nextEpisode}
          onBack={() => onExit?.()}
          onPause={() => {
            poke();
            togglePause();
          }}
          onSeek={(s) => {
            poke();
            seekTo(s);
          }}
          onSeekBy={(by) => {
            poke();
            seekBy(by);
          }}
          onVolume={(v) => {
            poke();
            setMuted(false);
            setVolume(v);
          }}
          onMute={() => setMuted((m) => !m)}
          onPanel={(p) => {
            poke();
            setPanel(p);
          }}
          flash={flash}
        />
      )}

      {active && skipPrompt && (
        <button
          type="button"
          ref={promptRef}
          className="player-direct__skip"
          data-direct-skip={skipPrompt.kind}
          onClick={doSkip}
        >
          {t(
            skipPrompt.kind === "intro"
              ? "player.direct.skipIntro"
              : "player.direct.skipCredits",
          )}
        </button>
      )}

      {active && upNext && !skipPrompt && (
        <div className="player-direct__upnext" data-direct-upnext>
          {upNext.still && (
            <div
              className="player-direct__upnext-still"
              style={{ backgroundImage: `url("${upNext.still}")` }}
            />
          )}
          <div className="player-direct__upnext-body">
            <div className="player-direct__upnext-kicker">
              {upNext.seconds > 0
                ? t("player.direct.upNextIn", { seconds: upNext.seconds })
                : t("player.direct.upNext")}
            </div>
            <div className="player-direct__upnext-label">{upNext.label}</div>
            {upNext.title && (
              <div className="player-direct__upnext-title">{upNext.title}</div>
            )}
            <div className="player-direct__actions">
              <button
                type="button"
                ref={promptRef}
                className="btn btn-primary"
                data-direct-upnext-play
                onClick={() => {
                  autoRun.lastInput = Date.now();
                  upNext.onPlay?.();
                }}
              >
                {t("player.direct.playNow")}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                data-direct-upnext-cancel
                onClick={() => upNext.onCancel?.()}
              >
                {t("player.direct.cancel")}
              </button>
            </div>
          </div>
        </div>
      )}

      {active && stillAsk && (
        <div className="player-direct__still" data-direct-still role="dialog">
          <div className="player-direct__title">
            {t("player.direct.stillTitle")}
          </div>
          <div className="player-direct__sub">{subtitle || title}</div>
          <div className="player-direct__actions">
            <button
              type="button"
              ref={promptRef}
              className="btn btn-primary"
              data-direct-still-continue
              onClick={stillContinue}
            >
              {t("player.direct.stillContinue")}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              data-direct-still-back
              onClick={() => onExit?.()}
            >
              {t("player.direct.stillBack")}
            </button>
          </div>
        </div>
      )}

      <PanelPlayPause.Provider value={togglePause}>
        {panel === "av" && (
          <AvPanel
            onClose={() => setPanel(null)}
            dub={props.dub}
            subtitleTracks={hls.subtitleTracks}
            captured={captured}
            subChoice={subChoice}
            onSub={pickSub}
            canSearch={!!props.subtitleQuery?.tmdbId}
            online={online}
            onSearch={searchOnline}
            onOnline={pickOnline}
            offset={offset}
            onOffset={setOffset}
            audioTracks={hls.audioTracks}
            audioTrack={hls.audioTrack}
            onAudio={hls.setAudioTrack}
            videoHeight={videoRef.current?.videoHeight || 0}
            levels={hls.levels}
            level={hls.level}
            playingLevel={hls.playingLevel}
            onLevel={hls.setLevel}
            better={{
              searching: betterOn,
              onFind: () => {
                setPanel(null);
                startBetter();
              },
              min: betterMin,
              onMin: cycleBetterMin,
            }}
          />
        )}
        {panel === "episodes" && hasEpisodes && (
          <EpisodesPanel
            onClose={() => setPanel(null)}
            episodes={episodes}
            onPick={(n) => {
              setPanel(null);
              autoRun.lastInput = Date.now();
              episodes.onPick?.(n);
            }}
          />
        )}
        {panel === "more" && (
          <MorePanel
            onClose={() => setPanel(null)}
            onPip={() => {
              setPanel(null);
              videoRef.current?.requestPictureInPicture?.().catch(() => {});
            }}
            download={props.download}
            onDownload={() => {
              setPanel(null);
              if (props.download) props.onGoToDownload?.(props.download.id);
              else props.onDownload?.();
            }}
            onExternal={async () => {
              setPanel(null);
              const r = await window.electron
                ?.openStreamExternal?.({
                  url: found?.originalUrl,
                  title: subtitle ? `${title} · ${subtitle}` : title,
                  subtitles: [],
                })
                .catch(() => null);
              setFlash({
                text: r?.ok
                  ? t("player.direct.openedExternal")
                  : r?.error || t("player.direct.externalFailed"),
                at: Date.now(),
              });
            }}
          />
        )}
      </PanelPlayPause.Provider>
    </div>
  );
}
