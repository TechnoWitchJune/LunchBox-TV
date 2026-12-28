import { useEffect, useRef, useState } from "react";
import Toggle from "../Toggle";
import { useTranslation } from "react-i18next";
import Avatar from "./Avatar";
import AvatarPicker from "./AvatarPicker";
import { seedOf } from "../../utils/avatarStyles";
import PinPad from "./PinPad";
import { sessionStore, useSession, adultsWithPin } from "../../store/session";
import { storage, STORAGE_KEYS } from "../../utils/storage";

// Age limit applied when a profile becomes a kid profile (editable later in
// that profile's Settings → Profile settings → Content).
export const KID_DEFAULT_AGE_LIMIT = 12;

const cleanError = (e) =>
  String(e?.message || e).replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    "",
  );

/** May this profile be deleted? Keeps at least one adult (see profileGuard). */
export function canDeleteProfile(profile, profiles) {
  if (!profile || profiles.length <= 1) return false;
  if (profile.is_kid) return true;
  return profiles.filter((p) => !p.is_kid).length > 1;
}

/**
 * Create (profile = null) or edit a profile. Avatar and PIN for a new profile
 * are held in memory and applied right after it is created.
 *
 * `embedded` renders it inside Settings instead of as a full screen.
 * Making a kid profile needs an adult's PIN; if no adult has one yet, the
 * editor asks for one to be set first (kids can't undo their own limits).
 */
export default function ProfileEditor({
  profile,
  onDone,
  embedded = false,
  firstRun = false, // the very first profile: always an adult, no Cancel
  stepLabel = null, // "Step 1 of 3" during first run
  children, // extra content under the actions (first-run restore)
}) {
  const { t } = useTranslation();
  const profiles = useSession((s) => s.profiles);
  const activeProfileId = useSession((s) => s.activeProfileId);
  const adultVerified = useSession((s) => s.adultVerified);
  const isNew = !profile;
  const [name, setName] = useState(profile?.name ?? "");
  const [isKid, setIsKid] = useState(!!profile?.is_kid);
  const [avatar, setAvatar] = useState(profile?.avatar ?? null);
  // "Keep this generated picture": the name it was drawn from (or null =
  // follow the name as it changes).
  const [avatarSeed, setAvatarSeed] = useState(profile?.avatar_seed ?? null);
  // Generated style (null = the default, Shape Face).
  const [avatarStyle, setAvatarStyle] = useState(profile?.avatar_style ?? null);
  const [pickerFor, setPickerFor] = useState(null); // the button, when open
  const [hasPin, setHasPin] = useState(!!profile?.has_pin);
  const [pendingPin, setPendingPin] = useState(null); // new profiles only
  const [pinStep, setPinStep] = useState(null); // null | {first?: string}
  // Adult PIN before saving a kid: {mode: "verify"} | {mode: "set", adult, first?}
  const [adultStep, setAdultStep] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteBtn = useRef(null);
  const confirmCancelBtn = useRef(null);
  const confirmOpened = useRef(false);
  // The clicked button unmounts when the row swaps, so move focus explicitly:
  // onto the safe choice when the confirm opens, back to Delete when it closes.
  useEffect(() => {
    if (confirmDelete) {
      confirmOpened.current = true;
      confirmCancelBtn.current?.focus();
    } else if (confirmOpened.current) {
      confirmOpened.current = false;
      deleteBtn.current?.focus();
    }
  }, [confirmDelete]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const session = sessionStore.getState();
  const preview = {
    id: profile?.id ?? "new",
    name: name || "?",
    avatar,
    avatar_seed: avatarSeed,
    avatar_style: avatarStyle,
  };
  const becomingKid = isKid && (isNew || !profile.is_kid);
  const canDelete = !isNew && canDeleteProfile(profile, profiles);

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(cleanError(e));
    } finally {
      setBusy(false);
    }
  };

  const chooseAvatar = () =>
    run(async () => {
      const sha = await window.electron.library.importAvatar();
      if (sha) {
        setAvatar(sha);
        setAvatarSeed(null); // a chosen picture replaces the kept one
      }
    });

  const applyKidDefaults = async (id) => {
    if (id === activeProfileId) {
      // Through the bound settings so this session sees it too.
      storage.set(STORAGE_KEYS.AGE_LIMIT, KID_DEFAULT_AGE_LIMIT);
    } else {
      await window.electron.library.call(
        "setSetting",
        id,
        "ageLimit",
        KID_DEFAULT_AGE_LIMIT,
      );
    }
  };

  const commit = () =>
    run(async () => {
      if (isNew) {
        const p = await session.createProfile({
          name,
          is_kid: isKid,
          avatar,
          avatar_seed: avatar ? null : avatarSeed,
          avatar_style: avatarStyle,
        });
        if (pendingPin && !isKid) await session.setPin(p.id, pendingPin);
        if (isKid) await applyKidDefaults(p.id);
        onDone({ saved: true, id: p.id });
        return;
      } else {
        await session.updateProfile(profile.id, {
          name,
          is_kid: isKid,
          avatar,
          avatar_seed: avatar ? null : avatarSeed,
          avatar_style: avatarStyle,
        });
        if (becomingKid) {
          // Kids are guarded by an adult's PIN, not their own.
          if (profile.has_pin) await session.setPin(profile.id, null);
          await applyKidDefaults(profile.id);
        }
      }
      onDone({ saved: true });
    });

  const save = () => {
    if (!name.trim()) return;
    if (becomingKid && !adultVerified) {
      const others = adultsWithPin(profiles).filter(
        (a) => a.id !== profile?.id,
      );
      if (others.length) {
        setAdultStep({ mode: "verify" });
        return;
      }
      // Nobody can vouch yet: set a PIN on an adult first. Prefer whoever
      // is signed in, if that's an adult other than this profile.
      const adults = profiles.filter((p) => !p.is_kid && p.id !== profile?.id);
      const adult =
        adults.find((a) => a.id === activeProfileId) ?? adults[0] ?? null;
      if (adult) {
        setAdultStep({ mode: "set", adult });
        return;
      }
      // No other adult at all; main refuses with a clear message.
    }
    commit();
  };

  const removePin = () =>
    run(async () => {
      if (isNew) setPendingPin(null);
      else await session.setPin(profile.id, null);
      setHasPin(false);
    });

  const remove = () =>
    run(async () => {
      await session.deleteProfile(profile.id);
      onDone();
    });

  const wrapClass = embedded
    ? "profile-editor-embedded"
    : `profiles-screen${firstRun ? " first-run" : ""}`;

  if (adultStep?.mode === "verify") {
    return (
      <div className={wrapClass}>
        <p className="profile-pin-why">{t("profiles.kidNeedsAdult")}</p>
        <PinPad
          title={t("profiles.adultPin")}
          onCancel={() => setAdultStep(null)}
          onSubmit={async (pin) => {
            const ok = await session.verifyAdultPin(pin);
            if (ok) {
              setAdultStep(null);
              commit();
            }
            return ok;
          }}
        />
      </div>
    );
  }

  if (adultStep?.mode === "set") {
    const { adult, first } = adultStep;
    return (
      <div className={wrapClass}>
        <p className="profile-pin-why">
          {t("profiles.kidNeedsAdultSet", { name: adult.name })}
        </p>
        <PinPad
          key={first ? "confirm" : "first"}
          title={
            first
              ? t("profiles.pinConfirm")
              : t("profiles.adultPinNew", { name: adult.name })
          }
          onCancel={() => setAdultStep(null)}
          onSubmit={async (pin) => {
            if (!first) {
              setAdultStep({ mode: "set", adult, first: pin });
              return true;
            }
            if (pin !== first) {
              setAdultStep({ mode: "set", adult });
              return false;
            }
            try {
              await session.setPin(adult.id, pin);
            } catch (e) {
              setAdultStep(null);
              setError(cleanError(e));
              return true;
            }
            setAdultStep(null);
            commit();
            return true;
          }}
        />
      </div>
    );
  }

  if (pinStep) {
    return (
      <div className={wrapClass}>
        <PinPad
          key={pinStep.first ? "confirm" : "first"}
          title={
            pinStep.first ? t("profiles.pinConfirm") : t("profiles.pinNew")
          }
          onCancel={() => setPinStep(null)}
          onSubmit={async (pin) => {
            if (!pinStep.first) {
              setPinStep({ first: pin });
              return true;
            }
            if (pin !== pinStep.first) {
              setPinStep({});
              return false;
            }
            if (isNew) setPendingPin(pin);
            else {
              try {
                await session.setPin(profile.id, pin);
              } catch (e) {
                setPinStep(null);
                setError(cleanError(e));
                return true;
              }
            }
            setHasPin(true);
            setPinStep(null);
            return true;
          }}
        />
      </div>
    );
  }

  return (
    <div className={wrapClass}>
      {stepLabel && <div className="onboarding-step">{stepLabel}</div>}
      {!embedded && (
        <h1 className="profiles-title">
          {firstRun
            ? t("profiles.firstRunTitle")
            : isNew
              ? t("profiles.addTitle")
              : t("profiles.editTitle")}
        </h1>
      )}
      {firstRun && (
        <p className="profiles-subtitle">{t("profiles.firstRunText")}</p>
      )}
      {embedded ? (
        // Settings → Profile: one column of settings rows, the profile's
        // kind and lock first (feedback: it read as cramped side by side).
        <div className="profile-editor profile-editor--stack">
          {!firstRun && (
            <label className="profile-field profile-field-row">
              <Toggle value={isKid} onChange={setIsKid} data-kid-toggle />
              <span>
                {t("profiles.kid")}
                <small>
                  {t("profiles.kidHint", { age: KID_DEFAULT_AGE_LIMIT })}
                </small>
              </span>
            </label>
          )}
          {isKid ? (
            <div className="profile-field">
              <span>
                {t("profiles.pin")}
                <small>{t("profiles.kidPinNote")}</small>
              </span>
            </div>
          ) : (
            <div className="profile-field profile-field-row">
              <span>
                {t("profiles.pin")}
                <small>
                  {hasPin || pendingPin
                    ? t("profiles.pinOn")
                    : t("profiles.pinOff")}
                </small>
              </span>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setPinStep({})}
                disabled={busy}
              >
                {hasPin || pendingPin
                  ? t("profiles.pinChange")
                  : t("profiles.pinSet")}
              </button>
              {(hasPin || pendingPin) && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={removePin}
                  disabled={busy}
                >
                  {t("profiles.pinRemove")}
                </button>
              )}
            </div>
          )}
          <label className="profile-field">
            <span>{t("profiles.name")}</span>
            <input
              className="apikey-input"
              value={name}
              maxLength={40}
              autoFocus={!embedded}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
            />
          </label>
          <div className="profile-field profile-picture-row">
            <span>{t("profiles.picture")}</span>
            <div className="profile-editor-avatar">
              <Avatar profile={preview} size={embedded ? 96 : 128} />
              <button
                type="button"
                className="btn btn-secondary"
                aria-haspopup="dialog"
                onClick={(e) => setPickerFor(e.currentTarget)}
                disabled={busy}
              >
                {t("profiles.choosePicture")}
              </button>
              {pickerFor && (
                <AvatarPicker
                  anchorEl={pickerFor}
                  seed={seedOf(preview)}
                  selected={avatar ? "photo" : avatarStyle}
                  onClose={() => setPickerFor(null)}
                  onPickStyle={(id) => {
                    setAvatarStyle(id);
                    setAvatar(null); // a generated style replaces a photo
                    setPickerFor(null);
                  }}
                  onPickPhoto={() => {
                    setPickerFor(null);
                    chooseAvatar();
                  }}
                />
              )}
              {!avatar && (
                <label className="profile-field-row profile-keep-generated">
                  <Toggle
                    value={avatarSeed != null}
                    disabled={busy}
                    data-keep-generated
                    // Lock exactly what's shown: with no name yet that's the
                    // placeholder seed ("?").
                    onChange={(on) =>
                      setAvatarSeed(
                        on ? seedOf({ name, avatar_seed: null }) : null,
                      )
                    }
                  />
                  <span>{t("profiles.keepGenerated")}</span>
                </label>
              )}
            </div>
          </div>
          {error && (
            <div className="profile-error" role="alert">
              {error}
            </div>
          )}
        </div>
      ) : (
        <div className="profile-editor">
          <div className="profile-editor-avatar">
            <Avatar profile={preview} size={embedded ? 96 : 128} />
            <button
              type="button"
              className="btn btn-secondary"
              aria-haspopup="dialog"
              onClick={(e) => setPickerFor(e.currentTarget)}
              disabled={busy}
            >
              {t("profiles.choosePicture")}
            </button>
            {pickerFor && (
              <AvatarPicker
                anchorEl={pickerFor}
                seed={seedOf(preview)}
                selected={avatar ? "photo" : avatarStyle}
                onClose={() => setPickerFor(null)}
                onPickStyle={(id) => {
                  setAvatarStyle(id);
                  setAvatar(null); // a generated style replaces a photo
                  setPickerFor(null);
                }}
                onPickPhoto={() => {
                  setPickerFor(null);
                  chooseAvatar();
                }}
              />
            )}
            {!avatar && (
              <label className="profile-field-row profile-keep-generated">
                <Toggle
                  value={avatarSeed != null}
                  disabled={busy}
                  data-keep-generated
                  // Lock exactly what's shown: with no name yet that's the
                  // placeholder seed ("?").
                  onChange={(on) =>
                    setAvatarSeed(
                      on ? seedOf({ name, avatar_seed: null }) : null,
                    )
                  }
                />
                <span>{t("profiles.keepGenerated")}</span>
              </label>
            )}
          </div>
          <div className="profile-editor-fields">
            <label className="profile-field">
              <span>{t("profiles.name")}</span>
              <input
                className="apikey-input"
                value={name}
                maxLength={40}
                autoFocus={!embedded}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && save()}
              />
            </label>
            {!firstRun && (
              <label className="profile-field profile-field-row">
                <Toggle value={isKid} onChange={setIsKid} data-kid-toggle />
                <span>
                  {t("profiles.kid")}
                  <small>
                    {t("profiles.kidHint", { age: KID_DEFAULT_AGE_LIMIT })}
                  </small>
                </span>
              </label>
            )}
            {isKid ? (
              <div className="profile-field">
                <span>
                  {t("profiles.pin")}
                  <small>{t("profiles.kidPinNote")}</small>
                </span>
              </div>
            ) : (
              <div className="profile-field profile-field-row">
                <span>
                  {t("profiles.pin")}
                  <small>
                    {hasPin || pendingPin
                      ? t("profiles.pinOn")
                      : t("profiles.pinOff")}
                  </small>
                </span>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setPinStep({})}
                  disabled={busy}
                >
                  {hasPin || pendingPin
                    ? t("profiles.pinChange")
                    : t("profiles.pinSet")}
                </button>
                {(hasPin || pendingPin) && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={removePin}
                    disabled={busy}
                  >
                    {t("profiles.pinRemove")}
                  </button>
                )}
              </div>
            )}
            {error && (
              <div className="profile-error" role="alert">
                {error}
              </div>
            )}
          </div>
        </div>
      )}
      {confirmDelete ? (
        <div
          key="confirm"
          className="profiles-actions profile-confirm-delete"
          role="alertdialog"
        >
          <span>{t("profiles.deleteConfirm", { name: profile.name })}</span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={remove}
            disabled={busy}
          >
            {t("profiles.deleteYes")}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            ref={confirmCancelBtn}
            onClick={() => setConfirmDelete(false)}
            disabled={busy}
          >
            {t("profiles.cancel")}
          </button>
        </div>
      ) : (
        <div key="actions" className="profiles-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={save}
            disabled={busy || !name.trim()}
          >
            {firstRun ? t("profiles.firstRunCreate") : t("profiles.save")}
          </button>
          {!firstRun && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => onDone()}
              disabled={busy}
            >
              {embedded ? t("profiles.undo") : t("profiles.cancel")}
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              ref={deleteBtn}
              className="btn btn-ghost profile-delete"
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
            >
              {t("profiles.delete")}
            </button>
          )}
        </div>
      )}
      {children}
    </div>
  );
}
