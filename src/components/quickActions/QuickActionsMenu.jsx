import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  getGamepadFocus,
  setGamepadFocus,
} from "../../utils/gamepadSpatialNav";

/**
 * The one pop-up menu for titles (design §17.5 WP1), also used for the
 * details pages' "More" menu and the TV page's episode/season menus.
 *
 * groups: [[{ id, label, icon?, hint?, disabled?, checked?, danger?, submenu? }]]
 *   submenu: (back) => ReactNode — the panel replaces the list, with a Back
 *   row (a flyout would be awkward on a TV).
 *
 * The backdrop is a full-screen fixed "overlay", so controller navigation
 * stays inside the menu and B closes it ([data-gamepad-close]).
 */
export default function QuickActionsMenu({
  anchor,
  title,
  groups,
  onSelect,
  onClose,
  returnFocus,
}) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: anchor.x, top: anchor.y });
  const [sub, setSub] = useState(null); // { label, render }
  const gamepad = useRef(!!getGamepadFocus());

  // Keep the menu on screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const m = 8;
    setPos({
      left: Math.max(m, Math.min(anchor.x, window.innerWidth - r.width - m)),
      top: Math.max(m, Math.min(anchor.y, window.innerHeight - r.height - m)),
    });
  }, [anchor.x, anchor.y, sub, groups]);

  const items = () =>
    Array.from(
      ref.current?.querySelectorAll(
        ".qa-item:not(:disabled), .qa-menu input, .qa-menu .btn",
      ) || [],
    );

  const focusFirst = () => {
    const first = items()[0];
    if (!first) return;
    first.focus({ preventScroll: true });
    if (gamepad.current) setGamepadFocus(first, { scroll: false });
  };

  useEffect(focusFirst, [sub]);

  // Give focus back to the title the menu was opened from.
  useEffect(
    () => () => {
      if (!returnFocus?.isConnected) return;
      if (gamepad.current) setGamepadFocus(returnFocus, { scroll: false });
      else returnFocus.focus?.({ preventScroll: true });
    },
    [returnFocus],
  );

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (sub) setSub(null);
      else onClose();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (e.target.tagName === "INPUT") return;
      e.preventDefault();
      const list = items();
      const i = list.indexOf(document.activeElement);
      const next =
        list[
          (i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length
        ];
      next?.focus();
    }
    if (e.key === "Tab") {
      // Keep Tab inside the menu.
      const list = items();
      if (!list.length) return;
      const i = list.indexOf(document.activeElement);
      const next = e.shiftKey
        ? list[(i - 1 + list.length) % list.length]
        : list[(i + 1) % list.length];
      e.preventDefault();
      next.focus();
    }
  };

  const choose = (a) => {
    if (a.disabled) return;
    if (a.submenu) setSub({ label: a.label, render: a.submenu });
    else onSelect(a.id);
  };

  return (
    <div
      className="qa-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className="qa-menu"
        role="menu"
        aria-label={title}
        style={pos}
        onKeyDown={onKeyDown}
      >
        <div className="qa-menu-head">
          <span className="qa-menu-title">{sub ? sub.label : title}</span>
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
        {sub ? (
          <>
            <button
              type="button"
              className="qa-item qa-item--back"
              role="menuitem"
              onClick={() => setSub(null)}
            >
              ‹ {t("actions.back")}
            </button>
            {sub.render(() => setSub(null))}
          </>
        ) : (
          groups.map((g, gi) => (
            <div className="qa-group" key={gi} role="group">
              {g.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={`qa-item${a.danger ? " qa-item--danger" : ""}`}
                  role={a.checked != null ? "menuitemcheckbox" : "menuitem"}
                  aria-checked={a.checked ?? undefined}
                  aria-haspopup={a.submenu ? "menu" : undefined}
                  disabled={a.disabled}
                  data-qa-action={a.id}
                  onClick={() => choose(a)}
                >
                  {a.icon && <span className="qa-item-icon">{a.icon}</span>}
                  <span className="qa-item-label">{a.label}</span>
                  {a.hint && <span className="qa-item-hint">{a.hint}</span>}
                  {a.submenu && <span className="qa-item-more">›</span>}
                </button>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
