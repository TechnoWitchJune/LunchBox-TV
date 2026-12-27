// Pick any colour: a grid of swatches (works with mouse, keyboard and pad)
// plus a hex field you can type into (#3fa9f5 or #3af).
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { colorGrid, normalizeHex } from "../../utils/appearance";

/** A hex text field: applies valid colours as you type, flags invalid ones. */
export function HexInput({ value, onChange, label, className = "" }) {
  const { t } = useTranslation();
  const [text, setText] = useState(value || "");
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText(value || "");
    setBad(false);
  }, [value]);
  return (
    <input
      className={`color-hex-input${bad ? " color-hex-input--bad" : ""} ${className}`}
      value={text}
      spellCheck={false}
      maxLength={7}
      aria-label={label || t("colorPicker.hex")}
      aria-invalid={bad || undefined}
      placeholder="#rrggbb"
      onChange={(e) => {
        setText(e.target.value);
        const hex = normalizeHex(e.target.value);
        // 3-digit codes apply on blur/Enter, so typing "#3fa" isn't jumpy.
        if (hex && e.target.value.replace("#", "").length === 6) {
          setBad(false);
          onChange(hex);
        }
      }}
      onBlur={() => {
        const hex = normalizeHex(text);
        if (hex) {
          setBad(false);
          if (hex !== value) onChange(hex);
        } else setBad(!!text);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        e.stopPropagation();
      }}
    />
  );
}

/** `rows`: the grid's lightness rows (colorGrid), e.g. darker for backgrounds. */
export default function ColorPicker({ value, onChange, rows }) {
  const { t } = useTranslation();
  const rowsKey = rows?.join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const grid = useMemo(() => colorGrid(rows ? { rows } : {}), [rowsKey]);
  const current = normalizeHex(value);
  return (
    <div className="color-picker" data-color-picker>
      <div
        className="color-grid"
        role="group"
        aria-label={t("colorPicker.grid")}
        style={{ gridTemplateColumns: `repeat(${grid[0].length}, 1fr)` }}
      >
        {grid.flat().map((hex) => (
          <button
            key={hex}
            type="button"
            className={`color-cell${current === hex ? " active" : ""}`}
            style={{ background: hex }}
            aria-label={hex}
            aria-pressed={current === hex}
            title={hex}
            data-hex={hex}
            onClick={() => onChange(hex)}
          />
        ))}
      </div>
      <div className="color-picker-row">
        <span
          className="color-preview"
          style={{ background: current || "transparent" }}
          aria-hidden
        />
        <HexInput value={current || ""} onChange={onChange} />
        <span className="color-picker-hint">{t("colorPicker.hint")}</span>
      </div>
    </div>
  );
}
