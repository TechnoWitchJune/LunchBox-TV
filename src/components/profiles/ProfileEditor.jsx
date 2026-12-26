import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Avatar from "./Avatar";
import PinPad from "./PinPad";
import { sessionStore } from "../../store/session";

// Age limit applied to a newly created kid profile (editable later in that
// profile's Settings → Content).
export const KID_DEFAULT_AGE_LIMIT = 12;

/**
 * Create (profile = null) or edit a profile. Avatar and PIN for a new profile
 * are held in memory and applied right after it is created.
 */
export default function ProfileEditor({ profile, canDelete, onDone }) {
  const { t } = useTranslation();
  const isNew = !profile;
  const [name, setName] = useState(profile?.name ?? "");
  const [isKid, setIsKid] = useState(!!profile?.is_kid);
  const [avatar, setAvatar] = useState(profile?.avatar ?? null);
  const [hasPin, setHasPin] = useState(!!profile?.has_pin);
  const [pendingPin, setPendingPin] = useState(null); // new profiles only
  const [pinStep, setPinStep] = useState(null); // null | {first?: string}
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
  const preview = { id: profile?.id ?? "new", name: name || "?", avatar };

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(
        String(e?.message || e).replace(
          /^Error invoking remote method '[^']+': (Error: )?/,
          "",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const chooseAvatar = () =>
    run(async () => {
      const sha = await window.electron.library.importAvatar();
      if (sha) setAvatar(sha);
    });

  const save = () =>
    run(async () => {
      if (isNew) {
        const p = await session.createProfile({ name, is_kid: isKid, avatar });
        if (pendingPin) await session.setPin(p.id, pendingPin);
        if (isKid) {
          await window.electron.library.call(
            "setSetting",
            p.id,
            "ageLimit",
            KID_DEFAULT_AGE_LIMIT,
          );
        }
      } else {
        await session.updateProfile(profile.id, {
          name,
          is_kid: isKid,
          avatar,
        });
      }
      onDone();
    });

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

  if (pinStep) {
    return (
      <div className="profiles-screen">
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
            else await session.setPin(profile.id, pin);
            setHasPin(true);
            setPinStep(null);
            return true;
          }}
        />
      </div>
    );
  }

  return (
    <div className="profiles-screen">
      <h1 className="profiles-title">
        {isNew ? t("profiles.addTitle") : t("profiles.editTitle")}
      </h1>
      <div className="profile-editor">
        <div className="profile-editor-avatar">
          <Avatar profile={preview} size={128} />
          <button
            type="button"
            className="btn btn-secondary"
            onClick={chooseAvatar}
            disabled={busy}
          >
            {t("profiles.chooseImage")}
          </button>
          {avatar && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setAvatar(null)}
              disabled={busy}
            >
              {t("profiles.removeImage")}
            </button>
          )}
        </div>
        <div className="profile-editor-fields">
          <label className="profile-field">
            <span>{t("profiles.name")}</span>
            <input
              className="apikey-input"
              value={name}
              maxLength={40}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && name.trim() && save()}
            />
          </label>
          <label className="profile-field profile-field-row">
            <input
              type="checkbox"
              checked={isKid}
              onChange={(e) => setIsKid(e.target.checked)}
            />
            <span>
              {t("profiles.kid")}
              <small>
                {t("profiles.kidHint", { age: KID_DEFAULT_AGE_LIMIT })}
              </small>
            </span>
          </label>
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
          {error && (
            <div className="profile-error" role="alert">
              {error}
            </div>
          )}
        </div>
      </div>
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
            {t("profiles.save")}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onDone}
            disabled={busy}
          >
            {t("profiles.cancel")}
          </button>
          {!isNew && canDelete && (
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
    </div>
  );
}
