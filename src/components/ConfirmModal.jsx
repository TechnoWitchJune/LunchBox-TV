import { useEffect, useRef, useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useDialog } from "../utils/useDialog";

/**
 * In-app confirm (replaces native confirm(), §17.5 WP8). Esc / B cancels,
 * Enter on the focused button confirms. Focus starts on Cancel so an
 * accidental A press doesn't do the destructive thing.
 */
export default function ConfirmModal({
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  danger = true,
}) {
  const { t } = useTranslation();
  const cancelRef = useRef(null);
  const dialogRef = useDialog(onCancel); // Esc cancels; focus returns to the opener

  useEffect(() => {
    cancelRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      ref={dialogRef}
      className="close-confirm-overlay confirm-modal"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="close-confirm-modal">
        <div className="close-confirm-title">{title}</div>
        {body && <div className="close-confirm-body">{body}</div>}
        <div className="close-confirm-actions">
          <button
            ref={cancelRef}
            className="btn close-confirm-btn-cancel"
            data-gamepad-close
            onClick={onCancel}
          >
            {cancelLabel || t("actions.cancel")}
          </button>
          <button
            className={`btn ${danger ? "close-confirm-btn-confirm" : "btn-primary"}`}
            data-confirm
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Promise-style confirm for event handlers:
 *   const [confirmEl, ask] = useConfirm();
 *   if (!(await ask({ title, body, confirmLabel }))) return;
 * Render `confirmEl` somewhere in the component.
 */
export function useConfirm() {
  const [req, setReq] = useState(null);
  const ask = useCallback(
    (opts) => new Promise((resolve) => setReq({ ...opts, resolve })),
    [],
  );
  const done = (ok) => {
    req?.resolve(ok);
    setReq(null);
  };
  const el = req ? (
    <ConfirmModal
      title={req.title}
      body={req.body}
      confirmLabel={req.confirmLabel}
      cancelLabel={req.cancelLabel}
      danger={req.danger !== false}
      onConfirm={() => done(true)}
      onCancel={() => done(false)}
    />
  ) : null;
  return [el, ask];
}
