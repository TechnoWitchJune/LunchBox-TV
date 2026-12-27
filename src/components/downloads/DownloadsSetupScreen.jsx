import { useTranslation } from "react-i18next";
import { AppLogo } from "../Icons";
import DownloadsSetup from "./DownloadsSetup";

/** First-run step after the profile and TMDB token (user request 2026-12-26). */
export default function DownloadsSetupScreen({ onDone, step = null }) {
  const { t } = useTranslation();
  return (
    <div className="apikey-modal first-run-downloads">
      <div className="apikey-box">
        <div className="apikey-logo">
          <AppLogo />
        </div>
        {step && (
          <div className="onboarding-step">
            {t("setup.stepOf", { n: step.n, total: step.total })}
          </div>
        )}
        <div className="apikey-title">{t("downloadsSetup.title")}</div>
        <p className="apikey-sub">{t("downloadsSetup.subtitle")}</p>
        <DownloadsSetup onDone={onDone} onSkip={onDone} />
      </div>
    </div>
  );
}
