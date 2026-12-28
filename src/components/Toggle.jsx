import { rem } from "../utils/rem";

/**
 * An on / off switch in the theme's accent colour: the one used everywhere
 * (Settings, the profile editor). A real button with role="switch", so
 * it's reachable by Tab and controller and announces its state. Inside a
 * <label>, clicking the label's text flips it too.
 */
export default function Toggle({ value, onChange, title, disabled, ...rest }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!value}
      disabled={disabled}
      {...rest}
      onClick={() => !disabled && onChange(!value)}
      title={title}
      style={{
        background: value ? "var(--accent)" : "var(--surface2)",
        border: "1px solid " + (value ? "var(--accent)" : "var(--border)"),
        borderRadius: "1.25rem",
        width: "2.5rem",
        height: "1.375rem",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.5 : 1,
        position: "relative",
        flexShrink: 0,
        padding: 0,
        transition: "background 0.2s, border-color 0.2s",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: "0.125rem",
          left: rem(value ? 20 : 2),
          width: "1rem",
          height: "1rem",
          background: "#fff",
          borderRadius: "50%",
          transition: "left 0.2s",
          boxShadow: "0 1px 0.1875rem rgba(0,0,0,0.3)",
        }}
      />
    </button>
  );
}
