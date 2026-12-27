import { useState } from "react";
import { useDialog } from "../utils/useDialog";
import { secureStorage, STORAGE_KEYS } from "../utils/storage";

export default function WyzieKeyModal({ onDone, onSkip }) {
  const dialogRef = useDialog(onSkip);
  const [manualKey, setManualKey] = useState("");
  const [phase, setPhase] = useState("prompt");
  const [errorMsg, setErrorMsg] = useState("");

  const isElectron = typeof window !== "undefined" && !!window.electron;

  const saveAndFinish = async (key) => {
    await secureStorage.set(STORAGE_KEYS.WYZIE_API_KEY, key.trim());
    setPhase("success");
    setTimeout(() => onDone(key.trim()), 1000);
  };

  const handleManualSubmit = async () => {
    const key = manualKey.trim();
    if (!key) return;
    setPhase("validating");
    setErrorMsg("");
    try {
      const res = isElectron
        ? await window.electron.wyzieValidateKey(key)
        : { ok: true };
      if (res.ok) {
        await saveAndFinish(key);
      } else {
        setPhase("manual");
        setErrorMsg(res.error || "Invalid key, please try again.");
      }
    } catch (e) {
      setPhase("manual");
      setErrorMsg(e.message);
    }
  };

  const handleRedeem = async () => {
    if (!isElectron) return;
    setPhase("redeeming");
    setErrorMsg("");
    try {
      const res = await window.electron.wyzieOpenRedeem();
      if (res.cancelled) {
        setPhase("prompt");
        return;
      }
      if (res.timeout) {
        setPhase("timeout");
        return;
      }
      if (res.ok && res.key) {
        await saveAndFinish(res.key);
      } else {
        setPhase("prompt");
        setErrorMsg("Could not extract API key. Please copy it manually.");
      }
    } catch (e) {
      setPhase("prompt");
      setErrorMsg(e.message);
    }
  };

  const cardStyle = {
    background: "var(--bg2)",
    border: "1px solid var(--border)",
    borderRadius: "0.75rem",
    padding: "1.75rem 2rem",
    width: "27.5rem",
    maxWidth: "90vw",
    boxShadow: "0 1.25rem 3.75rem rgba(0,0,0,0.6)",
  };

  return (
    <div
      ref={dialogRef}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.75)",
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      onClick={(e) => e.target === e.currentTarget && onSkip()}
    >
      <div style={cardStyle}>
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.625rem",
            marginBottom: "1rem",
          }}
        >
          <div
            style={{
              width: "2.25rem",
              height: "2.25rem",
              borderRadius: "0.5rem",
              background: "rgba(180,130,255,0.15)",
              border: "1px solid rgba(180,130,255,0.3)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "1.125rem",
              flexShrink: 0,
            }}
          >
            🔑
          </div>
          <div>
            <div
              style={{
                fontSize: "0.9375rem",
                fontWeight: 700,
                color: "var(--text)",
              }}
            >
              Wyzie Subs requires an API key
            </div>
            <div
              style={{
                fontSize: "0.75rem",
                color: "var(--text3)",
                marginTop: "0.125rem",
              }}
            >
              Free, no account required
            </div>
          </div>
        </div>

        {(phase === "prompt" || phase === "error") && (
          <>
            <div
              style={{
                fontSize: "0.8125rem",
                color: "var(--text3)",
                lineHeight: 1.65,
                marginBottom: "1.375rem",
              }}
            >
              Wyzie Subs now requires a free API key. Claim one instantly by
              solving a quick captcha, no registration needed.
              {errorMsg && (
                <div
                  style={{
                    marginTop: "0.625rem",
                    padding: "0.5rem 0.75rem",
                    borderRadius: "0.375rem",
                    background: "rgba(255,80,80,0.1)",
                    border: "1px solid rgba(255,80,80,0.25)",
                    color: "#ff6060",
                    fontSize: "0.75rem",
                  }}
                >
                  {errorMsg}
                </div>
              )}
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "0.625rem",
              }}
            >
              <button
                className="btn btn-primary"
                style={{
                  width: "100%",
                  padding: "0.625rem 0",
                  fontSize: "0.8125rem",
                }}
                onClick={handleRedeem}
              >
                Get free key — opens redeem page
              </button>
              <button
                className="btn btn-ghost"
                style={{
                  width: "100%",
                  padding: "0.5625rem 0",
                  fontSize: "0.8125rem",
                }}
                onClick={() => {
                  setPhase("manual");
                  setErrorMsg("");
                }}
              >
                I already have a key — enter manually
              </button>
              <button
                className="btn btn-ghost"
                style={{
                  width: "100%",
                  padding: "0.5rem 0",
                  fontSize: "0.75rem",
                  color: "var(--text3)",
                }}
                onClick={onSkip}
              >
                Skip — use without subtitles
              </button>
            </div>
          </>
        )}

        {phase === "manual" && (
          <>
            <div
              style={{
                fontSize: "0.8125rem",
                color: "var(--text3)",
                marginBottom: "0.875rem",
                lineHeight: 1.6,
              }}
            >
              Paste your Wyzie API key below. It looks like{" "}
              <code style={{ color: "var(--text)", fontSize: "0.6875rem" }}>
                wyzie-xxxxxxxxxxxxxxxx
              </code>
            </div>
            <input
              className="apikey-input"
              style={{
                width: "100%",
                marginBottom: "0.625rem",
                boxSizing: "border-box",
              }}
              type="text"
              placeholder="wyzie-..."
              value={manualKey}
              onChange={(e) => setManualKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleManualSubmit()}
              autoFocus
            />
            {errorMsg && (
              <div
                style={{
                  marginBottom: "0.625rem",
                  padding: "0.4375rem 0.625rem",
                  borderRadius: "0.375rem",
                  background: "rgba(255,80,80,0.1)",
                  border: "1px solid rgba(255,80,80,0.25)",
                  color: "#ff6060",
                  fontSize: "0.75rem",
                }}
              >
                {errorMsg}
              </div>
            )}
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button
                className="btn btn-ghost"
                style={{ fontSize: "0.75rem", padding: "0.4375rem 0.875rem" }}
                onClick={() => {
                  setPhase("prompt");
                  setErrorMsg("");
                }}
              >
                Back
              </button>
              <button
                className="btn btn-primary"
                style={{ flex: 1, fontSize: "0.8125rem", padding: "0.5rem 0" }}
                onClick={handleManualSubmit}
                disabled={!manualKey.trim()}
              >
                Confirm & validate
              </button>
            </div>
          </>
        )}

        {phase === "redeeming" && (
          <div
            style={{
              textAlign: "center",
              padding: "1.5rem 0",
              color: "var(--text3)",
              fontSize: "0.8125rem",
            }}
          >
            <div style={{ fontSize: "1.75rem", marginBottom: "0.75rem" }}>
              🌐
            </div>
            <div
              style={{
                color: "var(--text)",
                fontWeight: 600,
                marginBottom: "0.375rem",
              }}
            >
              Complete the captcha in the popup window
            </div>
            Please wait — key will be saved automatically…
          </div>
        )}

        {phase === "validating" && (
          <div
            style={{
              textAlign: "center",
              padding: "1.5rem 0",
              color: "var(--text3)",
              fontSize: "0.8125rem",
            }}
          >
            <div style={{ fontSize: "1.75rem", marginBottom: "0.75rem" }}>
              ⏳
            </div>
            Validating key…
          </div>
        )}

        {phase === "success" && (
          <div
            style={{
              textAlign: "center",
              padding: "1.5rem 0",
              color: "#63cab7",
              fontSize: "0.875rem",
              fontWeight: 600,
            }}
          >
            <div style={{ fontSize: "1.75rem", marginBottom: "0.625rem" }}>
              ✅
            </div>
            API key saved! Loading subtitles…
          </div>
        )}

        {phase === "timeout" && (
          <>
            <div
              style={{
                textAlign: "center",
                padding: "1.25rem 0 1rem",
                color: "var(--text3)",
                fontSize: "0.8125rem",
                lineHeight: 1.6,
              }}
            >
              <div style={{ fontSize: "1.75rem", marginBottom: "0.625rem" }}>
                ⏱️
              </div>
              No key received within 10 seconds.
              <br />
              The captcha may not have been completed, or the redirect failed.
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "0.625rem",
              }}
            >
              <button
                className="btn btn-primary"
                style={{
                  width: "100%",
                  padding: "0.5625rem 0",
                  fontSize: "0.8125rem",
                }}
                onClick={handleRedeem}
              >
                Try again
              </button>
              <button
                className="btn btn-ghost"
                style={{
                  width: "100%",
                  padding: "0.5625rem 0",
                  fontSize: "0.8125rem",
                }}
                onClick={() => {
                  setPhase("manual");
                  setErrorMsg("");
                }}
              >
                Enter key manually
              </button>
              <button
                className="btn btn-ghost"
                style={{
                  width: "100%",
                  padding: "0.5rem 0",
                  fontSize: "0.75rem",
                  color: "var(--text3)",
                }}
                onClick={onSkip}
              >
                Skip
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
