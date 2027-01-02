import { useEffect, useRef, useState } from "react";
import BrandLockup from "../brand/BrandLockup";
import { useTranslation } from "react-i18next";
import Avatar from "./Avatar";
import PinPad from "./PinPad";
import ProfileEditor from "./ProfileEditor";
import GuardPad from "./GuardPad";
import PowerMenu, { PICKER_POWER_OPTIONS } from "../PowerMenu";
import { PowerIcon } from "../Icons";
import { useSession, sessionStore, adultsWithPin } from "../../store/session";

export const MAX_PROFILES = 8;

/** "Who's watching?" — pick, add, edit profiles. */
export default function ProfilePicker() {
  const { t } = useTranslation();
  const profiles = useSession((s) => s.profiles);
  const adultVerified = useSession((s) => s.adultVerified);
  // pick | manage | edit | pin (entering) | unlock (editing a guarded profile)
  const [mode, setMode] = useState(() => ({
    kind: sessionStore.getState().pickerMode === "manage" ? "manage" : "pick",
  }));
  const [error, setError] = useState(null);
  const [power, setPower] = useState(null); // the Power button, while its menu is open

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

  // Editing a profile asks for whichever PIN guards it; adding one needs an
  // adult's PIN once any adult has one. Unlocks last until "Done".
  const edit = (p) => {
    const s = sessionStore.getState();
    const locked = p
      ? !s.isSettingsUnlocked(p.id)
      : adultsWithPin(profiles).length > 0 && !adultVerified;
    setMode(
      locked ? { kind: "unlock", profile: p } : { kind: "edit", profile: p },
    );
  };

  const leaveManage = () => {
    sessionStore.getState().lockSettings();
    sessionStore.setState({ pickerMode: "pick" });
    setMode({ kind: "pick" });
  };

  // B / Esc steps back (the controller has no other way out of these). The
  // PIN pad handles its own Esc first; the editor has its own Cancel (with
  // its unsaved-changes check), so it's left alone.
  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const m = modeRef.current;
      if (m.kind === "pin") setMode({ kind: "pick" });
      else if (m.kind === "unlock") setMode({ kind: "manage" });
      else if (m.kind === "manage") leaveManageRef.current();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const leaveManageRef = useRef(leaveManage);
  leaveManageRef.current = leaveManage;

  if (mode.kind === "edit") {
    return (
      <ProfileEditor
        profile={mode.profile}
        onDone={() => setMode({ kind: "manage" })}
      />
    );
  }

  if (mode.kind === "unlock") {
    return (
      <div className="profiles-screen">
        <GuardPad
          profile={mode.profile}
          onCancel={() => setMode({ kind: "manage" })}
          onUnlocked={() => setMode({ kind: "edit", profile: mode.profile })}
        />
      </div>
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
      <BrandLockup size="lg" className="profiles-brand" />
      <h1 className="profiles-title">
        {managing ? t("profiles.manageTitle") : t("profiles.whoTitle")}
      </h1>
      <div className="profiles-grid">
        {profiles.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`profile-tile${managing ? " profile-tile-managing" : ""}`}
            onClick={() => (managing ? edit(p) : enter(p))}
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
            onClick={() => edit(null)}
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
          onClick={() =>
            managing ? leaveManage() : setMode({ kind: "manage" })
          }
        >
          {managing ? t("profiles.done") : t("profiles.manage")}
        </button>
      </div>
      {/* Bottom right (feedback.md): Exit · Sleep · Restart · Shut down
          without opening a profile. */}
      <button
        type="button"
        className="profiles-power"
        data-picker-power
        data-focus-fill
        aria-label={t("rail.power")}
        onClick={(e) => setPower(e.currentTarget)}
      >
        <PowerIcon />
        <span>{t("rail.power")}</span>
      </button>
      {power && (
        <PowerMenu
          options={PICKER_POWER_OPTIONS}
          returnFocus={power}
          onClose={() => setPower(null)}
        />
      )}
    </div>
  );
}
