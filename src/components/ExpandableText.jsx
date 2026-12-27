import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/**
 * A description clamped to `lines` with an ellipsis, plus a More / Less
 * button that only appears when the text is actually cut off. The button is
 * an ordinary focusable button, so the pad and keyboard reach it.
 */
export default function ExpandableText({ text, lines = 4, className = "" }) {
  const { t } = useTranslation();
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);

  // A new title starts collapsed.
  useEffect(() => setOpen(false), [text]);

  // Clipped = the clamped box is shorter than its content. Re-measured when
  // the width changes (window resize, sidebar, text size setting).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open, lines]);

  if (!text) return null;
  return (
    <div className="expandable-text">
      <p
        ref={ref}
        className={`${className}${open ? "" : " is-clamped"}`}
        style={open ? undefined : { WebkitLineClamp: lines }}
      >
        {text}
      </p>
      {(clipped || open) && (
        <button
          type="button"
          className="expandable-text-toggle"
          aria-expanded={open}
          data-overview-toggle
          onClick={() => setOpen((o) => !o)}
        >
          {open ? t("details.showLess") : t("details.showMore")}
        </button>
      )}
    </div>
  );
}
