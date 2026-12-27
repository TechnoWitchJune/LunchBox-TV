import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import App from "./App";
import ProfilePicker from "./components/profiles/ProfilePicker";
import FirstRunSetup from "./components/profiles/FirstRunSetup";
import { useSession, sessionStore } from "./store/session";

/**
 * Profile gate. <App> is keyed by the active profile, so switching profiles
 * remounts it and every component re-reads that profile's settings.
 */
export default function Root() {
  const status = useSession((s) => s.status);
  const activeProfileId = useSession((s) => s.activeProfileId);
  const error = useSession((s) => s.error);
  const { t } = useTranslation();

  useEffect(() => {
    sessionStore.getState().start();
  }, []);

  if (status === "ready") return <App key={activeProfileId} />;
  if (status === "picker") return <ProfilePicker />;
  if (status === "setup") return <FirstRunSetup />;
  if (status === "error") {
    return (
      <div className="profiles-screen">
        <h1 className="profiles-title">{t("profiles.openFailed")}</h1>
        <p className="profile-error">{error}</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => sessionStore.getState().start()}
        >
          {t("profiles.retry")}
        </button>
      </div>
    );
  }
  return <div className="profiles-screen" aria-busy="true" />;
}
