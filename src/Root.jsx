import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import App from "./App";
import ProfilePicker from "./components/profiles/ProfilePicker";
import FirstRunSetup from "./components/profiles/FirstRunSetup";
import LaunchSplash from "./components/brand/LaunchSplash";
import PreAppInput from "./components/PreAppInput";
import { useSession, sessionStore } from "./store/session";
import { storage, STORAGE_KEYS } from "./utils/storage";
import { installThemeRuntime } from "./utils/themeRuntime";
import { installFullscreen } from "./utils/windowFullscreen";
import { applyUiScale, applyOverscan, DEFAULT_OVERSCAN } from "./utils/uiScale";
import { applyCardsPerRow, loadCardsPerRow } from "./utils/cardsPerRow";

/**
 * Device-wide appearance, before anything renders: the profile picker is the
 * first screen on a TV, so it needs the theme, Interface size and overscan
 * too (they used to wait for a profile to open).
 */
function useDeviceAppearance() {
  useEffect(() => {
    // Theme, accent and background; user themes hot-reload (WP7)
    const stopThemes = installThemeRuntime();
    // Interface size (rem scale) and TV overscan (WP6)
    applyUiScale(storage.get(STORAGE_KEYS.UI_SCALE) ?? "auto");
    applyOverscan(storage.get(STORAGE_KEYS.OVERSCAN) ?? DEFAULT_OVERSCAN);
    // Cards per row (5–9), the old compact switch's replacement
    applyCardsPerRow(loadCardsPerRow());
    document.body.classList.toggle(
      "no-anim",
      !!storage.get(STORAGE_KEYS.REDUCE_ANIMATIONS),
    );
    // Fullscreen state + F11 (the window itself opens fullscreen already)
    const stopFullscreen = installFullscreen();
    return () => {
      stopThemes();
      stopFullscreen();
    };
  }, []);
}

/**
 * Profile gate. <App> is keyed by the active profile, so switching profiles
 * remounts it and every component re-reads that profile's settings.
 */
export default function Root() {
  useDeviceAppearance();
  const status = useSession((s) => s.status);
  return (
    <>
      <Screen />
      {status !== "ready" && <PreAppInput />}
      <LaunchSplash />
    </>
  );
}

function Screen() {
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
