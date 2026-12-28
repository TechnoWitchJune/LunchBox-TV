import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getGamepadFocus, setGamepadFocus } from "../../utils/focusEngine";
import { useDialog } from "../../utils/useDialog";
import { getInputDevice, subscribeInputDevice } from "../../utils/inputDevice";

/**
 * The one pop-up menu for titles (design §17.5 WP1), also used for the
 * details pages' "More" menu and the TV page's episode/season menus.
 *
 * groups: [[{ id, label, icon?, hint?, disabled?, checked?, danger?, submenu? }]]
 *   submenu: (back) => ReactNode — the panel replaces the list, with a Back
 *   row (a flyout would be awkward on a TV).
 *
 * The backdrop is a full-screen fixed "overlay", so controller navigation
 * stays inside the menu. There's no ✕: Esc / B, or a click outside, close it.
 *
 * placement: "center" (title menus: the middle of the screen) or "anchor"
 * (at `anchor`, e.g. the profile menu under the avatar). Either way it stays
 * above the hint footer, scrolling if it's taller than the room there.
 */
export default function QuickActionsMenu({
  anchor,
  title,
  groups,
  onSelect,
  onClose,
  returnFocus,
  placement = "center",
}) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [pos, setPos] = useState({
    left: anchor.x,
    top: anchor.y,
  });
  const [sub, setSub] = useState(null); // { label, render }
  const gamepad = useRef(getInputDevice() === "pad" && !!getGamepadFocus());
  // Esc / B: out of a submenu first, then close. Focus (and the ring) go
  // back to the title it was opened from.
  const dialogRef = useDialog(() => (sub ? setSub(null) : onClose()), {
    returnFocus,
  });

  // Place the menu, on screen and clear of the hint footer. Measured
  // untransformed (offset*), as the pop-in animation scales it.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const m = 8;
      const bar = document.querySelector(".hint-bar");
      const bottom = bar ? bar.getBoundingClientRect().top : window.innerHeight;
      const maxHeight = Math.max(0, bottom - 2 * m);
      // Its natural height: measure without the cap.
      const prev = el.style.maxHeight;
      el.style.maxHeight = "none";
      const w = el.offsetWidth;
      const h = Math.min(el.offsetHeight, maxHeight);
      el.style.maxHeight = prev;
      const next =
        placement === "center"
          ? {
              left: Math.max(m, (window.innerWidth - w) / 2),
              top: m + (maxHeight - h) / 2,
            }
          : {
              left: Math.max(m, Math.min(anchor.x, window.innerWidth - w - m)),
              top: Math.max(m, Math.min(anchor.y, bottom - h - m)),
            };
      setPos({ ...next, maxHeight });
    };
    place();
    // The footer comes and goes with the input device; the window resizes.
    let raf = 0;
    const later = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(place);
    };
    const off = subscribeInputDevice(later);
    window.addEventListener("resize", later);
    // …and when focus moving into the menu brings the footer up.
    const footer = new MutationObserver(later);
    footer.observe(document.body, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(raf);
      off();
      footer.disconnect();
      window.removeEventListener("resize", later);
    };
  }, [anchor.x, anchor.y, sub, groups, placement]);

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

  const onKeyDown = (e) => {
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
      ref={dialogRef}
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
