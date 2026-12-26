import { useTranslation } from "react-i18next";
import Avatar from "./Avatar";
import PinPad from "./PinPad";
import { sessionStore, useSession, settingsGuardOf } from "../../store/session";

/**
 * Ask for the PIN that guards something:
 * - `profile` given: unlock that profile's settings (its own PIN, or an
 *   adult's PIN for a kid profile).
 * - no `profile`: prove an adult is present (adding a profile).
 */
export default function GuardPad({
  profile = null,
  reason,
  onUnlocked,
  onCancel,
}) {
  const { t } = useTranslation();
  const profiles = useSession((s) => s.profiles);
  const kind = profile ? settingsGuardOf(profile, profiles) : "adult";

  const why = reason
    ? reason
    : !profile
      ? t("profiles.addNeedsAdult")
      : kind === "adult"
        ? t("profiles.kidLocked", { name: profile.name })
        : t("profiles.settingsLocked", { name: profile.name });

  return (
    <div className="guard-pad">
      {profile && <Avatar profile={profile} size={72} />}
      <p className="profile-pin-why">{why}</p>
      <PinPad
        title={
          kind === "adult"
            ? t("profiles.adultPin")
            : t("profiles.pinFor", { name: profile?.name })
        }
        onCancel={onCancel}
        onSubmit={async (pin) => {
          const s = sessionStore.getState();
          const ok = profile
            ? await s.unlockSettings(profile.id, pin)
            : await s.verifyAdultPin(pin);
          if (ok) onUnlocked();
          return ok;
        }}
      />
    </div>
  );
}
