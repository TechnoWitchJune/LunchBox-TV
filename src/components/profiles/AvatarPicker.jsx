import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AVATAR_STYLES, DEFAULT_STYLE } from "../../utils/avatarStyles";
import { GeneratedAvatar } from "./Avatar";
import {
  getGamepadFocus,
  setGamepadFocus,
} from "../../utils/gamepadSpatialNav";

/**
 * "Choose picture": a small grid of the generated styles (previewed with the
 * profile's current seed) plus Custom photo. Picking a style makes it the
 * generated picture; Custom photo opens the file dialog.
 *
 * The backdrop is a full-screen fixed "overlay" so controller navigation
 * stays inside it and B closes it ([data-gamepad-close]).
 */
export default function AvatarPicker({
  anchorEl,
  seed,
  selected, // style id, or "photo"
  onPickStyle,
  onPickPhoto,
  onClose,
}) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const gamepad = useRef(!!getGamepadFocus());

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchorEl) return;
    const a = anchorEl.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const m = 8;
    let top = a.bottom + 6;
    if (top + r.height > window.innerHeight - m) top = a.top - r.height - 6;
    setPos({
      left: Math.max(m, Math.min(a.left, window.innerWidth - r.width - m)),
      top: Math.max(m, top),
    });
  }, [anchorEl]);

  // Focus the current choice; give focus back to the button on close.
  useEffect(() => {
    const el =
      ref.current?.querySelector('.avatar-picker-tile[aria-pressed="true"]') ||
      ref.current?.querySelector(".avatar-picker-tile");
    el?.focus({ preventScroll: true });
    if (gamepad.current && el) setGamepadFocus(el, { scroll: false });
    return () => {
      if (!anchorEl?.isConnected) return;
      if (gamepad.current) setGamepadFocus(anchorEl, { scroll: false });
      else anchorEl.focus({ preventScroll: true });
    };
  }, [anchorEl]);

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    const keys = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 3, ArrowUp: -3 };
    if (keys[e.key] == null) return;
    const tiles = [...ref.current.querySelectorAll(".avatar-picker-tile")];
    const i = tiles.indexOf(document.activeElement);
    const next = tiles[i + keys[e.key]];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  const current = selected || DEFAULT_STYLE;
  return (
    <div
      className="qa-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        className="avatar-picker"
        role="dialog"
        aria-label={t("profiles.choosePicture")}
        style={pos}
        onKeyDown={onKeyDown}
      >
        <div className="qa-menu-head">
          <span className="qa-menu-title">{t("profiles.choosePicture")}</span>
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
        <div className="avatar-picker-grid">
          {AVATAR_STYLES.map((s) => (
            <button
              key={s.id}
              type="button"
              className="avatar-picker-tile"
              aria-pressed={current === s.id}
              data-style={s.id}
              onClick={() => onPickStyle(s.id)}
            >
              <GeneratedAvatar styleId={s.id} seed={seed} size={64} />
              <span>{s.label}</span>
            </button>
          ))}
          <button
            type="button"
            className="avatar-picker-tile"
            aria-pressed={current === "photo"}
            data-style="photo"
            onClick={onPickPhoto}
          >
            <span className="avatar-picker-photo" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                width="28"
                height="28"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 7h3l2-2h6l2 2h3v12H4z" />
                <circle cx="12" cy="13" r="3.5" />
              </svg>
            </span>
            <span>{t("profiles.customPhoto")}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
