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
    options: "⧉",
    menu: "≡",
    search: "Y",
    tabs: "LB RB",
  },
  ps: {
    select: "✕",
    back: "○",
    x: "□",
    y: "△",
    options: "Create",
    menu: "Options",
    search: "△",
    tabs: "L1 R1",
  },
  nintendo: {
    select: "B",
    back: "A",
    x: "Y",
    y: "X",
    options: "−",
    menu: "+",
    search: "X",
    tabs: "L R",
  },
  keyboard: {
    select: "Enter",
    back: "Esc",
    x: "Backspace",
    y: "Space",
    options: "Shift+F10",
    menu: null,
    search: "Ctrl+F",
    tabs: "Ctrl+Tab",
  },
};

/**
 * @param ctx {
 *   device: "pad" | "keyboard" | "mouse", family: "xbox" | "ps" | "nintendo",
 *   focus: null | { select?: string, options?: boolean },
 *   dialog: boolean, canGoBack: boolean, tabs: boolean, player: boolean,
 *   osk: boolean (the on-screen keyboard is open),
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
      add("menu", t("hints.done"));
    }
    add("back", t("hints.close"));
    return out;
  }
  if (ctx.player) {
    add("select", t("hints.playPause"));
    add("back", t("hints.exitPlayer"));
    return out;
  }
  if (ctx.focus) add("select", ctx.focus.select || t("hints.select"));
  if (ctx.focus?.options && !ctx.dialog) add("options", t("hints.options"));
  if (ctx.dialog) add("back", t("hints.close"));
  else if (ctx.canGoBack) add("back", t("hints.back"));
  if (ctx.tabs && !ctx.dialog) add("tabs", t("hints.tabs"));
  if (!ctx.dialog) {
    add("search", t("hints.search"));
    add("menu", t("hints.profile"));
  }
  return out;
}

/** What A does on `el`, and whether it has quick actions (View). */
export function describeFocus(el, t = (k) => k) {
  if (!el) return null;
  const explicit = el.closest("[data-hint]")?.dataset.hint;
  const options = !!el.closest("[data-qa]");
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
  return { select, options };
}
