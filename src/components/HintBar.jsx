// The persistent button-hint footer (Phase 2 WP4, design §9.2): what each
// button does right now, from the focused element against the §17.3
// contract, in the glyphs of the device in use (Xbox / PlayStation /
// Nintendo / keyboard). Hidden while the mouse is in use.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useInputState } from "../utils/inputDevice";
import {
  subscribeFocus,
  peekGamepadFocus,
  shelfSeeAll,
} from "../utils/focusEngine";
import { subscribeDialogs, dialogCount } from "../utils/dialogStack";
import {
  subscribePlayerGamepad,
  isPlayerGamepadActive,
} from "../utils/gamepadPlayerState";
import { tabStepActive, subscribeTabStep } from "../utils/tabStep";
import { useCanGoBack, useRoute } from "../router";
import { hintsFor, describeFocus } from "../utils/hints";
import { useOsk, isSearchField } from "../utils/osk";

/** Re-renders whenever the ring moves, a dialog opens/closes, or the player
 *  takes over the pad. */
function useTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const bump = () => set((n) => n + 1);
    const offs = [
      subscribeFocus(bump),
      subscribeDialogs(bump),
      subscribePlayerGamepad(bump),
      subscribeTabStep(bump),
    ];
    return () => offs.forEach((off) => off());
  }, []);
}

/** While the footer shows, html[data-hint-footer] makes room for it. */
function useFooterRoom(showing) {
  useEffect(() => {
    document.documentElement.toggleAttribute("data-hint-footer", showing);
  }, [showing]);
  useEffect(
    () => () => document.documentElement.removeAttribute("data-hint-footer"),
    [],
  );
}

export default function HintBar() {
  const { t } = useTranslation();
  const { device, family } = useInputState();
  const canGoBack = useCanGoBack();
  useRoute(); // tabs come and go with the page
  useTick();
  const osk = useOsk();
  const el =
    peekGamepadFocus() ||
    (device === "keyboard" && document.activeElement !== document.body
      ? document.activeElement
      : null);
  const hints = hintsFor(
    {
      device,
      family,
      focus: describeFocus(el, t),
      dialog: dialogCount() > 0,
      canGoBack,
      tabs: tabStepActive(),
      player: isPlayerGamepadActive(),
      osk: !!osk,
      oskSearch: !!osk && isSearchField(osk.target),
      tvSearch: !!el?.closest("[data-tv-search]"),
      rail: !!el?.closest('[data-focus-row="rail"]'),
      rowPages: !!el
        ?.closest("[data-focus-row]")
        ?.querySelector("[data-focus-end]"),
      seeAll: !!shelfSeeAll(el),
      backTop:
        !!el?.closest("[data-focus-back-top]") &&
        !!document.querySelector("[data-focus-back-target]"),
    },
    t,
  );
  const showing = hints.length > 0;
  useFooterRoom(showing);
  if (!showing) return null;
  return (
    <div className="hint-bar" role="status" aria-label={t("hints.label")}>
      {hints.map((h) => (
        <span key={h.action} className="hint" data-hint-action={h.action}>
          {h.glyph.split(" ").map((g) => (
            <kbd
              key={g}
              className={`hint-glyph hint-glyph--${device === "pad" ? family : "key"}`}
              data-glyph={g}
            >
              {g}
            </kbd>
          ))}
          <span className="hint-label">{h.label}</span>
        </span>
      ))}
    </div>
  );
}
