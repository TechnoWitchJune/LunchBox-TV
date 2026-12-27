import { useEffect, useState, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";

const KEYS = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "clear",
  "0",
  "back",
];

/**
 * Numeric PIN entry — buttons for controller/mouse, digits/Backspace/Enter
 * for keyboard. `onSubmit(pin)` returns a promise of true (accepted) / false.
 */
export default function PinPad({
  title,
  onSubmit,
  onCancel,
  minLength = 4,
  maxLength = 8,
}) {
  const { t } = useTranslation();
  const [pin, setPin] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  // Keystrokes can arrive faster than React re-renders (batched updates), so
  // the live value is kept in a ref and Enter always submits what was typed.
  const pinRef = useRef("");
  const busyRef = useRef(false);

  const update = useCallback((next) => {
    pinRef.current = next;
    setPin(next);
  }, []);

  const submit = useCallback(async () => {
    const value = pinRef.current;
    if (value.length < minLength || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const ok = await onSubmit(value);
    busyRef.current = false;
    setBusy(false);
    if (!ok) {
      setError(true);
      update("");
    }
  }, [minLength, onSubmit, update]);

  const press = useCallback(
    (k) => {
      setError(false);
      const cur = pinRef.current;
      if (k === "clear") update("");
      else if (k === "back") update(cur.slice(0, -1));
      else if (cur.length < maxLength) update(cur + k);
    },
    [maxLength, update],
  );

  useEffect(() => {
    const onKey = (e) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("back");
      else if (e.key === "Enter") submit();
      else if (e.key === "Escape") onCancel?.();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press, submit, onCancel]);

  return (
    <div className="pinpad">
      <div className="pinpad-title">{title}</div>
      <div className={`pinpad-dots${error ? " pinpad-dots-error" : ""}`}>
        {Array.from({ length: Math.max(minLength, pin.length) }, (_, i) => (
          <span key={i} className={i < pin.length ? "filled" : ""} />
        ))}
      </div>
      <div className="pinpad-error" role="alert">
        {error ? t("profiles.pinWrong") : " "}
      </div>
      <div className="pinpad-grid">
        {KEYS.map((k) => (
          <button
            key={k}
            type="button"
            className="pinpad-key"
            onClick={() => press(k)}
            aria-label={
              k === "back"
                ? t("profiles.pinBackspace")
                : k === "clear"
                  ? t("profiles.pinClear")
                  : k
            }
          >
            {k === "back" ? "⌫" : k === "clear" ? "✕" : k}
          </button>
        ))}
      </div>
      <div className="pinpad-actions">
        {onCancel && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {t("profiles.cancel")}
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary"
          disabled={pin.length < minLength || busy}
          onClick={submit}
        >
          {t("profiles.pinEnter")}
        </button>
      </div>
    </div>
  );
}
