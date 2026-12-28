// A two-colour background gradient (Settings → Appearance → Background):
// presets, then the two colours (one swatch grid, switched between them),
// the angle and the balance (where the colours meet). Every control is a
// button, so it works the same with mouse, keyboard and controller.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import ColorPicker from "./ColorPicker";
import {
  GRADIENT_PRESETS,
  gradientCss,
  normAngle,
  clampMid,
  MID_MIN,
  MID_MAX,
} from "../../utils/themeSchema";

// Darker shades than the accent picker: these sit behind the whole app.
const BG_ROWS = [0.08, 0.14, 0.22, 0.32, 0.45];
const ANGLE_STEP = 15;
const MID_STEP = 5;

const same = (a, b) =>
  a.from === b.from && a.to === b.to && a.angle === b.angle && a.mid === b.mid;

function Stepper({ label, value, onStep, kind, canDown, canUp, children }) {
  const { t } = useTranslation();
  return (
    <div className="gradient-stepper" role="group" aria-label={label}>
      <span className="gradient-stepper-label">{label}</span>
      <button
        type="button"
        className="btn btn-ghost gradient-step"
        data-gradient-step={`${kind}-down`}
        aria-label={t("settings.appearance.gradient.less", { what: label })}
        disabled={!canDown}
        onClick={() => onStep(-1)}
      >
        −
      </button>
      <span className="gradient-stepper-value" aria-live="polite">
        {children}
        {value}
      </span>
      <button
        type="button"
        className="btn btn-ghost gradient-step"
        data-gradient-step={`${kind}-up`}
        aria-label={t("settings.appearance.gradient.more", { what: label })}
        disabled={!canUp}
        onClick={() => onStep(1)}
      >
        +
      </button>
    </div>
  );
}

export default function GradientEditor({ value, onChange }) {
  const { t } = useTranslation();
  const [stop, setStop] = useState("from"); // which colour the grid edits
  const g = value;
  const set = (patch) => onChange({ ...g, ...patch });

  return (
    <div className="gradient-editor" data-gradient-editor>
      <div
        className="gradient-preview"
        style={{ background: gradientCss(g) }}
        data-gradient-preview
        aria-hidden
      />

      <div className="settings-field-label">
        {t("settings.appearance.gradient.presets")}
      </div>
      <div className="settings-choice-row gradient-presets" role="group">
        {GRADIENT_PRESETS.map((p) => {
          const on = same(p, g);
          return (
            <button
              key={p.id}
              type="button"
              className={`gradient-preset${on ? " active" : ""}`}
              data-gradient-preset={p.id}
              aria-pressed={on}
              onClick={() =>
                onChange({ from: p.from, to: p.to, angle: p.angle, mid: p.mid })
              }
            >
              <span
                className="gradient-preset-swatch"
                style={{ background: gradientCss(p) }}
                aria-hidden
              />
              {t(`settings.appearance.gradients.${p.id}`)}
            </button>
          );
        })}
      </div>

      <div className="settings-field-label">
        {t("settings.appearance.gradient.colours")}
      </div>
      <div className="settings-choice-row" role="group">
        {["from", "to"].map((k, i) => (
          <button
            key={k}
            type="button"
            className={
              stop === k ? "btn btn-ghost btn-chosen" : "btn btn-ghost"
            }
            data-gradient-stop={k}
            aria-pressed={stop === k}
            onClick={() => setStop(k)}
          >
            <span
              className="gradient-stop-swatch"
              style={{ background: g[k] }}
              aria-hidden
            />
            {t("settings.appearance.gradient.colour", { n: i + 1 })}
          </button>
        ))}
        <button
          type="button"
          className="btn btn-ghost"
          data-gradient-swap
          onClick={() => set({ from: g.to, to: g.from })}
        >
          {t("settings.appearance.gradient.swap")}
        </button>
      </div>
      <ColorPicker
        value={g[stop]}
        rows={BG_ROWS}
        onChange={(hex) => set({ [stop]: hex })}
      />

      <div className="gradient-steppers">
        <Stepper
          label={t("settings.appearance.gradient.angle")}
          kind="angle"
          value={`${g.angle}°`}
          canDown
          canUp
          onStep={(d) => set({ angle: normAngle(g.angle + d * ANGLE_STEP) })}
        >
          <span
            className="gradient-angle-arrow"
            style={{ transform: `rotate(${g.angle}deg)` }}
            aria-hidden
          >
            ↑
          </span>
        </Stepper>
        <Stepper
          label={t("settings.appearance.gradient.balance")}
          kind="mid"
          value={`${g.mid}%`}
          canDown={g.mid > MID_MIN}
          canUp={g.mid < MID_MAX}
          onStep={(d) => set({ mid: clampMid(g.mid + d * MID_STEP) })}
        />
      </div>
    </div>
  );
}
