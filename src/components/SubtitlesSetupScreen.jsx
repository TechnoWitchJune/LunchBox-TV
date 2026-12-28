// First-run step after downloads (user request 2026-12-26): the subtitle
// providers' keys. Optional and skippable like downloads; shown once per
// device, and not at all when both keys are already stored.
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppLogo } from "./Icons";
import { secureStorage, storage, STORAGE_KEYS } from "../utils/storage";

export const SUBTITLES_SETUP_SEEN_KEY = "subtitlesSetupSeen";

/** Whether the step has anything to ask: a key is missing and not seen. */
export async function subtitlesSetupNeeded() {
  if (!window.electron || storage.get(SUBTITLES_SETUP_SEEN_KEY)) return false;
  const [subdl, wyzie] = await Promise.all([
    secureStorage.get(STORAGE_KEYS.SUBDL_API_KEY).catch(() => ""),
    secureStorage.get(STORAGE_KEYS.WYZIE_API_KEY).catch(() => ""),
  ]);
  return !(subdl && wyzie);
}

export default function SubtitlesSetupScreen({ onDone, step = null }) {
  const { t } = useTranslation();
  const [wyzie, setWyzie] = useState("");
  const [subdl, setSubdl] = useState("");
  const [wyzieState, setWyzieState] = useState(null); // null|"checking"|"ok"|{error}
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    secureStorage.get(STORAGE_KEYS.WYZIE_API_KEY).then((v) => {
      if (v) {
        setWyzie(v);
        setWyzieState("ok");
      }
    });
    secureStorage.get(STORAGE_KEYS.SUBDL_API_KEY).then((v) => v && setSubdl(v));
  }, []);

  const finish = () => {
    storage.set(SUBTITLES_SETUP_SEEN_KEY, true);
    onDone();
  };

  const redeem = async () => {
    setWyzieState("checking");
    try {
      const res = await window.electron.wyzieOpenRedeem();
      if (res?.ok && res.key) {
        setWyzie(res.key);
        setWyzieState("ok");
      } else if (res?.cancelled) setWyzieState(null);
      else setWyzieState({ error: t("subtitlesSetup.redeemFailed") });
    } catch (e) {
      setWyzieState({ error: e.message });
    }
  };

  const save = async () => {
    setSaving(true);
    // A pasted Wyzie key is checked first; SubDL has no check endpoint.
    if (wyzie.trim() && wyzieState !== "ok") {
      setWyzieState("checking");
      const res = await window.electron
        .wyzieValidateKey(wyzie.trim())
        .catch((e) => ({ ok: false, error: e.message }));
      if (!res?.ok) {
        setWyzieState({ error: res?.error || t("subtitlesSetup.invalidKey") });
        setSaving(false);
        return;
      }
      setWyzieState("ok");
    }
    if (wyzie.trim())
      await secureStorage.set(STORAGE_KEYS.WYZIE_API_KEY, wyzie.trim());
    if (subdl.trim())
      await secureStorage.set(STORAGE_KEYS.SUBDL_API_KEY, subdl.trim());
    setSaving(false);
    finish();
  };

  const link = (href) => (e) => {
    e.preventDefault();
    window.electron?.openExternal(href);
  };
  const err =
    wyzieState && typeof wyzieState === "object" ? wyzieState.error : null;

  return (
    <div className="apikey-modal first-run-subtitles">
      <div className="apikey-box">
        <div className="apikey-logo">
          <AppLogo />
        </div>
        {step && (
          <div className="onboarding-step">
            {t("setup.stepOf", { n: step.n, total: step.total })}
          </div>
        )}
        <div className="apikey-title">{t("subtitlesSetup.title")}</div>
        <p className="apikey-sub">{t("subtitlesSetup.subtitle")}</p>

        <div className="subs-setup-provider">
          <div className="subs-setup-name">Wyzie Subs</div>
          <div className="subs-setup-desc">{t("subtitlesSetup.wyzieDesc")}</div>
          <div className="subs-setup-row">
            <input
              className={`apikey-input${err ? " apikey-input-error" : ""}`}
              placeholder={t("subtitlesSetup.wyziePlaceholder")}
              aria-label={t("subtitlesSetup.wyziePlaceholder")}
              value={wyzie}
              data-wyzie-key
              onChange={(e) => {
                setWyzie(e.target.value);
                setWyzieState(null);
              }}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={redeem}
              disabled={wyzieState === "checking"}
            >
              {t("subtitlesSetup.getKey")}
            </button>
          </div>
          {wyzieState === "ok" && (
            <div className="subs-setup-ok">✓ {t("subtitlesSetup.keyOk")}</div>
          )}
          {err && <div className="profile-error">{err}</div>}
        </div>

        <div className="subs-setup-provider">
          <div className="subs-setup-name">SubDL</div>
          <div className="subs-setup-desc">
            {t("subtitlesSetup.subdlDesc")}{" "}
            <a
              className="apikey-link"
              href="https://subdl.com/settings"
              onClick={link("https://subdl.com/settings")}
            >
              subdl.com → Settings
            </a>
          </div>
          <input
            className="apikey-input"
            placeholder={t("subtitlesSetup.subdlPlaceholder")}
            aria-label={t("subtitlesSetup.subdlPlaceholder")}
            value={subdl}
            data-subdl-key
            onChange={(e) => setSubdl(e.target.value)}
          />
        </div>

        <button
          className="btn btn-primary"
          style={{
            width: "100%",
            justifyContent: "center",
            padding: "0.8125rem",
          }}
          onClick={save}
          disabled={saving || (!wyzie.trim() && !subdl.trim())}
          data-subs-save
        >
          {saving ? t("setup.checking") : t("subtitlesSetup.save")}
        </button>
        <button
          type="button"
          className="btn btn-ghost subs-setup-later"
          data-setup-later
          onClick={finish}
        >
          {t("downloadsSetup.later")}
        </button>
        <div className="onboarding-skip-hint">
          {t("subtitlesSetup.laterHint")}
        </div>
      </div>
    </div>
  );
}
