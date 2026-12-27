import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import ConfirmModal from "./ConfirmModal";
import { getGamepadFocus, setGamepadFocus } from "../utils/gamepadSpatialNav";
import { toast } from "../utils/toast";
import brand from "../brand.json";

export const POWER_OPTIONS = ["exit", "sleep", "restart", "shutdown"];

/**
 * The rail's Power menu: a small pop-up in the middle of the screen with
 * Exit LunchBox TV · Sleep · Restart · Shut down. Every choice asks first.
 * The overlay is a .qa-overlay so the pad stays inside it and B closes it.
 */
export default function PowerMenu({ onClose, returnFocus }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [confirm, setConfirm] = useState(null); // option id
  const gamepad = useRef(!!getGamepadFocus());

  // Focus the first option; give focus back to the Power button on close.
  useEffect(() => {
    if (confirm) return;
    const el = ref.current?.querySelector("[data-power]");
    el?.focus({ preventScroll: true });
    if (gamepad.current && el) setGamepadFocus(el, { scroll: false });
  }, [confirm]);
  useEffect(
    () => () => {
      if (!returnFocus?.isConnected) return;
      if (gamepad.current) setGamepadFocus(returnFocus, { scroll: false });
      else returnFocus.focus({ preventScroll: true });
    },
    [returnFocus],
  );

  const label = (id) => t(`power.${id}`, { app: brand.name });

  const run = async (id) => {
    onClose();
    if (id === "exit") return window.electron?.quitApp?.();
    const r = await window.electron?.systemPower?.(id);
    const action = label(id).toLowerCase();
    if (r?.dryRun) toast(t("power.dryRun", { action }));
    else if (!r?.ok) toast(t("power.failed", { action }));
  };

  if (confirm) {
    return (
      <ConfirmModal
        title={t(`power.confirm.${confirm}.title`, { app: brand.name })}
        body={t(`power.confirm.${confirm}.body`, { app: brand.name })}
        confirmLabel={label(confirm)}
        onCancel={() => setConfirm(null)}
        onConfirm={() => run(confirm)}
      />
    );
  }

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    const items = [...ref.current.querySelectorAll("[data-power]")];
    const next = items[items.indexOf(document.activeElement) + step];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  return (
    <div
      className="qa-overlay power-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        className="power-menu"
        role="dialog"
        aria-modal="true"
        aria-label={t("power.title")}
        onKeyDown={onKeyDown}
      >
        <div className="qa-menu-head">
          <span className="qa-menu-title">{t("power.title")}</span>
          <button
            type="button"
            className="qa-menu-close"
            data-gamepad-close
            aria-label={t("actions.close")}
            onClick={onClose}
          >
            ✕
          </button>
        </div>
        {POWER_OPTIONS.map((id) => (
          <button
            key={id}
            type="button"
            className="power-option"
            data-power={id}
            onClick={() => setConfirm(id)}
          >
            {label(id)}
          </button>
        ))}
      </div>
    </div>
  );
}
