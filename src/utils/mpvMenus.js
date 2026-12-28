// ── mpv + uosc: menus and the controller (Phase 4) ────────────────────────────
// Pure builders for the uosc menus the app opens in mpv (audio & subtitles,
// quality, episodes, Up Next) and the controller mapping while mpv plays.
// Menu items send `script-message lbx-…` back to the app (mpv.js forwards
// them as { type: "message", args }).

export const MENU = {
  av: "lbx-av",
  episodes: "lbx-episodes",
  upNext: "lbx-upnext",
};

const msg = (...a) =>
  "script-message " + a.map((x) => String(x).replace(/\s+/g, "_")).join(" ");

const langName = (code, t) => {
  if (!code) return null;
  try {
    return (
      new Intl.DisplayNames([t?.lang || "en"], { type: "language" }).of(code) ||
      code
    );
  } catch {
    return code;
  }
};

export const trackLabel = (tr, t = {}) =>
  tr.title || langName(tr.lang, t) || `${t.track || "Track"} ${tr.id}`;

const trackHint = (tr) =>
  [
    tr.lang && tr.title ? tr.lang : null,
    tr.codec,
    tr["demux-channel-count"] ? `${tr["demux-channel-count"]}ch` : null,
    tr.external ? "ext" : null,
  ]
    .filter(Boolean)
    .join(" · ") || undefined;

const mbps = (bw) => (bw ? `${(bw / 1e6).toFixed(1)} Mb/s` : undefined);

/**
 * Audio & subtitles (and quality) menu.
 * @param tracks    mpv's track-list
 * @param variants  [{ index, height, bandwidth }] from the relay
 * @param pin       pinned variant index, or null (automatic)
 * @param t         labels: { title, audio, subtitles, off, quality, auto,
 *                  search, none, track, lang }
 * @param canSearch offer "Search online"
 */
export function avMenu({
  tracks = [],
  variants = [],
  pin = null,
  t = {},
  canSearch = false,
}) {
  const audio = tracks.filter((x) => x.type === "audio");
  const subs = tracks.filter((x) => x.type === "sub");
  const anySub = subs.some((x) => x.selected);
  // One flat list with section headings (no submenus): on a controller,
  // B then simply closes it, and every choice is one press away.
  const heading = (title) => ({
    title,
    selectable: false,
    bold: true,
    muted: true,
  });
  const endSection = (list) => {
    if (list.length)
      list[list.length - 1] = { ...list[list.length - 1], separator: true };
    return list;
  };
  const items = [
    heading(t.audio || "Audio"),
    ...endSection(
      audio.length
        ? audio.map((x) => ({
            title: trackLabel(x, t),
            hint: trackHint(x),
            active: !!x.selected,
            value: msg("lbx-aid", x.id),
          }))
        : [{ title: t.none || "None", selectable: false, muted: true }],
    ),
    heading(t.subtitles || "Subtitles"),
    ...endSection([
      { title: t.off || "Off", active: !anySub, value: msg("lbx-sid", "no") },
      ...subs.map((x) => ({
        title: trackLabel(x, t),
        hint: trackHint(x),
        active: !!x.selected,
        value: msg("lbx-sid", x.id),
      })),
      ...(canSearch
        ? [{ title: t.search || "Search online…", value: msg("lbx-subsearch") }]
        : []),
    ]),
  ];
  if (variants.length > 1) {
    const sorted = [...variants].sort(
      (a, b) => b.height - a.height || b.bandwidth - a.bandwidth,
    );
    items.push(
      heading(t.quality || "Quality"),
      {
        title: t.auto || "Auto",
        active: pin == null,
        value: msg("lbx-quality", "auto"),
      },
      ...sorted.map((v) => ({
        title: v.height
          ? `${v.height}p`
          : `${Math.round(v.bandwidth / 1000)} kb/s`,
        hint: mbps(v.bandwidth),
        active: v.index === pin,
        value: msg("lbx-quality", v.index),
      })),
    );
  }
  // Start on the audio track playing.
  const selected = items.findIndex((x) => x.active);
  return {
    type: MENU.av,
    title: t.title || "Audio & subtitles",
    items,
    ...(selected >= 0 ? { selected_index: selected + 1 } : {}),
  };
}

/** Subtitles found online (subtitles.js search results). */
export function subResultsMenu(results, t = {}) {
  return {
    type: "lbx-subresults",
    title: t.title || "Subtitles online",
    items: results.length
      ? results.slice(0, 40).map((r, i) => ({
          title: r.release || r.file_name || `#${i + 1}`,
          hint: [r.language, r.hearing_impaired ? "SDH" : null]
            .filter(Boolean)
            .join(" · "),
          value: msg("lbx-subpick", i),
        }))
      : [{ title: t.none || "Nothing found", selectable: false, muted: true }],
  };
}

/**
 * Episodes of the season playing (and other seasons as submenus when given).
 * @param seasons [{ number, title, episodes: [{ number, title, hint, current, disabled }] }]
 */
export function episodesMenu(seasons, t = {}) {
  const epItem = (s, e) => ({
    title: `${e.number}. ${e.title || ""}`.trim(),
    hint: e.hint || undefined,
    active: !!e.current,
    muted: !!e.disabled,
    selectable: !e.disabled,
    value: msg("lbx-episode", s.number, e.number),
  });
  const list = seasons.filter((s) => s.episodes?.length);
  const items =
    list.length === 1
      ? list[0].episodes.map((e) => epItem(list[0], e))
      : list.map((s) => ({
          title: s.title,
          active: s.episodes.some((e) => e.current),
          items: s.episodes.map((e) => epItem(s, e)),
        }));
  return { type: MENU.episodes, title: t.title || "Episodes", items };
}

/** Up Next: play now / cancel, with the countdown in the title. */
export function upNextMenu({ label, seconds }, t = {}) {
  return {
    type: MENU.upNext,
    title:
      seconds > 0
        ? `${t.upNext || "Up next"} · ${t.startsIn ? t.startsIn(seconds) : `${seconds}s`}`
        : t.upNext || "Up next",
    items: [
      { title: label, selectable: false, bold: true },
      { title: t.playNow || "Play now", value: msg("lbx-upnext", "play") },
      { title: t.cancel || "Cancel", value: msg("lbx-upnext", "cancel") },
    ],
    selected_index: 1,
  };
}

// ── Controller ────────────────────────────────────────────────────────────
// Buttons (standard mapping): A 0, B 1, X 2, Y 3, LB 4, RB 5, View 8, Menu 9.

const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, VIEW: 8, MENU: 9 };
const DIR_KEY = { up: "UP", down: "DOWN", left: "LEFT", right: "RIGHT" };

/**
 * What a controller input does while mpv plays.
 * @param input   { button } | { dir }
 * @param state   { menuOpen, prompt: "skip"|null, hasEpisodes }
 * @returns { mpv?: Array<args>, app?: "back"|"av"|"episodes"|"skip"|"exit" }
 */
export function padAction(
  input,
  { menuOpen = false, prompt = null, hasEpisodes = false } = {},
) {
  if (input.dir) {
    if (menuOpen) {
      // uosc's own menu commands; Left / Right are its keys (submenus).
      const nav = { up: "uosc/menu-prev", down: "uosc/menu-next" };
      if (nav[input.dir]) return { mpv: [["script-binding", nav[input.dir]]] };
      return { mpv: [["keypress", DIR_KEY[input.dir]]] };
    }
    switch (input.dir) {
      case "left":
        return {
          mpv: [
            ["seek", -10, "relative"],
            ["script-binding", "uosc/flash-timeline"],
          ],
        };
      case "right":
        return {
          mpv: [
            ["seek", 10, "relative"],
            ["script-binding", "uosc/flash-timeline"],
          ],
        };
      case "up":
        return {
          mpv: [
            ["add", "volume", 10],
            ["script-binding", "uosc/flash-volume"],
          ],
        };
      case "down":
        return {
          mpv: [
            ["add", "volume", -10],
            ["script-binding", "uosc/flash-volume"],
          ],
        };
    }
    return {};
  }
  const b = input.button;
  if (menuOpen) {
    if (b === PAD.A) return { mpv: [["script-binding", "uosc/menu-activate"]] };
    // B / Y / View close the menu. (Our menus are flat: uosc's "back" at
    // the top level does nothing for menus the app opened.)
    if (b === PAD.B || b === PAD.Y || b === PAD.VIEW)
      return { mpv: [["keypress", "ESC"]] };
    return {};
  }
  switch (b) {
    case PAD.A:
      if (prompt === "skip") return { app: "skip" };
      return {
        mpv: [
          ["cycle", "pause"],
          ["script-binding", "uosc/flash-ui"],
        ],
      };
    case PAD.B:
      return { app: "back" };
    case PAD.X:
      return { mpv: [["script-binding", "uosc/toggle-ui"]] };
    case PAD.Y:
      return { app: "av" };
    case PAD.VIEW:
      return hasEpisodes ? { app: "episodes" } : {};
    case PAD.MENU:
      return { mpv: [["script-binding", "uosc/flash-ui"]] };
    case PAD.LB:
      return {
        mpv: [
          ["seek", -30, "relative"],
          ["script-binding", "uosc/flash-timeline"],
        ],
      };
    case PAD.RB:
      return {
        mpv: [
          ["seek", 30, "relative"],
          ["script-binding", "uosc/flash-timeline"],
        ],
      };
  }
  return {};
}
