// ── Button hints (Phase 2 WP4, design §9.2 / §17.3) ──────────────────────────
// What the hint bar shows: the §17.3 contract, resolved against the focused
// element, in the glyphs of the device in use. Pure, so it's unit-tested.

/** Controller family from a Gamepad.id string. */
export function padFamily(id = "") {
  const s = String(id).toLowerCase();
  // First: an Xbox pad's id also says "Wireless Controller".
  if (/xbox|045e|xinput/.test(s)) return "xbox";
  if (/054c|dualsense|dualshock|playstation|wireless controller/.test(s))
    return "ps";
  if (/057e|nintendo|switch|pro controller|joy-con/.test(s)) return "nintendo";
  return "xbox";
}

// Glyphs by action, per device. Positions follow the standard mapping: the
// bottom face button selects, the right one goes back (so a Nintendo pad
// shows its own labels for those positions).
export const GLYPHS = {
  xbox: {
    select: "A",
    back: "B",
    x: "X",
    y: "Y",
    options: "−",
    menu: "+",
    search: "Y",
    seeAll: "X",
    tabs: "LB RB",
    shift: "LT",
    caps: "L3",
  },
  ps: {
    select: "✕",
    back: "○",
    x: "□",
    y: "△",
    options: "Create",
    menu: "Options",
    search: "△",
    seeAll: "□",
    tabs: "L1 R1",
    shift: "L2",
    caps: "L3",
  },
  nintendo: {
    select: "B",
    back: "A",
    x: "Y",
    y: "X",
    options: "−",
    menu: "+",
    search: "X",
    seeAll: "Y",
    tabs: "L R",
    shift: "ZL",
    caps: "L3",
  },
  keyboard: {
    select: "Enter",
    back: "Esc",
    x: "Backspace",
    y: "Space",
    options: "Shift+F10",
    menu: null,
    search: "Ctrl+F",
    seeAll: "Shift+Enter",
    tabs: "Ctrl+Tab",
  },
};

/**
 * @param ctx {
 *   device: "pad" | "keyboard" | "mouse", family: "xbox" | "ps" | "nintendo",
 *   focus: null | { select?: string, options?: boolean },
 *   dialog: boolean, canGoBack: boolean, tabs: boolean, player: boolean,
 *   osk: boolean (the on-screen keyboard is open),
 *   oskSearch: boolean (…into a search box: Start searches),
 *   tvSearch: boolean (the controller's search: keyboard beside results),
 *   rowPages: boolean (the ring's row has ‹ ›: LB / RB page it),
 *   rail: boolean (the ring is in the side menu),
 *   seeAll: boolean (the ring's Home shelf has See all: X opens it),
 *   backTop: boolean (the ring is in search results: B goes back up to the field),
 * }
 * @param t  i18n t()
 * @returns [{ action, glyph, label }] in display order; [] hides the bar.
 */
export function hintsFor(ctx, t = (k) => k) {
  if (ctx.device === "mouse") return [];
  const g = GLYPHS[ctx.device === "pad" ? ctx.family || "xbox" : "keyboard"];
  const out = [];
  const add = (action, label) => {
    if (g[action] && label) out.push({ action, glyph: g[action], label });
  };
  if (ctx.osk) {
    // The on-screen keyboard's own buttons.
    add("select", t("hints.key"));
    add("x", t("hints.backspace"));
    add("y", t("hints.space"));
    if (ctx.device === "pad") {
      add("tabs", t("hints.cursor"));
      add("shift", t("hints.shift"));
      add("caps", t("hints.caps"));
      add("menu", ctx.oskSearch ? t("hints.search") : t("hints.done"));
    }
    add("back", t("hints.close"));
    return out;
  }
  if (ctx.tvSearch) {
    // The controller's search: X / Y type, Start opens all the results.
    add("select", ctx.focus?.select || t("hints.key"));
    add("x", t("hints.backspace"));
    add("y", t("hints.space"));
    if (ctx.device === "pad") add("menu", t("hints.search"));
    add("back", t("hints.close"));
    return out;
  }
  if (ctx.player) {
    add("select", t("hints.playPause"));
    add("back", t("hints.exitPlayer"));
    return out;
  }
  if (ctx.focus) add("select", ctx.focus.select || t("hints.select"));
  if (ctx.focus?.options && !ctx.dialog)
    add("options", ctx.focus.optionsLabel || t("hints.options"));
  if (ctx.seeAll && !ctx.dialog) add("seeAll", t("hints.seeAll"));
  if (ctx.dialog) add("back", t("hints.close"));
  else if (ctx.rail) add("back", t("hints.closeMenu"));
  else if (ctx.backTop && ctx.device === "pad")
    add("back", t("hints.backToTop"));
  else if (ctx.canGoBack) add("back", t("hints.back"));
  if (ctx.rowPages && ctx.device === "pad" && !ctx.dialog)
    add("tabs", t("hints.scrollRow"));
  else if (ctx.tabs && !ctx.dialog) add("tabs", t("hints.tabs"));
  if (!ctx.dialog) {
    add("search", t("hints.search"));
    // Start opens the side menu; in it, B already says how to leave.
    if (!ctx.rail) add("menu", t("hints.menu"));
  }
  return out;
}

/** What A does on `el`, and whether it has quick actions (View). */
export function describeFocus(el, t = (k) => k) {
  if (!el) return null;
  const explicit = el.closest("[data-hint]")?.dataset.hint;
  // An element's own Select action (data-select-hint) wins over the menu.
  const optionsLabel = el.closest("[data-select-hint]")?.dataset.selectHint;
  const options = !!optionsLabel || !!el.closest("[data-qa]");
  let select = explicit || null;
  if (!select) {
    const tag = el.tagName;
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (tag === "INPUT" && type === "checkbox") select = t("hints.toggle");
    else if (tag === "INPUT" || tag === "TEXTAREA") select = t("hints.type");
    else if (tag === "SELECT") select = t("hints.choose");
    else if (el.hasAttribute("data-primary-action"))
      select = (el.innerText || "").trim() || t("hints.play");
    else if (options) select = t("hints.open");
  }
  return optionsLabel ? { select, options, optionsLabel } : { select, options };
}
