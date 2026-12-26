import { useState } from "react";
import { useTranslation } from "react-i18next";
import Avatar from "./Avatar";
import PinPad from "./PinPad";
import ProfileEditor from "./ProfileEditor";
import { useSession, sessionStore } from "../../store/session";

export const MAX_PROFILES = 8;

/** "Who's watching?" — pick, add, edit profiles. */
export default function ProfilePicker() {
  const { t } = useTranslation();
  const profiles = useSession((s) => s.profiles);
  const [mode, setMode] = useState({ kind: "pick" }); // pick | manage | edit | pin
  const [error, setError] = useState(null);

  const enter = async (p) => {
    setError(null);
    if (p.has_pin) {
      setMode({ kind: "pin", profile: p });
      return;
    }
    try {
      await sessionStore.getState().activate(p.id);
    } catch (e) {
      setError(String(e?.message || e));
    }
  };

  if (mode.kind === "edit") {
    return (
      <ProfileEditor
        profile={mode.profile}
        canDelete={profiles.length > 1}
        onDone={() => setMode({ kind: "manage" })}
      />
    );
  }

  if (mode.kind === "pin") {
    const p = mode.profile;
    return (
      <div className="profiles-screen">
        <Avatar profile={p} size={96} />
        <PinPad
          title={t("profiles.pinFor", { name: p.name })}
          onCancel={() => setMode({ kind: "pick" })}
          onSubmit={async (pin) => {
            const ok = await sessionStore.getState().verifyPin(p.id, pin);
            if (ok) await sessionStore.getState().activate(p.id);
            return ok;
          }}
        />
      </div>
    );
  }

  const managing = mode.kind === "manage";
  return (
    <div className="profiles-screen">
      <h1 className="profiles-title">
        {managing ? t("profiles.manageTitle") : t("profiles.whoTitle")}
      </h1>
      <div className="profiles-grid">
        {profiles.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`profile-tile${managing ? " profile-tile-managing" : ""}`}
            onClick={() =>
              managing ? setMode({ kind: "edit", profile: p }) : enter(p)
            }
          >
            <span className="profile-tile-avatar">
              <Avatar profile={p} size={120} />
              {managing && <span className="profile-tile-edit">✎</span>}
            </span>
            <span className="profile-tile-name">
              {p.name}
              {!!p.is_kid && (
                <span className="profile-badge">{t("profiles.kidBadge")}</span>
              )}
              {p.has_pin && (
                <span className="profile-lock" title={t("profiles.pinOn")}>
                  🔒
                </span>
              )}
            </span>
          </button>
        ))}
        {profiles.length < MAX_PROFILES && (
          <button
            type="button"
            className="profile-tile"
            onClick={() => setMode({ kind: "edit", profile: null })}
          >
            <span className="profile-tile-avatar profile-tile-add">+</span>
            <span className="profile-tile-name">{t("profiles.add")}</span>
          </button>
        )}
      </div>
      {error && (
        <div className="profile-error" role="alert">
          {error}
        </div>
      )}
      <div className="profiles-actions">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setMode({ kind: managing ? "pick" : "manage" })}
        >
          {managing ? t("profiles.done") : t("profiles.manage")}
        </button>
      </div>
    </div>
  );
}
