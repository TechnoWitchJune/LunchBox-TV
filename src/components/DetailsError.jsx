import { useTranslation } from "react-i18next";

/** A details page whose TMDB fetch failed (§17.5 WP8: failures are visible). */
export default function DetailsError({ onRetry }) {
  const { t } = useTranslation();
  return (
    <div className="home-error-card details-error" role="alert">
      <span>{t("details.loadError")}</span>
      <button type="button" className="btn btn-secondary" onClick={onRetry}>
        {t("home.offline.retry")}
      </button>
    </div>
  );
}
