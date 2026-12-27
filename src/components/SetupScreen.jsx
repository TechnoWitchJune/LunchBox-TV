import { useState, useEffect, useRef } from "react";
import { useTranslation, Trans } from "react-i18next";
import { looksLikeToken } from "../utils/tokenFormat";
import { AppLogo, PlayIcon } from "./Icons";
import brand from "../brand.json";

const TMDB_BASE = "https://api.themoviedb.org/3";

async function validateToken(token) {
  // Step 1: Can we reach TMDB at all?
  try {
    const pingRes = await fetch(`${TMDB_BASE}/configuration`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(7000),
    });

    // TMDB is reachable — now check the response
    if (pingRes.status === 401) {
      return { ok: false, reason: "invalid_token" };
    }
    if (pingRes.status === 403) {
      return { ok: false, reason: "forbidden" };
    }
    if (!pingRes.ok) {
      return { ok: false, reason: "tmdb_error", status: pingRes.status };
    }

    // Step 2: Run a real content request to confirm full API access
    const testRes = await fetch(`${TMDB_BASE}/trending/movie/week`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(7000),
    });
    if (!testRes.ok) {
      return { ok: false, reason: "api_error", status: testRes.status };
    }

    return { ok: true };
  } catch (err) {
    if (err.name === "TimeoutError" || err.name === "AbortError") {
      return { ok: false, reason: "timeout" };
    }
    // Network failure — TMDB not reachable
    return { ok: false, reason: "unreachable" };
  }
}

const ERROR_KEYS = {
  invalid_token: "invalidToken",
  forbidden: "forbidden",
  timeout: "timeout",
  unreachable: "unreachable",
  not_jwt: "notJwt",
};

function errorMessage(t, reason, status) {
  const k = ERROR_KEYS[reason];
  if (k)
    return {
      title: t(`setup.errors.${k}.title`),
      body: t(`setup.errors.${k}.body`),
    };
  return {
    title: t("setup.errors.unexpected.title"),
    body: status
      ? t("setup.errors.unexpected.bodyWithStatus", { status })
      : t("setup.errors.unexpected.body"),
  };
}

function ExternalLink({ href, className, children }) {
  return (
    <a
      className={className}
      href={href}
      onClick={(e) => {
        e.preventDefault();
        window.electron.openExternal(href);
      }}
    >
      {children}
    </a>
  );
}

/** @param step optional { n, total } during first run (§17.5 WP8). */
export default function SetupScreen({ onSave, onSkip, step = null }) {
  const { t } = useTranslation();
  const [key, setKey] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(null); // { title, body }
  const inputRef = useRef(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      window.focus();
      inputRef.current?.focus();
    }, 50);
    return () => clearTimeout(t);
  }, []);

  const handleSubmit = async () => {
    const token = key.trim();
    if (!token) return;
    if (!looksLikeToken(token)) {
      setError(errorMessage(t, "not_jwt"));
      return;
    }
    setChecking(true);
    setError(null);
    const result = await validateToken(token);
    setChecking(false);
    if (result.ok) {
      onSave(token);
    } else {
      setError(errorMessage(t, result.reason, result.status));
    }
  };

  return (
    <div className="apikey-modal">
      <div className="apikey-box">
        <div className="apikey-logo">
          <AppLogo />
        </div>
        {step && (
          <div className="onboarding-step">
            {t("setup.stepOf", { n: step.n, total: step.total })}
          </div>
        )}
        <div className="apikey-title">
          {step ? t("setup.title") : brand.wordmark}
        </div>
        <p className="apikey-sub">
          <Trans
            i18nKey="setup.intro"
            components={{
              strong: <strong />,
              em: <em />,
              br: <br />,
              settingsLink: (
                <ExternalLink
                  className="apikey-link"
                  href="https://www.themoviedb.org/settings/api"
                />
              ),
              guideLink: (
                <ExternalLink
                  className="apikey-link"
                  href={`${brand.repoUrl}/blob/main/tmdb-tutorial.md`}
                />
              ),
            }}
          />
        </p>
        <input
          className={`apikey-input${error ? " apikey-input-error" : ""}`}
          placeholder={t("setup.tokenPlaceholder")}
          aria-label={t("setup.title")}
          value={key}
          onChange={(e) => {
            setKey(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => e.key === "Enter" && !checking && handleSubmit()}
          ref={inputRef}
          disabled={checking}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={{
            borderColor: error
              ? "#f44336"
              : focused
                ? "var(--accent)"
                : undefined,
          }}
        />

        {error && (
          <div className="apikey-error-box">
            <div className="apikey-error-title">⚠ {error.title}</div>
            <div className="apikey-error-body">{error.body}</div>
          </div>
        )}

        <button
          className="btn btn-primary"
          style={{
            width: "100%",
            justifyContent: "center",
            padding: "0.8125rem",
            marginTop: error ? 0 : undefined,
          }}
          onClick={handleSubmit}
          disabled={!key.trim() || checking}
        >
          {checking ? (
            <>
              <span className="apikey-spinner" /> {t("setup.checking")}
            </>
          ) : (
            <>
              <PlayIcon /> {t("setup.letsGo")}
            </>
          )}
        </button>

        {onSkip && (
          <button
            onClick={onSkip}
            style={{
              marginTop: "0.875rem",
              background: "none",
              border: "none",
              color: "var(--text3)",
              fontSize: "0.8125rem",
              cursor: "pointer",
              padding: "0.375rem 0",
              width: "100%",
              textAlign: "center",
              transition: "color 0.2s",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = "var(--text2)")}
            onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text3)")}
          >
            {t("setup.skip")}
          </button>
        )}
        {onSkip && step && (
          <div className="onboarding-skip-hint">{t("setup.skipHint")}</div>
        )}
      </div>
    </div>
  );
}
