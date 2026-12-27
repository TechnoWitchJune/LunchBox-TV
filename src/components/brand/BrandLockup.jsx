import brand from "../../brand.json";
import { AppLogo } from "../Icons";

/**
 * The mark + wordmark, together (§10.5): profile picker header, title bar,
 * Settings → About, the expanded rail and the launch animation. The mark is
 * branding/logo.png in the accent colour; the wordmark is brand.json's,
 * in the display face. Sizes: sm (title bar), md, lg, xl (splash).
 */
export default function BrandLockup({ size = "md", className = "" }) {
  return (
    <span
      className={`brand-lockup brand-lockup--${size} ${className}`.trim()}
      role="img"
      aria-label={brand.name}
    >
      <span className="brand-lockup-mark">
        <AppLogo decorative />
      </span>
      <span className="brand-lockup-word" aria-hidden="true">
        {brand.wordmark}
      </span>
    </span>
  );
}
