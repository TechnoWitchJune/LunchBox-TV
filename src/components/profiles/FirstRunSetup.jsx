import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import ProfileEditor from "./ProfileEditor";
import { sessionStore } from "../../store/session";
import { restoreBackup } from "../../utils/backup";
import { beginOnboarding } from "../../utils/onboarding";

/**
 * First launch (or after Reset App): the library is empty, so the user makes
 * their own profile rather than landing in a default one. Someone
 * reinstalling can restore a backup here instead, which brings its profiles
 * back without leaving a stray empty one behind.
 */
export default function FirstRunSetup() {
  const { t } = useTranslation();
  const fileRef = useRef(null);
  const [status, setStatus] = useState(null);
  const [total, setTotal] = useState(null);
  useEffect(() => {
    let on = true;
    beginOnboarding().then((n) => on && setTotal(n));
    return () => {
      on = false;
    };
  }, []);

  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const backup = JSON.parse(ev.target.result);
        if (!backup?.data) throw new Error(t("settings.backup.invalidFile"));
        // Upstream (v1) backups have no profiles; they import into one.
        if (!(backup.version >= 2 || backup.data.library)) {
          throw new Error(t("profiles.firstRunLegacyBackup"));
        }
        await restoreBackup(backup, null);
        setStatus({ ok: true, text: t("settings.backup.restored") });
        setTimeout(() => window.location.reload(), 1200);
      } catch (err) {
        setStatus({
          ok: false,
          text: err.message || t("settings.backup.couldNotRead"),
        });
      }
    };
    reader.readAsText(file);
  };

  return (
    <ProfileEditor
      profile={null}
      firstRun
      stepLabel={total ? t("setup.stepOf", { n: 1, total }) : null}
      onDone={(r) => r?.id && sessionStore.getState().finishSetup(r.id)}
    >
      <div className="first-run-restore">
        <span>{t("profiles.firstRunRestoreHint")}</span>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => fileRef.current?.click()}
        >
          {t("profiles.firstRunRestore")}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={onFile}
        />
      </div>
      {status && (
        <div
          className={status.ok ? "first-run-status" : "profile-error"}
          role={status.ok ? "status" : "alert"}
        >
          {status.text}
        </div>
      )}
    </ProfileEditor>
  );
}
