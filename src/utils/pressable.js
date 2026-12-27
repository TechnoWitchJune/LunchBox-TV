// Props that make a non-button element a real focusable control: a role,
// a tab stop, and Enter/Space activation. Use it instead of a bare
// `<div onClick>` so the controller focus engine (and the keyboard) can
// reach it. Returns {} when there's no handler, so the element stays inert.
// `onKey`: a different action for Enter/Space than for a click (a carousel
// side tile opens by keyboard, like controller A, but spins on a click).
export function pressable(onActivate, { onKey } = {}) {
  if (!onActivate) return {};
  const key = onKey || onActivate;
  return {
    role: "button",
    tabIndex: 0,
    onClick: onActivate,
    onKeyDown: (e) => {
      if (
        (e.key === "Enter" || e.key === " ") &&
        e.target === e.currentTarget
      ) {
        e.preventDefault();
        key(e);
      }
    },
  };
}
