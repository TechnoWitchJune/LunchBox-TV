import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import ConfirmModal from "./ConfirmModal";
import { getGamepadFocus, setGamepadFocus } from "../utils/focusEngine";
import { useDialog } from "../utils/useDialog";
import { getInputDevice } from "../utils/inputDevice";
import { toast } from "../utils/toast";
import { sessionStore } from "../store/session";
import brand from "../brand.json";

export const POWER_OPTIONS = ["logout", "exit", "sleep", "restart", "shutdown"];

/** The profile picker's Power button: no profile is open, so no Log out. */
export const PICKER_POWER_OPTIONS = POWER_OPTIONS.filter(
  (id) => id !== "logout",
);

/** Choices that run straight away; everything else asks first. */
const NO_CONFIRM = new Set(["logout"]);

/**
 * The rail's Power menu: a small pop-up in the middle of the screen with
 * Log out · Exit LunchBox TV · Sleep · Restart · Shut down. Log out goes
 * straight back to the profile picker; every other choice asks first.
 * A dialog (useDialog): the pad stays inside it and B closes it.
 * `options` narrows the list (the profile picker leaves out Log out).
 */
export default function PowerMenu({
  onClose,
  returnFocus,
  options = POWER_OPTIONS,
}) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [confirm, setConfirm] = useState(null); // option id
  const gamepad = useRef(getInputDevice() === "pad" && !!getGamepadFocus());
  const dialogRef = useDialog(onClose, { returnFocus });

  // Focus the first option, again after a cancelled confirm (useDialog
  // gives focus back to the Power button on close).
  useEffect(() => {
    if (confirm) return;
    const el = ref.current?.querySelector("[data-power]");
    el?.focus({ preventScroll: true });
    if (gamepad.current && el) setGamepadFocus(el, { scroll: false });
  }, [confirm]);

  const label = (id) => t(`power.${id}`, { app: brand.name });

  const run = async (id) => {
    onClose();
    if (id === "logout") return sessionStore.getState().switchProfile();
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
      ref={dialogRef}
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
          {/* No ✕ (feedback.md): Esc / B or a click outside close it. */}
          <span className="qa-menu-title">{t("power.title")}</span>
        </div>
        {options.map((id) => (
          <button
            key={id}
            type="button"
            className="power-option"
            data-power={id}
            onClick={() => (NO_CONFIRM.has(id) ? run(id) : setConfirm(id))}
          >
            {label(id)}
          </button>
        ))}
      </div>
    </div>
  );
}
