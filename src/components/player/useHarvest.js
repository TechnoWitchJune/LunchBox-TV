// ── Finding a stream for our player (Phase 4) ─────────────────────────────────
// Loads the sources' pages in hidden, muted <webview>s, a few at once, and
// takes the first stream one of them requests that checks out (relay.info +
// acceptStream: it loads, and it's as long as the title). Pages get a play
// nudge and a centre click if they sit idle. The rules (order, limits, the
// content check) are in utils/harvest.js.
//
// The page that played a video but gave no stream we can use is remembered as
// the best one to show in the embed player if nothing usable turns up.
//
// Each run's results go on the show's board (utils/sourceCache.js), which
// orders the next search: the winner a success with its time; a page that
// loaded and gave nothing usable a failure; one that didn't load, timed out
// loading or was turned away (429, 5xx) half a failure. Pages still going
// when another won count for nothing, and nor does a run where no page
// loaded at all (the network, not the sources).
//
// Used by the player (DirectPlayer) and by the pre-search (PreSearchHost:
// one page at a time, before Play).

import { useCallback, useEffect, useRef, useState } from "react";
import {
  PARALLEL,
  EXTRA_AT,
  SOURCE_MS,
  TOTAL_MS,
  NUDGE_AT,
  harvestOrder,
  recordAttempt,
  acceptStream,
  isCandidateUrl,
  wrongTitle,
} from "../../utils/harvest";
import { storage, STORAGE_KEYS } from "../../utils/storage";
import {
  getBoard,
  recordResults,
  TRANSIENT_WEIGHT,
} from "../../utils/sourceCache";

const TICK_MS = 1000;
let runSeq = 0;

/** The stream's best working height (p), or null. */
const bestHeight = (info) => {
  const hs = (info?.variants || [])
    .filter((v) => v.ok !== false && v.height > 0)
    .map((v) => v.height);
  return hs.length ? Math.max(...hs) : null;
};
const MASTER_WAIT_MS = 1500; // a variant playlist waits this long for its master

// What the search did, newest last (for the UI tests and for debugging a
// source that stopped working): window.__lbxHarvestLog.
const LOG_MAX = 80;
function log(entry) {
  const l = (window.__lbxHarvestLog ||= []);
  l.push({ at: Date.now(), ...entry });
  if (l.length > LOG_MAX) l.splice(0, l.length - LOG_MAX);
}

/**
 * @param o.runKey    what to find a stream for; a new key starts over, null
 *                    stops
 * @param o.targets   [{ id, url, cleanUa }] in the base order, null while
 *                    they're being worked out
 * @param o.runtimeS  TMDB runtime, for the content check
 * @param o.partition the profile's player partition
 * @param o.boardKey  the show's key on the remembered-sources board
 *                    (sourceCache.boardKeyFor)
 * @param o.maxHeight resolution cap for the relay
 * @param o.onFound   ({ sourceId, relayId, url, originalUrl, info, subs })
 *                    => void (url: the relay's; originalUrl: what the page
 *                    fetched, for Download / the external player)
 * @param o.onGiveUp  ({ candidate, tried }) => void
 * @param o.parallel  pages at once (PARALLEL)
 * @param o.extraAt   run ages that let one more page join (EXTRA_AT)
 * @param o.queueOpen false: no new pages (the ones open carry on); read on
 *                    each fill
 * @param o.collect   true: don't stop at the first stream. Every one that
 *                    checks out goes to onFound (one per page) and the run
 *                    carries on; onGiveUp then means "done" (Find a better
 *                    stream)
 * @param o.totalMs   the run's time limit (TOTAL_MS)
 * @returns {{ slots, bind, tried, startedAt }}
 */
export function useHarvest({
  runKey,
  targets,
  runtimeS,
  partition,
  boardKey,
  maxHeight = 0,
  onFound,
  onGiveUp,
  parallel = PARALLEL,
  extraAt = EXTRA_AT,
  queueOpen = true,
  collect = false,
  totalMs = TOTAL_MS,
}) {
  const [slots, setSlots] = useState([]);
  const [tried, setTried] = useState([]);
  const run = useRef(null);
  const cb = useRef({});
  cb.current = {
    onFound,
    onGiveUp,
    runtimeS,
    partition,
    maxHeight,
    boardKey,
    parallel,
    extraAt,
    queueOpen,
    collect,
    totalMs,
  };
  const refs = useRef(new Map());

  const publish = (r) => {
    if (run.current !== r) return;
    setSlots(
      [...r.slots.values()].map(({ key, id, url, cleanUa }) => ({
        key,
        id,
        url,
        cleanUa,
      })),
    );
    setTried([...r.tried]);
  };

  // The run's results onto the show's board (once).
  const flush = (r) => {
    if (r.flushed) return;
    r.flushed = true;
    const res = r.results;
    if (!res.length) return;
    if (!res.some((x) => x.ok) && res.every((x) => x.network)) {
      log({ event: "board-skip", why: "no page loaded" });
      return;
    }
    recordResults(
      r.boardKey,
      res.map(({ id, ok, weight, ms, height }) => ({
        id,
        ok,
        weight,
        ms,
        height,
      })),
    );
    log({ event: "board", key: r.boardKey, results: res });
  };

  const finish = (r) => {
    r.done = true;
    r.slots.clear();
    publish(r);
    flush(r);
  };

  const giveUp = (r) => {
    if (r.done) return;
    finish(r);
    cb.current.onGiveUp?.({
      candidate: r.candidates[0] || null,
      tried: r.tried,
    });
  };

  const fill = (r) => {
    const age = Date.now() - r.started;
    const { parallel: n, extraAt: extra, queueOpen: open } = cb.current;
    if (!open) r.queue.length = 0;
    const limit = n + extra.filter((at) => age >= at).length;
    while (!r.done && r.slots.size < limit && r.queue.length) {
      const t = r.queue.shift();
      // Unique across runs: a page key reused by the next run would keep the
      // old <webview> (React only changes its src) and its bound ref, so the
      // new slot never learns its element and misses every stream.
      const key = `${t.id}-${r.id}-${++r.n}`;
      r.slots.set(key, {
        ...t,
        key,
        started: Date.now(),
        wcId: null,
        el: null,
        nudged: 0,
        checking: 0,
        loaded: false,
        http: 0,
        transient: false,
        playing: false,
        lastT: null,
        subs: [],
      });
      r.tried.push(t.id);
    }
    if (!r.done && !r.slots.size && !r.queue.length) giveUp(r);
    publish(r);
  };

  // why: "load" (the page didn't load) | "time" (no usable stream in time)
  const drop = (r, slot, ok, why = "time") => {
    if (!r.slots.has(slot.key)) return;
    if (!ok)
      log({ source: slot.id, event: "drop", playing: slot.playing, why });
    r.slots.delete(slot.key);
    refs.current.delete(slot.key);
    // A page we never got hold of (no element / webContents) tells us
    // nothing about the source: record nothing for it.
    const known = slot.el != null || slot.wcId != null;
    if (!ok && !known) log({ source: slot.id, event: "unbound" });
    if (!ok && known) {
      const transient =
        why === "load" || !slot.loaded || slot.transient || slot.http >= 429;
      r.results.push({
        id: slot.id,
        ok: false,
        weight: transient ? TRANSIENT_WEIGHT : 1,
        network: why === "load",
      });
      storage.set(
        STORAGE_KEYS.HARVEST_STATS,
        recordAttempt(
          storage.get(STORAGE_KEYS.HARVEST_STATS) || {},
          slot.id,
          false,
        ),
      );
      if (slot.playing && !r.candidates.includes(slot.id))
        r.candidates.push(slot.id);
    }
    fill(r);
  };

  // ── Start / stop ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!runKey || !targets) return;
    const stats = storage.get(STORAGE_KEYS.HARVEST_STATS) || {};
    const boardKey = cb.current.boardKey || null;
    const byId = new Map(targets.map((t) => [t.id, t]));
    const order = harvestOrder(
      targets.map((t) => t.id),
      stats,
      getBoard(boardKey),
    );
    const r = {
      id: ++runSeq,
      key: runKey,
      boardKey,
      results: [],
      flushed: false,
      queue: order.map((id) => byId.get(id)),
      slots: new Map(),
      seen: new Set(),
      candidates: [],
      tried: [],
      done: false,
      n: 0,
      started: Date.now(),
    };
    run.current = r;
    refs.current.clear(); // the last run's pages are gone
    log({
      event: "start",
      runKey,
      order,
      ids: targets.map((t) => t.id),
      urls: targets.map((t) => t.url),
    });
    fill(r);
    return () => {
      r.done = true;
      flush(r); // left or moved on: what's known so far still counts
      if (run.current === r) {
        run.current = null;
        setSlots([]);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a run per key
  }, [runKey, targets]);

  // ── Which page is which ──────────────────────────────────────────────
  const wcIdOf = (slot) => {
    if (slot.wcId == null && slot.el) {
      try {
        slot.wcId = slot.el.getWebContentsId();
      } catch {}
    }
    return slot.wcId;
  };

  const bind = useCallback((key) => {
    if (!refs.current.has(key)) {
      refs.current.set(key, (el) => {
        const slot = run.current?.slots.get(key);
        if (!slot || !el || slot.el === el) return;
        slot.el = el;
        const mute = () => {
          try {
            el.setAudioMuted(true);
          } catch {}
          wcIdOf(slot);
        };
        el.addEventListener("did-attach", mute);
        el.addEventListener("dom-ready", () => {
          slot.loaded = true;
          mute();
        });
        el.addEventListener("did-navigate", (e) => {
          if (Number.isFinite(e.httpResponseCode))
            slot.http = e.httpResponseCode;
        });
        el.addEventListener("did-fail-load", (e) => {
          if (!e.isMainFrame || e.errorCode === -3) return;
          const r = run.current;
          if (r && !r.done) drop(r, slot, false, "load");
        });
      });
    }
    return refs.current.get(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs only
  }, []);

  // The winner: record it, end the run, hand it over.
  const commit = (r, slot, { opened, m, info }) => {
    const ms = Date.now() - slot.started;
    storage.set(
      STORAGE_KEYS.HARVEST_STATS,
      recordAttempt(
        storage.get(STORAGE_KEYS.HARVEST_STATS) || {},
        slot.id,
        true,
        ms,
      ),
    );
    r.results.push({ id: slot.id, ok: true, ms, height: bestHeight(info) });
    const subs = slot.subs.slice();
    if (cb.current.collect) {
      // This page is done; the others carry on.
      r.slots.delete(slot.key);
      refs.current.delete(slot.key);
    } else finish(r);
    cb.current.onFound?.({
      sourceId: slot.id,
      relayId: opened.id,
      url: opened.url,
      originalUrl: m.url,
      info,
      subs,
      ms,
    });
    if (cb.current.collect) fill(r);
  };

  // ── Streams the pages ask for ────────────────────────────────────────
  useEffect(() => {
    const off = window.electron?.onMediaFound?.(async (m) => {
      const r = run.current;
      if (!r || r.done) return;
      const slot = [...r.slots.values()].find(
        (s) => wcIdOf(s) === m.webContentsId,
      );
      if (!slot) return;
      if (m.kind === "vtt") {
        if (slot.subs.length < 12 && !slot.subs.includes(m.url))
          slot.subs.push(m.url);
        return;
      }
      if (!isCandidateUrl(m.url) || r.seen.has(m.url)) return;
      r.seen.add(m.url);
      const wrong = wrongTitle(m.frameUrl, slot.expect);
      if (wrong) {
        log({
          source: slot.id,
          event: "reject",
          why: wrong,
          frame: String(m.frameUrl).slice(0, 160),
          url: String(m.url).slice(0, 160),
        });
        return;
      }
      slot.checking++;
      const { partition, maxHeight, runtimeS } = cb.current;
      try {
        const opened = await window.electron.relay.open({
          url: m.url,
          partition,
          kind: m.kind,
          maxHeight,
        });
        if (!opened?.ok) {
          log({ source: slot.id, event: "relay", why: opened?.error });
          return;
        }
        const info = await window.electron.relay.info(opened.id);
        const verdict = acceptStream(info, runtimeS);
        // Turned away or too slow: maybe not the source's fault.
        if (!verdict.ok && /HTTP (429|5\d\d)|timeout/.test(verdict.why || ""))
          slot.transient = true;
        log({
          source: slot.id,
          event: verdict.ok ? "accept" : "reject",
          why: verdict.why || null,
          host: (() => {
            try {
              return new URL(m.url).host;
            } catch {
              return "";
            }
          })(),
          durationS: info?.durationS ?? null,
          runtimeS,
          master: !!info?.master,
          variants: info?.variants?.length ?? 0,
          url: String(m.url).slice(0, 160),
        });
        if (r.done || !r.slots.has(slot.key) || !verdict.ok) {
          window.electron.relay.close(opened.id);
          return;
        }
        const win = { opened, m, info };
        // A single-variant playlist often comes just before the page's
        // master (which lists every quality and audio track): give the
        // master a moment to arrive before taking the variant.
        if (!info?.master) {
          if (slot.pending) {
            window.electron.relay.close(opened.id); // keep the first
            return;
          }
          slot.pending = win;
          slot.pendingTimer = setTimeout(() => {
            const w = slot.pending;
            slot.pending = null;
            if (!w) return;
            if (run.current !== r || r.done || !r.slots.has(slot.key)) {
              window.electron.relay.close(w.opened.id);
              return;
            }
            commit(r, slot, w);
          }, MASTER_WAIT_MS);
          return;
        }
        if (slot.pending) {
          clearTimeout(slot.pendingTimer);
          window.electron.relay.close(slot.pending.opened.id);
          slot.pending = null;
        }
        commit(r, slot, win);
      } catch {
        // try the next stream / page
      } finally {
        slot.checking--;
      }
    });
    return () => off?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs only
  }, []);

  // ── Clock: nudges, time limits, the embed candidate ──────────────────
  useEffect(() => {
    if (!runKey) return;
    const timer = setInterval(async () => {
      const r = run.current;
      if (!r || r.done) return;
      const now = Date.now();
      if (now - r.started > cb.current.totalMs) {
        // Pages still going count as candidates if they're playing.
        for (const s of r.slots.values())
          if (s.playing && !r.candidates.includes(s.id))
            r.candidates.push(s.id);
        giveUp(r);
        return;
      }
      // Nothing yet: let one more page join (EXTRA_AT).
      fill(r);
      for (const slot of [...r.slots.values()]) {
        const age = now - slot.started;
        const id = wcIdOf(slot);
        if (id != null && window.electron?.playerVideoState) {
          const due =
            slot.nudged < NUDGE_AT.length && age >= NUDGE_AT[slot.nudged];
          if (due) slot.nudged++;
          window.electron
            .playerVideoState(id, { nudge: due })
            .then((v) => {
              if (v && !v.paused && v.duration > 0) {
                if (slot.lastT != null && v.currentTime > slot.lastT + 0.5)
                  slot.playing = true;
                slot.lastT = v.currentTime;
              }
            })
            .catch(() => {});
          // The second nudge also clicks the middle (players that need a
          // click on their poster to start).
          if (
            due &&
            slot.nudged === 2 &&
            slot.el &&
            window.electron?.playerPointer
          ) {
            const x = (slot.el.clientWidth || 1280) / 2;
            const y = (slot.el.clientHeight || 720) / 2;
            window.electron
              .playerPointer(id, { type: "click", x, y })
              .catch(() => {});
          }
        }
        if (age > SOURCE_MS && !slot.checking) drop(r, slot, false);
      }
    }, TICK_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs only
  }, [runKey]);

  return { slots, bind, tried };
}
