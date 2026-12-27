import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import ColorPicker, { HexInput } from "../components/settings/ColorPicker";
import { useTranslation, Trans } from "react-i18next";
import { UI_LANGUAGES, resolveLanguage } from "../i18n";
import UpdateModal from "../components/UpdateModal";
import {
  storage,
  STORAGE_KEYS,
  secureStorage,
  isElectron,
  clearAppCaches,
} from "../utils/storage";
import { clearTmdbCache } from "../utils/api";
import {
  ACCENT_PRESETS,
  applyAccentColor,
  normalizeHex,
  THEME_PRESETS,
  applyTheme,
  DEFAULT_CUSTOM_VARS,
} from "../utils/appearance";
import {
  readClockSettings,
  timeZoneList,
  CLOCK_KEYS,
  CLOCK_CHANGED_EVENT,
} from "../utils/clock";
import {
  useAutosave,
  notifySaved,
  SETTINGS_SAVED_EVENT,
} from "../utils/useAutosave";
import {
  CATEGORIES,
  catsFor,
  firstCat,
  resolveView,
} from "../utils/settingsView";
import { TAB_STEP_EVENT } from "../utils/tabStep";
import { SUBTITLE_LANGUAGES } from "../utils/subtitles";
import { DEFAULT_INVIDIOUS_BASE } from "../components/TrailerModal";
import { RATING_COUNTRIES } from "../utils/ageRating";
import { WarningIcon } from "../components/Icons";
import {
  checkForUpdatesWithFallback,
  UPDATE_SOURCES,
  DEFAULT_UPDATE_SOURCE,
} from "../utils/updates";
import {
  HOME_ROWS,
  loadHomeLayout,
  loadHomeViewMode,
  saveHomeViewMode,
} from "../utils/homeLayout";
import { collectBackupData, backupFile, restoreBackup } from "../utils/backup";
import {
  sessionStore,
  useSession,
  settingsGuardOf,
  generalGuardOf,
} from "../store/session";
import { formatBytes } from "../utils/storage";
import Avatar from "../components/profiles/Avatar";
import GuardPad from "../components/profiles/GuardPad";
import ProfileEditor from "../components/profiles/ProfileEditor";
import DownloadsSetup from "../components/downloads/DownloadsSetup";
import ReorderButtons, { moveItem } from "../components/ReorderButtons";
import brand from "../brand.json";

// ── Custom Select ─────────────────────────────────────────────────────────────
function SettingsSelect({ value, onChange, options, style }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const selectedLabel =
    options.find((o) => String(o.value) === String(value))?.label ?? value;

  useEffect(() => {
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <div
      ref={ref}
      style={{ position: "relative", display: "inline-block", ...style }}
    >
      {/* Trigger button */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 28,
          padding: "9px 14px",
          background: open ? "var(--surface3)" : "var(--surface2)",
          border: `1px solid ${open ? "var(--red)" : "var(--border)"}`,
          boxShadow: open ? "0 0 0 3px rgba(229,9,20,0.12)" : "none",
          borderRadius: 8,
          color: "var(--text)",
          fontFamily: "var(--font-body)",
          fontSize: 14,
          cursor: "pointer",
          whiteSpace: "nowrap",
          minWidth: 0,
          transition: "border-color 0.15s, background 0.15s, box-shadow 0.15s",
        }}
        onMouseEnter={(e) => {
          if (!open) e.currentTarget.style.background = "var(--surface3)";
        }}
        onMouseLeave={(e) => {
          if (!open) e.currentTarget.style.background = "var(--surface2)";
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          {selectedLabel}
        </span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--text3)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            flexShrink: 0,
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 0.2s",
          }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {/* Dropdown panel */}
      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            left: 0,
            zIndex: 999,
            background: "var(--surface3)",
            border: "1px solid var(--border)",
            borderRadius: 10,
            boxShadow: "0 12px 40px rgba(0,0,0,0.55)",
            minWidth: "100%",
            maxHeight: 280,
            overflowY: "auto",
            padding: "4px",
          }}
        >
          {options.map((o) => {
            const active = String(o.value) === String(value);
            return (
              <button
                type="button"
                key={o.value}
                role="option"
                aria-selected={active}
                className="settings-select-option"
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                style={{
                  display: "block",
                  width: "100%",
                  textAlign: "left",
                  border: "none",
                  font: "inherit",
                  padding: "8px 12px",
                  fontSize: 14,
                  borderRadius: 7,
                  cursor: "pointer",
                  color: active ? "var(--red)" : "var(--text)",
                  background: active ? "rgba(229,9,20,0.10)" : "transparent",
                  fontWeight: active ? 600 : 400,
                  transition: "background 0.1s, color 0.1s",
                  whiteSpace: "nowrap",
                }}
                onMouseEnter={(e) => {
                  if (!active)
                    e.currentTarget.style.background = "rgba(255,255,255,0.06)";
                }}
                onMouseLeave={(e) => {
                  if (!active) e.currentTarget.style.background = "transparent";
                }}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Start page config ─────────────────────────────────────────────────────────

// Age limit options: null = none, or specific ages
const AGE_LIMIT_OPTIONS = [
  { value: "", labelKey: "settings.ageLimit.none" },
  { value: "0", labelKey: "settings.ageLimit.a0" },
  { value: "7", labelKey: "settings.ageLimit.a7" },
  { value: "12", labelKey: "settings.ageLimit.a12" },
  { value: "13", labelKey: "settings.ageLimit.a13" },
  { value: "15", labelKey: "settings.ageLimit.a15" },
  { value: "16", labelKey: "settings.ageLimit.a16" },
  { value: "17", labelKey: "settings.ageLimit.a17" },
  { value: "18", labelKey: "settings.ageLimit.a18" },
];

// ── Confirmation Dialog ───────────────────────────────────────────────────────
function ResetConfirmDialog({ onConfirm, onCancel }) {
  const { t } = useTranslation();
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(0,0,0,0.75)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 12,
          padding: "36px 40px",
          maxWidth: 460,
          width: "90%",
          boxShadow: "0 24px 64px rgba(0,0,0,0.6)",
        }}
      >
        {/* Warning icon */}
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: "50%",
            background: "rgba(229,9,20,0.12)",
            border: "1px solid rgba(229,9,20,0.3)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 20,
          }}
        >
          <WarningIcon size={24} />
        </div>

        <div
          style={{
            fontFamily: "var(--font-display)",
            fontSize: 26,
            letterSpacing: 1,
            marginBottom: 10,
          }}
        >
          {t("settings.reset.title")}
        </div>
        <div
          style={{
            fontSize: 13,
            color: "var(--text2)",
            lineHeight: 1.7,
            marginBottom: 28,
          }}
        >
          <Trans
            i18nKey="settings.reset.description"
            components={{
              hl: <span style={{ color: "var(--text)", fontWeight: 600 }} />,
            }}
          />
          <br />
          <br />
          <span style={{ color: "var(--red)" }}>
            {t("settings.common.cannotBeUndone")}
          </span>
        </div>

        <div style={{ display: "flex", gap: 12 }}>
          <button
            className="btn btn-ghost"
            style={{ flex: 1 }}
            onClick={onCancel}
          >
            {t("settings.common.cancel")}
          </button>
          <button
            className="btn"
            style={{
              flex: 1,
              background: "var(--red)",
              color: "#fff",
              border: "none",
              fontWeight: 600,
            }}
            onClick={onConfirm}
          >
            {t("settings.reset.confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Generic Confirm Dialog ───────────────────────────────────────────────────
function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
}) {
  const { t } = useTranslation();
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(0,0,0,0.75)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 12,
          padding: "36px 40px",
          maxWidth: 460,
          width: "90%",
          boxShadow: "0 24px 64px rgba(0,0,0,0.6)",
        }}
      >
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: "50%",
            background: "rgba(229,9,20,0.12)",
            border: "1px solid rgba(229,9,20,0.3)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 20,
          }}
        >
          <WarningIcon size={24} />
        </div>
        <div
          style={{
            fontFamily: "var(--font-display)",
            fontSize: 22,
            letterSpacing: 1,
            marginBottom: 10,
          }}
        >
          {title}
        </div>
        <div
          style={{
            fontSize: 13,
            color: "var(--text2)",
            lineHeight: 1.7,
            marginBottom: 28,
          }}
        >
          {description}
          <br />
          <br />
          <span style={{ color: "var(--red)" }}>
            {t("settings.common.cannotBeUndone")}
          </span>
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          <button
            className="btn btn-ghost"
            style={{ flex: 1 }}
            onClick={onCancel}
          >
            {t("settings.common.cancel")}
          </button>
          <button
            className="btn"
            style={{
              flex: 1,
              background: "var(--red)",
              color: "#fff",
              border: "none",
              fontWeight: 600,
            }}
            onClick={onConfirm}
          >
            {confirmLabel ?? t("settings.common.confirm")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Toggle Switch ─────────────────────────────────────────────────────────────
function Toggle({ value, onChange, title }) {
  return (
    <button
      onClick={() => onChange(!value)}
      title={title}
      style={{
        background: value ? "var(--red)" : "var(--surface2)",
        border: "1px solid " + (value ? "var(--red)" : "var(--border)"),
        borderRadius: 20,
        width: 40,
        height: 22,
        cursor: "pointer",
        position: "relative",
        flexShrink: 0,
        transition: "background 0.2s, border-color 0.2s",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 2,
          left: value ? 20 : 2,
          width: 16,
          height: 16,
          background: "#fff",
          borderRadius: "50%",
          transition: "left 0.2s",
          boxShadow: "0 1px 3px rgba(0,0,0,0.3)",
        }}
      />
    </button>
  );
}

// ── Status Badge ──────────────────────────────────────────────────────────────
function StatusBadge({ status }) {
  if (!status) return null;
  const isError = status.startsWith("✕");
  return (
    <div
      style={{
        marginTop: 10,
        fontSize: 13,
        fontWeight: 500,
        color: isError ? "var(--red)" : "#48c774",
      }}
    >
      {status}
    </div>
  );
}

// ── Clean Row ─────────────────────────────────────────────────────────────────
function CleanRow({
  title,
  description,
  buttonLabel,
  onAction,
  danger,
  sizeLabel,
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [hovered, setHovered] = useState(false);

  const handle = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const result = await onAction();
      if (result?.cancelled) {
        // User dismissed the confirm dialog
        return;
      }
      setStatus(result?.msg || t("settings.common.doneStatus"));
      setTimeout(() => setStatus(null), 4000);
    } catch (e) {
      setStatus("✕ " + (e.message || t("settings.common.somethingWrong")));
      setTimeout(() => setStatus(null), 4000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 24,
      }}
    >
      <div style={{ flex: 1 }}>
        <div
          style={{
            fontSize: 15,
            fontWeight: 600,
            color: "var(--text)",
            marginBottom: 4,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          {title}
          {sizeLabel && (
            <span
              style={{
                fontSize: 13,
                fontWeight: 600,
                color: "var(--text2)",
                background: "var(--surface2)",
                border: "1px solid var(--border)",
                borderRadius: 6,
                padding: "3px 10px",
                letterSpacing: 0.2,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {sizeLabel}
            </span>
          )}
        </div>
        <div style={{ fontSize: 13, color: "var(--text3)", lineHeight: 1.6 }}>
          {description}
        </div>
        <StatusBadge status={status} />
      </div>
      <div style={{ flexShrink: 0, paddingTop: 2 }}>
        <button
          className="btn btn-ghost"
          disabled={busy}
          onClick={handle}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          style={
            danger
              ? {
                  color: hovered ? "#fff" : "var(--red)",
                  background: hovered ? "rgba(229,9,20,0.85)" : "transparent",
                  borderColor: hovered ? "transparent" : "rgba(229,9,20,0.35)",
                  opacity: busy ? 0.5 : 1,
                  transition: "all 0.2s",
                }
              : { opacity: busy ? 0.5 : 1 }
          }
        >
          {busy ? t("settings.common.working") : buttonLabel}
        </button>
      </div>
    </div>
  );
}

// ── Version & Update Section ──────────────────────────────────────────────────
function VersionSection() {
  const { t } = useTranslation();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState(null); // { latest, current, url, hasUpdate } | { error }
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [autoCheck, setAutoCheck] = useState(() => {
    const stored = storage.get(STORAGE_KEYS.AUTO_CHECK_UPDATES);
    return stored === null || stored === undefined ? true : !!stored;
  });
  const [autoSaved, setAutoSaved] = useState(false);
  const [currentVersion, setCurrentVersion] = useState("0.0.0");
  const [updateSource, setUpdateSource] = useState(
    () => storage.get(STORAGE_KEYS.UPDATE_SOURCE) || DEFAULT_UPDATE_SOURCE,
  );

  useEffect(() => {
    if (window.electron?.getAppVersion) {
      window.electron.getAppVersion().then((v) => {
        setCurrentVersion(v);
      });
    }
  }, []);

  const runCheck = async () => {
    setChecking(true);
    setResult(null);
    try {
      const r = await checkForUpdatesWithFallback(updateSource);
      setResult(r);
    } catch (e) {
      setResult({
        error:
          e.message ||
          t("settings.version.couldNotReach", {
            name:
              UPDATE_SOURCES[updateSource]?.label ||
              t("settings.version.theUpdateServer"),
          }),
      });
    } finally {
      setChecking(false);
    }
  };

  const changeSource = (src) => {
    setUpdateSource(src);
    storage.set(STORAGE_KEYS.UPDATE_SOURCE, src);
    setResult(null);
  };

  const toggleAuto = (val) => {
    setAutoCheck(val);
    storage.set(STORAGE_KEYS.AUTO_CHECK_UPDATES, val ? 1 : 0);
    setAutoSaved(true);
    setTimeout(() => setAutoSaved(false), 1800);
  };

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">
        {t("settings.version.title")}
      </div>

      {/* Version row */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 16,
          flexWrap: "wrap",
          marginBottom: 20,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 13, color: "var(--text3)" }}>
            {t("settings.version.current")}
          </span>
          <code
            style={{
              fontSize: 14,
              fontWeight: 700,
              color: "var(--text)",
              background: "var(--surface2)",
              border: "1px solid var(--border)",
              borderRadius: 6,
              padding: "4px 12px",
            }}
          >
            v{currentVersion}
          </code>
        </div>

        <button
          className="btn btn-ghost"
          disabled={checking}
          onClick={runCheck}
          style={{ opacity: checking ? 0.6 : 1 }}
        >
          {checking
            ? t("settings.version.checking")
            : t("settings.version.check")}
        </button>

        {/* Update source toggle (hidden while there is only one source) */}
        {Object.keys(UPDATE_SOURCES).length > 1 && (
          <div
            style={{
              display: "inline-flex",
              border: "1px solid var(--border)",
              borderRadius: 8,
              overflow: "hidden",
            }}
          >
            {Object.values(UPDATE_SOURCES).map((src) => (
              <button
                key={src.id}
                onClick={() => changeSource(src.id)}
                disabled={checking}
                title={t("settings.version.checkVia", { source: src.label })}
                style={{
                  border: "none",
                  padding: "6px 12px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: checking ? "not-allowed" : "pointer",
                  background:
                    updateSource === src.id ? "var(--red)" : "var(--surface2)",
                  color: updateSource === src.id ? "#fff" : "var(--text3)",
                }}
              >
                {src.label}
              </button>
            ))}
          </div>
        )}

        {result && !result.error && result.hasUpdate && (
          <button
            onClick={() => setShowUpdateModal(true)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              background: "rgba(229,9,20,0.12)",
              border: "1px solid rgba(229,9,20,0.4)",
              color: "var(--red)",
              borderRadius: 8,
              padding: "6px 14px",
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
              transition: "background 0.2s",
            }}
            onMouseEnter={(e) =>
              (e.currentTarget.style.background = "rgba(229,9,20,0.22)")
            }
            onMouseLeave={(e) =>
              (e.currentTarget.style.background = "rgba(229,9,20,0.12)")
            }
          >
            {t("settings.version.available", { version: result.latest })}
          </button>
        )}

        {result?.usedFallback && (
          <span style={{ fontSize: 12, color: "var(--text3)" }}>
            {t("settings.version.fallback", {
              from:
                UPDATE_SOURCES[result.fallbackFrom]?.label ||
                result.fallbackFrom,
              used: result.sourceLabel,
            })}
          </span>
        )}

        {result && !result.error && !result.hasUpdate && (
          <span style={{ fontSize: 13, color: "#48c774", fontWeight: 500 }}>
            {t("settings.version.upToDate")}
          </span>
        )}

        {result?.error && (
          <span style={{ fontSize: 13, color: "var(--red)" }}>
            ✕ {result.error}
          </span>
        )}
      </div>

      {showUpdateModal && result?.hasUpdate && (
        <UpdateModal
          updateInfo={result}
          onClose={() => setShowUpdateModal(false)}
        />
      )}

      {/* Auto-check toggle */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <Toggle
          value={autoCheck}
          onChange={toggleAuto}
          title={
            autoCheck
              ? t("settings.version.disableAutoCheck")
              : t("settings.version.enableAutoCheck")
          }
        />
        <div>
          <div style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}>
            {t("settings.version.autoCheckTitle")}
          </div>
          <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 2 }}>
            {t("settings.version.autoCheckDesc")}
          </div>
        </div>
        {autoSaved && (
          <span style={{ fontSize: 12, color: "#48c774" }}>
            {t("settings.common.savedCheck")}
          </span>
        )}
      </div>
    </div>
  );
}

// ── Home Layout Section ───────────────────────────────────────────────────────
function HomeLayoutSection() {
  const { t } = useTranslation();
  const [order, setOrder] = useState(() => {
    const { order: o } = loadHomeLayout();
    return o;
  });
  const [visible, setVisible] = useState(() => {
    const { visible: v } = loadHomeLayout();
    return v;
  });
  const [viewMode, setViewMode] = useState(() => loadHomeViewMode());
  const dragItem = useRef(null);
  const dragOver = useRef(null);

  const handleDragStart = (idx) => {
    dragItem.current = idx;
  };
  const handleDragEnter = (idx) => {
    dragOver.current = idx;
  };
  const handleDragEnd = () => {
    const newOrder = [...order];
    const dragged = newOrder.splice(dragItem.current, 1)[0];
    newOrder.splice(dragOver.current, 0, dragged);
    dragItem.current = null;
    dragOver.current = null;
    setOrder(newOrder);
  };

  const toggleVisible = (id) => {
    setVisible((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSave = () => {
    storage.set(STORAGE_KEYS.HOME_ROW_ORDER, order);
    storage.set(STORAGE_KEYS.HOME_ROW_VISIBLE, visible);
    saveHomeViewMode(viewMode);
    notifySaved();
  };
  useAutosave(handleSave, [order, visible, viewMode]);

  const rowLabels = Object.fromEntries(
    HOME_ROWS.map((r) => [r.id, r.labelKey ? t(r.labelKey) : r.label]),
  );

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">
        {t("settings.homeLayout.title")}
      </div>
      <div
        style={{
          fontSize: 13,
          color: "var(--text3)",
          marginBottom: 16,
          lineHeight: 1.6,
        }}
      >
        {t("settings.homeLayout.description")}
      </div>

      {/* ── View mode selector ── */}
      <div style={{ marginBottom: 20 }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "var(--text2)",
            marginBottom: 8,
            textTransform: "uppercase",
            letterSpacing: "0.05em",
          }}
        >
          {t("settings.homeLayout.rowStyle")}
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          {[
            {
              value: "carousel",
              label: t("settings.homeLayout.carousel"),
              desc: t("settings.homeLayout.carouselDesc"),
            },
            {
              value: "list",
              label: t("settings.homeLayout.grid"),
              desc: t("settings.homeLayout.gridDesc"),
            },
          ].map(({ value, label, desc }) => (
            <button
              key={value}
              onClick={() => setViewMode(value)}
              style={{
                flex: 1,
                maxWidth: 220,
                padding: "10px 14px",
                borderRadius: 8,
                border: `2px solid ${viewMode === value ? "var(--red)" : "var(--border)"}`,
                background:
                  viewMode === value
                    ? "color-mix(in srgb, var(--red) 12%, var(--surface))"
                    : "var(--surface)",
                color: viewMode === value ? "var(--text)" : "var(--text2)",
                cursor: "pointer",
                textAlign: "left",
                transition: "border-color 0.15s, background 0.15s",
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 14 }}>{label}</div>
              <div
                style={{ fontSize: 12, color: "var(--text3)", marginTop: 2 }}
              >
                {desc}
              </div>
            </button>
          ))}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          maxWidth: 480,
        }}
      >
        {order.map((id, idx) => (
          <div
            key={id}
            draggable
            onDragStart={() => handleDragStart(idx)}
            onDragEnter={() => handleDragEnter(idx)}
            onDragEnd={handleDragEnd}
            onDragOver={(e) => e.preventDefault()}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 8,
              padding: "10px 14px",
              cursor: "grab",
              opacity: visible[id] ? 1 : 0.45,
              transition: "opacity 0.2s",
              userSelect: "none",
            }}
          >
            {/* Drag handle */}
            <span
              style={{
                color: "var(--text3)",
                fontSize: 16,
                lineHeight: 1,
                flexShrink: 0,
              }}
            >
              ⠿
            </span>

            {/* Label */}
            <span
              style={{
                flex: 1,
                fontSize: 14,
                fontWeight: 500,
                color: "var(--text)",
              }}
            >
              {rowLabels[id] || id}
            </span>

            <ReorderButtons
              index={idx}
              count={order.length}
              label={rowLabels[id] || id}
              onMove={(from, to) => setOrder((o) => moveItem(o, from, to))}
            />
            {/* Toggle */}
            <Toggle
              value={visible[id]}
              onChange={() => toggleVisible(id)}
              title={
                visible[id]
                  ? t("settings.homeLayout.hideRow")
                  : t("settings.homeLayout.showRow")
              }
            />
          </div>
        ))}
      </div>

      <div
        style={{
          marginTop: 16,
          display: "flex",
          alignItems: "center",
          gap: 12,
        }}
      ></div>
    </div>
  );
}

// ── Scheduled Backup Section ──────────────────────────────────────────────────
const FREQUENCY_OPTIONS = [
  { value: "startup", labelKey: "settings.backup.onStart" },
  { value: "daily", labelKey: "settings.backup.daily" },
  { value: "weekly", labelKey: "settings.backup.weekly" },
  { value: "monthly", labelKey: "settings.backup.monthly" },
];

function ScheduledBackupSection() {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(false);
  const [backupPath, setBackupPath] = useState("");
  const [keepCount, setKeepCount] = useState(5);
  const [frequency, setFrequency] = useState("startup");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isElectron) {
      setLoading(false);
      return;
    }
    window.electron.getScheduledBackupSettings().then((s) => {
      if (s) {
        setEnabled(!!s.enabled);
        setBackupPath(s.path || "");
        setKeepCount(s.keepCount ?? 5);
        setFrequency(s.frequency || "startup");
      }
      setLoading(false);
    });
  }, []);

  const pickFolder = async () => {
    if (!isElectron) return;
    const folder = await window.electron.pickFolder();
    if (folder) setBackupPath(folder);
  };

  const handleSave = async () => {
    if (!isElectron) return;
    const settings = {
      enabled,
      path: backupPath,
      keepCount: Math.max(1, Math.min(99, Number(keepCount) || 5)),
      frequency,
      lastRun: null,
    };
    // preserve lastRun from existing settings
    const existing = await window.electron.getScheduledBackupSettings();
    if (existing?.lastRun) settings.lastRun = existing.lastRun;
    await window.electron.setScheduledBackupSettings(settings);
    notifySaved();
  };
  useAutosave(handleSave, [enabled, backupPath, keepCount, frequency], {
    delay: 600,
    skip: loading,
  });

  if (!isElectron || loading) return null;

  return (
    <div
      style={{
        marginTop: 28,
        padding: "20px 22px",
        background: "var(--surface2)",
        border: "1px solid var(--border)",
        borderRadius: 10,
      }}
    >
      {/* Header row with toggle */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginBottom: enabled ? 20 : 0,
        }}
      >
        <Toggle value={enabled} onChange={setEnabled} />
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>
            {t("settings.backup.scheduled")}
          </div>
          <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 2 }}>
            {t("settings.backup.scheduledDesc")}
          </div>
        </div>
      </div>

      {enabled && (
        <>
          {/* Backup path */}
          <div style={{ marginBottom: 14 }}>
            <div
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: "var(--text2)",
                marginBottom: 6,
              }}
            >
              {t("settings.backup.folder")}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                className="apikey-input"
                style={{ flex: 1, marginBottom: 0 }}
                placeholder="/home/you/Backups"
                value={backupPath}
                onChange={(e) => setBackupPath(e.target.value)}
              />
              <button
                className="btn btn-ghost"
                style={{ padding: "7px 14px", fontSize: 13 }}
                onClick={pickFolder}
              >
                {t("settings.backup.browse")}
              </button>
            </div>
          </div>

          {/* Frequency + Keep count row */}
          <div
            style={{
              display: "flex",
              gap: 16,
              flexWrap: "wrap",
              marginBottom: 16,
            }}
          >
            <div style={{ flex: 1, minWidth: 160 }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--text2)",
                  marginBottom: 6,
                }}
              >
                {t("settings.backup.frequency")}
              </div>
              <SettingsSelect
                value={frequency}
                onChange={(v) => setFrequency(v)}
                options={FREQUENCY_OPTIONS.map((o) => ({
                  value: o.value,
                  label: t(o.labelKey),
                }))}
                style={{ width: "100%" }}
              />
            </div>

            <div style={{ flex: 1, minWidth: 120 }}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: "var(--text2)",
                  marginBottom: 6,
                }}
              >
                {t("settings.backup.keepLast")}
              </div>
              <input
                type="number"
                min={1}
                max={99}
                className="apikey-input"
                style={{ width: "100%", marginBottom: 0 }}
                value={keepCount}
                onChange={(e) => setKeepCount(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 12 }}></div>
        </>
      )}

      {!enabled && (
        <div
          style={{ display: "flex", justifyContent: "flex-end", marginTop: 0 }}
        >
          {/* empty, toggle handles everything */}
        </div>
      )}
    </div>
  );
}

// ── Backup & Restore ─────────────────────────────────────────────────────────
function BackupRestoreSection({ onRestored }) {
  const { t } = useTranslation();
  const [restoreStatus, setRestoreStatus] = useState(null);

  const handleExport = async () => {
    const backup = backupFile(await collectBackupData());
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lunchbox-tv-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const backup = JSON.parse(ev.target.result);
        if (!backup?.data) throw new Error(t("settings.backup.invalidFile"));
        await restoreBackup(backup, sessionStore.getState().activeProfileId);
        setRestoreStatus(t("settings.backup.restored"));
        setTimeout(() => window.location.reload(), 1200);
        onRestored?.();
      } catch (err) {
        setRestoreStatus(
          "✕ " + (err.message || t("settings.backup.couldNotRead")),
        );
        setTimeout(() => setRestoreStatus(null), 4000);
      }
    };
    reader.readAsText(file);
    // Reset input so same file can be re-selected
    e.target.value = "";
  };

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">{t("settings.backup.title")}</div>
      <div
        style={{
          fontSize: 13,
          color: "var(--text3)",
          marginBottom: 20,
          lineHeight: 1.6,
        }}
      >
        {t("settings.backup.description")}
      </div>
      <div
        style={{
          display: "flex",
          gap: 12,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <button className="btn btn-primary" onClick={handleExport}>
          {t("settings.backup.export")}
        </button>
        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "9px 18px",
            background: "var(--surface2)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            fontSize: 14,
            fontWeight: 600,
            color: "var(--text)",
            cursor: "pointer",
            transition: "background 0.15s",
          }}
          onMouseEnter={(e) =>
            (e.currentTarget.style.background = "var(--surface)")
          }
          onMouseLeave={(e) =>
            (e.currentTarget.style.background = "var(--surface2)")
          }
        >
          {t("settings.backup.import")}
          <input
            type="file"
            accept=".json,application/json"
            onChange={handleImport}
            style={{ display: "none" }}
          />
        </label>
        {restoreStatus && (
          <span
            style={{
              fontSize: 13,
              fontWeight: 500,
              color: restoreStatus.startsWith("✕") ? "var(--red)" : "#48c774",
            }}
          >
            {restoreStatus}
          </span>
        )}
      </div>
      <ScheduledBackupSection />
    </div>
  );
}

// ── Start Page Section ────────────────────────────────────────────────────────
// ── Appearance Section ────────────────────────────────────────────────────────
const CUSTOM_ACCENT_KEY = "accentCustomHex";
function AppearanceSection() {
  const { t } = useTranslation();
  const [accent, setAccent] = useState(
    () => storage.get(STORAGE_KEYS.ACCENT_COLOR) || "red",
  );
  // A hex accent is a custom colour; remember the last one for the swatch.
  const isCustomAccent = !!normalizeHex(accent) && accent.startsWith("#");
  const [customAccent, setCustomAccent] = useState(
    () => storage.get(CUSTOM_ACCENT_KEY) || (isCustomAccent ? accent : null),
  );
  useEffect(() => {
    if (customAccent) storage.set(CUSTOM_ACCENT_KEY, customAccent);
  }, [customAccent]);
  const [fontSize, setFontSize] = useState(
    () => storage.get(STORAGE_KEYS.FONT_SIZE) || "normal",
  );
  const [compact, setCompact] = useState(
    () => !!storage.get(STORAGE_KEYS.COMPACT_MODE),
  );
  const [noAnim, setNoAnim] = useState(
    () => !!storage.get(STORAGE_KEYS.REDUCE_ANIMATIONS),
  );
  const [accentInPlayer, setAccentInPlayer] = useState(
    () => storage.get(STORAGE_KEYS.ACCENT_IN_PLAYER) !== false,
  );
  const [theme, setTheme] = useState(
    () => storage.get(STORAGE_KEYS.THEME) || "dark",
  );
  const [customVars, setCustomVars] = useState(
    () =>
      storage.get(STORAGE_KEYS.CUSTOM_THEME_VARS) || { ...DEFAULT_CUSTOM_VARS },
  );
  const [showCustomEditor, setShowCustomEditor] = useState(false);

  // Remember the committed (saved) values to revert on unmount if unsaved
  const committedRef = useRef({
    accent: storage.get(STORAGE_KEYS.ACCENT_COLOR) || "red",
    theme: storage.get(STORAGE_KEYS.THEME) || "dark",
    customVars: storage.get(STORAGE_KEYS.CUSTOM_THEME_VARS) || {
      ...DEFAULT_CUSTOM_VARS,
    },
  });
  const savedRef = useRef(false);

  // Revert live preview when leaving without saving
  useEffect(() => {
    return () => {
      if (!savedRef.current) {
        const { accent, theme, customVars } = committedRef.current;
        applyAccentColor(accent);
        applyTheme(theme, theme === "custom" ? customVars : null);
      }
    };
  }, []);

  const handleThemeSelect = (id) => {
    setTheme(id);
    if (id !== "custom") {
      applyTheme(id);
    } else {
      applyTheme("custom", customVars);
      setShowCustomEditor(true);
    }
  };

  const handleCustomVarChange = (prop, value) => {
    const next = { ...customVars, [prop]: value };
    setCustomVars(next);
    applyTheme("custom", next);
  };

  const handleSave = () => {
    storage.set(STORAGE_KEYS.ACCENT_COLOR, accent);
    storage.set(STORAGE_KEYS.ACCENT_IN_PLAYER, accentInPlayer);
    storage.set(STORAGE_KEYS.FONT_SIZE, fontSize);
    storage.set(STORAGE_KEYS.COMPACT_MODE, compact ? 1 : 0);
    storage.set(STORAGE_KEYS.REDUCE_ANIMATIONS, noAnim ? 1 : 0);
    storage.set(STORAGE_KEYS.THEME, theme);
    if (theme === "custom") {
      storage.set(STORAGE_KEYS.CUSTOM_THEME_VARS, customVars);
    }
    // Apply immediately
    applyAccentColor(accent);
    applyTheme(theme, theme === "custom" ? customVars : null);
    const zoomMap = { sm: 0.85, normal: 1, lg: 1.15 };
    if (window.electron?.setZoomFactor)
      window.electron.setZoomFactor(zoomMap[fontSize] ?? 1);
    document.body.classList.toggle("compact-mode", compact);
    document.body.classList.toggle("no-anim", noAnim);
    // Mark as saved so the cleanup effect doesn't revert
    savedRef.current = true;
    committedRef.current = { accent, theme, customVars };
    // Notify App.jsx so playerSettings prop (accent + lang) is refreshed
    window.dispatchEvent(new CustomEvent("streambert:player-settings-changed"));
    notifySaved();
  };
  useAutosave(handleSave, [
    accent,
    accentInPlayer,
    fontSize,
    compact,
    noAnim,
    theme,
    customVars,
  ]);

  const CUSTOM_VAR_LABELS = {
    "--bg": t("settings.appearance.varBg"),
    "--surface": t("settings.appearance.varSurface"),
    "--surface2": t("settings.appearance.varSurface2"),
    "--surface3": t("settings.appearance.varSurface3"),
    "--border": t("settings.appearance.varBorder"),
    "--text": t("settings.appearance.varText"),
    "--text2": t("settings.appearance.varText2"),
    "--text3": t("settings.appearance.varText3"),
  };

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">
        {t("settings.appearance.title")}
      </div>

      {/* Theme */}
      <div style={{ marginBottom: 24 }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "var(--text2)",
            marginBottom: 10,
          }}
        >
          {t("settings.appearance.theme")}
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {THEME_PRESETS.map((tp) => (
            <button
              key={tp.id}
              onClick={() => handleThemeSelect(tp.id)}
              title={t(`settings.appearance.themes.${tp.id}.description`)}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 6,
                padding: "10px 14px",
                borderRadius: "var(--radius)",
                background:
                  theme === tp.id
                    ? "color-mix(in srgb, var(--red) 15%, var(--surface2))"
                    : "var(--surface2)",
                border:
                  theme === tp.id
                    ? "1.5px solid var(--red)"
                    : "1.5px solid var(--border)",
                cursor: "pointer",
                transition: "border-color 0.15s, background 0.15s",
                minWidth: 70,
              }}
            >
              {/* Mini preview swatch */}
              <div
                style={{
                  width: 40,
                  height: 28,
                  borderRadius: 4,
                  background:
                    tp.id === "custom"
                      ? `linear-gradient(135deg, ${customVars["--bg"]} 50%, ${customVars["--surface2"]} 50%)`
                      : tp.vars
                        ? `linear-gradient(135deg, ${tp.vars["--bg"]} 50%, ${tp.vars["--surface2"]} 50%)`
                        : "var(--surface3)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: 12,
                  fontWeight: theme === tp.id ? 600 : 400,
                  color: theme === tp.id ? "var(--text)" : "var(--text2)",
                  whiteSpace: "nowrap",
                }}
              >
                {t(`settings.appearance.themes.${tp.id}.label`)}
              </span>
            </button>
          ))}
        </div>
        <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 8 }}>
          {theme && t(`settings.appearance.themes.${theme}.description`)}
        </div>
      </div>

      {/* Custom theme editor */}
      {theme === "custom" && (
        <div style={{ marginBottom: 24 }}>
          <button
            onClick={() => setShowCustomEditor((v) => !v)}
            className="btn btn-ghost"
            style={{ fontSize: 12, padding: "5px 12px", marginBottom: 12 }}
          >
            {showCustomEditor
              ? t("settings.appearance.hideCustom")
              : t("settings.appearance.editCustom")}
          </button>
          {showCustomEditor && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
                gap: 12,
                padding: 16,
                background: "var(--surface2)",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
              }}
            >
              {Object.entries(CUSTOM_VAR_LABELS).map(([prop, label]) => (
                <div
                  key={prop}
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  <input
                    type="color"
                    value={customVars[prop] || "#000000"}
                    onChange={(e) =>
                      handleCustomVarChange(prop, e.target.value)
                    }
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 4,
                      border: "1px solid var(--border)",
                      cursor: "pointer",
                      background: "none",
                      padding: 2,
                      flexShrink: 0,
                    }}
                  />
                  <div>
                    <div
                      style={{
                        fontSize: 13,
                        color: "var(--text)",
                        fontWeight: 500,
                      }}
                    >
                      {label}
                    </div>
                    <HexInput
                      value={customVars[prop] || ""}
                      label={label}
                      onChange={(hex) => handleCustomVarChange(prop, hex)}
                    />
                  </div>
                </div>
              ))}
              <div
                style={{
                  gridColumn: "1 / -1",
                  display: "flex",
                  gap: 8,
                  marginTop: 4,
                }}
              >
                <button
                  className="btn btn-ghost"
                  style={{ fontSize: 12, padding: "5px 12px" }}
                  onClick={() => {
                    setCustomVars({ ...DEFAULT_CUSTOM_VARS });
                    applyTheme("custom", DEFAULT_CUSTOM_VARS);
                  }}
                >
                  {t("settings.appearance.resetDefaults")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Accent Colour */}
      <div style={{ marginBottom: 24 }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "var(--text2)",
            marginBottom: 10,
          }}
        >
          {t("settings.appearance.accentColour")}
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {ACCENT_PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                setAccent(p.id);
                applyAccentColor(p.id);
              }}
              title={t(`settings.appearance.accents.${p.id}`)}
              style={{
                width: 32,
                height: 32,
                borderRadius: "50%",
                background: p.color,
                border:
                  accent === p.id
                    ? `3px solid var(--text)`
                    : "3px solid transparent",
                outline: accent === p.id ? `2px solid ${p.color}` : "none",
                outlineOffset: 2,
                cursor: "pointer",
                transition: "transform 0.15s",
                transform: accent === p.id ? "scale(1.15)" : "scale(1)",
                flexShrink: 0,
              }}
            />
          ))}
          <button
            type="button"
            className={`accent-custom-swatch${isCustomAccent ? " active" : ""}`}
            data-accent-custom
            onClick={() => {
              const hex = customAccent || "#3fa9f5";
              setAccent(hex);
              applyAccentColor(hex);
            }}
            title={t("settings.appearance.accents.custom")}
            aria-label={t("settings.appearance.accents.custom")}
            aria-pressed={isCustomAccent}
            style={
              isCustomAccent
                ? { outline: `2px solid ${accent}`, outlineOffset: 2 }
                : undefined
            }
          />
        </div>
        <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 8 }}>
          {t("settings.appearance.accentApplied", {
            colour: isCustomAccent
              ? `${t("settings.appearance.accents.custom")} (${accent})`
              : t(`settings.appearance.accents.${accent}`),
          })}
        </div>
        {isCustomAccent && (
          <ColorPicker
            value={accent}
            onChange={(hex) => {
              setAccent(hex);
              setCustomAccent(hex);
              applyAccentColor(hex);
            }}
          />
        )}
        {/* Accent in streaming player */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            marginTop: 14,
          }}
        >
          <Toggle value={accentInPlayer} onChange={setAccentInPlayer} />
          <div>
            <div
              style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}
            >
              {t("settings.appearance.accentInPlayer")}
            </div>
            <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 2 }}>
              {t("settings.appearance.accentInPlayerDesc")}
            </div>
          </div>
        </div>
      </div>

      {/* Font Size */}
      <div style={{ marginBottom: 24 }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "var(--text2)",
            marginBottom: 10,
          }}
        >
          {t("settings.appearance.fontSize")}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {[
            { id: "sm", label: t("settings.appearance.fontSmall") },
            { id: "normal", label: t("settings.appearance.fontNormal") },
            { id: "lg", label: t("settings.appearance.fontLarge") },
          ].map((o) => (
            <button
              key={o.id}
              onClick={() => setFontSize(o.id)}
              className={
                fontSize === o.id ? "btn btn-primary" : "btn btn-ghost"
              }
              style={{
                padding: "7px 18px",
                fontSize: o.id === "sm" ? 12 : o.id === "lg" ? 16 : 14,
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>

      {/* Toggles */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 16,
          marginBottom: 24,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Toggle value={compact} onChange={setCompact} />
          <div>
            <div
              style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}
            >
              {t("settings.appearance.compact")}
            </div>
            <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 2 }}>
              {t("settings.appearance.compactDesc")}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Toggle value={noAnim} onChange={setNoAnim} />
          <div>
            <div
              style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}
            >
              {t("settings.appearance.reduceAnim")}
            </div>
            <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 2 }}>
              {t("settings.appearance.reduceAnimDesc")}
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}></div>
    </div>
  );
}

// ── Controller & input (device) ──────────────────────────────────────────────
function ControllerSection() {
  const { t } = useTranslation();
  const [gamepadEnabled, setGamepadEnabled] = useState(
    () => storage.get(STORAGE_KEYS.GAMEPAD_ENABLED) !== false,
  );
  const change = (v) => {
    setGamepadEnabled(v);
    storage.set(STORAGE_KEYS.GAMEPAD_ENABLED, v);
    window.dispatchEvent(
      new CustomEvent("streambert:gamepad-settings-changed"),
    );
    notifySaved();
  };
  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">
        {t("settings.appearance.controllerTitle")}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Toggle value={gamepadEnabled} onChange={change} />
        <div>
          <div style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}>
            {t("settings.appearance.controller")}
          </div>
          <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 2 }}>
            {t("settings.appearance.controllerDesc")}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Library & Privacy Section ─────────────────────────────────────────────────
function LibraryPrivacySection() {
  const { t } = useTranslation();
  const [sort, setSort] = useState(
    () => storage.get(STORAGE_KEYS.LIBRARY_SORT) || "manual",
  );
  const [historyEnabled, setHistoryEnabled] = useState(() => {
    const v = storage.get(STORAGE_KEYS.HISTORY_ENABLED);
    return v === 0 || v === false ? false : true;
  });

  const handleSave = () => {
    storage.set(STORAGE_KEYS.LIBRARY_SORT, sort);
    storage.set(STORAGE_KEYS.HISTORY_ENABLED, historyEnabled ? 1 : 0);
    window.dispatchEvent(
      new CustomEvent("streambert:library-sort-changed", { detail: sort }),
    );
    notifySaved();
  };
  useAutosave(handleSave, [sort, historyEnabled]);

  const SORT_OPTIONS = [
    { value: "manual", label: t("settings.library.sortManual") },
    { value: "title", label: t("settings.library.sortTitle") },
    { value: "rating", label: t("settings.library.sortRating") },
    { value: "year", label: t("settings.library.sortYear") },
  ];

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">
        {t("settings.library.title")}
      </div>

      {/* Watchlist Sort */}
      <div style={{ marginBottom: 24 }}>
        <div
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: "var(--text2)",
            marginBottom: 8,
          }}
        >
          {t("settings.library.sortOrder")}
        </div>
        <div
          style={{
            fontSize: 13,
            color: "var(--text3)",
            marginBottom: 12,
            lineHeight: 1.6,
          }}
        >
          {t("settings.library.sortOrderDesc")}
        </div>
        <SettingsSelect
          value={sort}
          onChange={(v) => setSort(v)}
          options={SORT_OPTIONS}
        />
      </div>

      {/* Watch History Toggle */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Toggle value={historyEnabled} onChange={setHistoryEnabled} />
          <div>
            <div
              style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}
            >
              {t("settings.library.recordHistory")}
            </div>
            <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 2 }}>
              {t("settings.library.recordHistoryDesc")}
            </div>
            <div
              className="settings-note"
              data-history-recommended-note
              style={{ fontSize: 12, color: "var(--text2)", marginTop: 4 }}
            >
              ⓘ {t("settings.library.historyFeedsRecommended")}
            </div>
          </div>
        </div>
        {!historyEnabled && (
          <div
            style={{
              marginTop: 12,
              fontSize: 13,
              color: "var(--red)",
              background: "rgba(229,9,20,0.08)",
              border: "1px solid rgba(229,9,20,0.2)",
              borderRadius: 8,
              padding: "10px 14px",
            }}
          >
            {t("settings.library.historyDisabled")}
          </div>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}></div>
    </div>
  );
}

function StartPageSection() {
  const { t } = useTranslation();
  const [startPage, setStartPage] = useState(
    () => storage.get(STORAGE_KEYS.START_PAGE) || "home",
  );

  const handleSave = () => {
    storage.set(STORAGE_KEYS.START_PAGE, startPage);
    notifySaved();
  };
  useAutosave(handleSave, [startPage]);

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">
        {t("settings.startPage.title")}
      </div>
      <div
        style={{
          fontSize: 13,
          color: "var(--text3)",
          marginBottom: 16,
          lineHeight: 1.6,
        }}
      >
        {t("settings.startPage.description")}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <SettingsSelect
          value={startPage}
          onChange={(v) => setStartPage(v)}
          options={[
            { value: "home", label: t("settings.startPage.home") },
            { value: "history", label: t("settings.startPage.history") },
            { value: "downloads", label: t("settings.startPage.downloads") },
          ]}
        />
      </div>
    </div>
  );
}

// ── Clock (top bar, per profile; §17.5 WP3) ──────────────────────────────────
// Applies immediately — no Save button.
function ClockSection() {
  const { t, i18n } = useTranslation();
  const [s, setS] = useState(() => readClockSettings(undefined, i18n.language));
  const zones = useMemo(() => timeZoneList(), []);
  const localZone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    [],
  );

  const update = (key, field, value) => {
    storage.set(key, value);
    setS((prev) => ({ ...prev, [field]: value }));
    window.dispatchEvent(new CustomEvent(CLOCK_CHANGED_EVENT));
  };

  return (
    <div style={{ marginBottom: 40 }} data-settings="clock">
      <div className="settings-section-title">{t("settings.clock.title")}</div>
      <div
        style={{
          fontSize: 13,
          color: "var(--text3)",
          marginBottom: 16,
          lineHeight: 1.6,
        }}
      >
        {t("settings.clock.description")}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginBottom: 16,
        }}
      >
        <Toggle
          value={s.show}
          onChange={(v) => update(CLOCK_KEYS.SHOW, "show", v)}
          title={t("settings.clock.show")}
        />
        <span style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}>
          {t("settings.clock.show")}
        </span>
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "max-content minmax(220px, 360px)",
          alignItems: "center",
          gap: "12px 16px",
          opacity: s.show ? 1 : 0.5,
        }}
      >
        <span style={{ fontSize: 13, color: "var(--text2)" }}>
          {t("settings.clock.timeZone")}
        </span>
        <SettingsSelect
          value={s.timeZone}
          onChange={(v) => update(CLOCK_KEYS.TIME_ZONE, "timeZone", v)}
          options={[
            {
              value: "auto",
              label: t("settings.clock.automatic", { zone: localZone }),
            },
            ...zones.map((z) => ({ value: z, label: z.replace(/_/g, " ") })),
          ]}
        />
        <span style={{ fontSize: 13, color: "var(--text2)" }}>
          {t("settings.clock.format")}
        </span>
        <SettingsSelect
          value={s.format}
          onChange={(v) => update(CLOCK_KEYS.FORMAT, "format", v)}
          options={[
            { value: "12", label: t("settings.clock.format12") },
            { value: "24", label: t("settings.clock.format24") },
          ]}
        />
      </div>
    </div>
  );
}

// ── UI Language ───────────────────────────────────────────────────────────────
function UiLanguageSection() {
  const { t, i18n } = useTranslation();
  const [pref, setPref] = useState(
    () => storage.get(STORAGE_KEYS.UI_LANG) || "system",
  );

  const handleChange = (value) => {
    setPref(value);
    storage.set(STORAGE_KEYS.UI_LANG, value);
    i18n.changeLanguage(resolveLanguage(value));
  };

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">
        {t("settings.uiLanguage.title")}
      </div>
      <div
        style={{
          fontSize: 13,
          color: "var(--text3)",
          marginBottom: 16,
          lineHeight: 1.6,
        }}
      >
        {t("settings.uiLanguage.description")}
      </div>
      <SettingsSelect
        value={pref}
        onChange={handleChange}
        options={[
          { value: "system", label: t("settings.uiLanguage.system") },
          ...UI_LANGUAGES,
        ]}
      />
    </div>
  );
}

// ── TMDB Metadata Language ────────────────────────────────────────────────────
const TMDB_LANGUAGES = [
  { value: "en-US", label: "English (en-US)" },
  { value: "de-DE", label: "Deutsch (de-DE)" },
  { value: "fr-FR", label: "Français (fr-FR)" },
  { value: "es-ES", label: "Español (es-ES)" },
  { value: "it-IT", label: "Italiano (it-IT)" },
  { value: "pt-BR", label: "Português (Brasil) (pt-BR)" },
  { value: "nl-NL", label: "Nederlands (nl-NL)" },
  { value: "pl-PL", label: "Polski (pl-PL)" },
  { value: "sv-SE", label: "Svenska (sv-SE)" },
  { value: "nb-NO", label: "Norsk (nb-NO)" },
  { value: "da-DK", label: "Dansk (da-DK)" },
  { value: "fi-FI", label: "Suomi (fi-FI)" },
  { value: "tr-TR", label: "Türkçe (tr-TR)" },
  { value: "ru-RU", label: "Русский (ru-RU)" },
  { value: "ja-JP", label: "日本語 (ja-JP)" },
  { value: "ko-KR", label: "한국어 (ko-KR)" },
  { value: "zh-CN", label: "中文 (简体) (zh-CN)" },
  { value: "ar-SA", label: "العربية (ar-SA)" },
];

function TmdbLanguageSection() {
  const { t } = useTranslation();
  const [lang, setLang] = useState(
    () => storage.get(STORAGE_KEYS.TMDB_LANG) || "en-US",
  );

  const handleSave = () => {
    storage.set(STORAGE_KEYS.TMDB_LANG, lang);
    // Clear in-memory cache
    clearTmdbCache();
    // Notify App.jsx to re-fetch trending data immediately.
    window.dispatchEvent(new CustomEvent("streambert:tmdb-lang-changed"));
    notifySaved();
  };
  useAutosave(handleSave, [lang]);

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">
        {t("settings.tmdbLanguage.title")}
      </div>
      <div
        style={{
          fontSize: 13,
          color: "var(--text3)",
          marginBottom: 16,
          lineHeight: 1.6,
        }}
      >
        {t("settings.tmdbLanguage.description")}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <SettingsSelect
          value={lang}
          onChange={(v) => setLang(v)}
          options={TMDB_LANGUAGES}
        />
      </div>
    </div>
  );
}

// ── Subtitle Settings ─────────────────────────────────────────────────────────
// scope "profile": on/off + language (this profile). "device": provider keys.
function SubtitleSettingsSection({ scope }) {
  const isProfile = scope === "profile";
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(
    () =>
      storage.get(STORAGE_KEYS.SUBTITLE_ENABLED) !== 0 &&
      storage.get(STORAGE_KEYS.SUBTITLE_ENABLED) !== "0",
  );
  const [lang, setLang] = useState(
    () => storage.get(STORAGE_KEYS.SUBTITLE_LANG) || "en",
  );
  const [subdlApiKey, setSubdlApiKey] = useState("");
  const [showSubdlKey, setShowSubdlKey] = useState(false);
  const [wyzieApiKey, setWyzieApiKey] = useState("");
  const [showWyzieKey, setShowWyzieKey] = useState(false);
  const [wyzieCopied, setWyzieCopied] = useState(false);
  const [wyzieClearConfirm, setWyzieClearConfirm] = useState(false);

  // Load keys from secure storage
  // Provider keys load asynchronously; autosave waits for them.
  const [keysLoaded, setKeysLoaded] = useState(isProfile);
  useEffect(() => {
    if (isProfile) return;
    Promise.all([
      secureStorage.get(STORAGE_KEYS.SUBDL_API_KEY).then((val) => {
        if (val) setSubdlApiKey(val);
      }),
      secureStorage.get(STORAGE_KEYS.WYZIE_API_KEY).then((val) => {
        if (val) setWyzieApiKey(val);
      }),
    ]).finally(() => setKeysLoaded(true));
  }, [isProfile]);

  const hasSubdlKey = subdlApiKey.trim().length > 0;
  const hasWyzieKey = wyzieApiKey.trim().length > 0;

  const handleWyzieCopy = () => {
    navigator.clipboard.writeText(wyzieApiKey.trim()).then(() => {
      setWyzieCopied(true);
      setTimeout(() => setWyzieCopied(false), 1500);
    });
  };

  const handleSave = () => {
    if (isProfile) {
      storage.set(STORAGE_KEYS.SUBTITLE_ENABLED, enabled ? 1 : 0);
      storage.set(STORAGE_KEYS.SUBTITLE_LANG, lang);
    } else {
      secureStorage.set(STORAGE_KEYS.SUBDL_API_KEY, subdlApiKey.trim());
      secureStorage.set(STORAGE_KEYS.WYZIE_API_KEY, wyzieApiKey.trim());
    }
    // refresh playerSettings prop (subtitle lang)
    window.dispatchEvent(new CustomEvent("streambert:player-settings-changed"));
    notifySaved();
  };
  useAutosave(
    handleSave,
    isProfile ? [enabled, lang] : [subdlApiKey, wyzieApiKey],
    { delay: 800, skip: !keysLoaded },
  );

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">
        {isProfile
          ? t("settings.subtitles.title")
          : t("settings.subtitles.providersTitle")}
      </div>

      {/* Source info */}
      {!isProfile && (
        <div
          style={{
            fontSize: 13,
            color: "var(--text3)",
            marginBottom: 20,
            lineHeight: 1.7,
          }}
        >
          <Trans
            i18nKey="settings.subtitles.sourceInfo"
            components={{
              hl: <span style={{ color: "var(--text)", fontWeight: 600 }} />,
              link: (
                <span
                  style={{
                    color: "var(--red)",
                    cursor: "pointer",
                    textDecoration: "underline",
                  }}
                  onClick={() =>
                    window.electron?.openExternal("https://subdl.com/settings")
                  }
                />
              ),
            }}
          />
          {hasSubdlKey && (
            <span
              style={{
                display: "inline-block",
                marginLeft: 8,
                fontSize: 11,
                fontWeight: 700,
                padding: "1px 7px",
                borderRadius: 3,
                background: "rgba(99,149,255,0.15)",
                color: "#6395ff",
                border: "1px solid rgba(99,149,255,0.3)",
              }}
            >
              {t("settings.subtitles.subdlActive")}
            </span>
          )}
        </div>
      )}

      {/* Enable toggle */}
      {isProfile && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            marginBottom: 20,
          }}
        >
          <Toggle value={enabled} onChange={setEnabled} />
          <span
            style={{
              fontSize: 14,
              color: enabled ? "var(--text)" : "var(--text3)",
            }}
          >
            {enabled
              ? t("settings.subtitles.autoDownload")
              : t("settings.subtitles.downloadDisabled")}
          </span>
        </div>
      )}

      {isProfile && enabled && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 12, color: "var(--text3)", marginBottom: 6 }}>
            {t("settings.subtitles.defaultLanguage")}
          </div>
          <SettingsSelect
            value={lang}
            onChange={(v) => setLang(v)}
            options={SUBTITLE_LANGUAGES.map((l) => ({
              value: l.code,
              label: l.label,
            }))}
          />
        </div>
      )}

      {!isProfile && (
        <>
          {/* Wyzie API key */}
          <div style={{ marginBottom: 20 }}>
            <div
              style={{ fontSize: 12, color: "var(--text3)", marginBottom: 6 }}
            >
              {t("settings.subtitles.wyzieKey")}{" "}
              <span
                style={{
                  marginLeft: 8,
                  fontSize: 10,
                  fontWeight: 700,
                  padding: "1px 5px",
                  borderRadius: 3,
                  background: hasWyzieKey
                    ? "rgba(99,202,183,0.12)"
                    : "rgba(255,180,80,0.12)",
                  color: hasWyzieKey ? "#63cab7" : "#ffb450",
                  border: `1px solid ${hasWyzieKey ? "rgba(99,202,183,0.25)" : "rgba(255,180,80,0.25)"}`,
                }}
              >
                {hasWyzieKey
                  ? t("settings.subtitles.keySet")
                  : t("settings.subtitles.keyRequired")}
              </span>
            </div>
            <div
              style={{
                fontSize: 12,
                color: "var(--text3)",
                marginBottom: 8,
                lineHeight: 1.5,
              }}
            >
              {t("settings.subtitles.wyzieKeyDesc")}{" "}
              <button
                className="btn btn-ghost"
                style={{
                  display: "inline",
                  padding: 0,
                  fontSize: 12,
                  color: "var(--red)",
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                }}
                onClick={() =>
                  window.electron?.openExternal(
                    `${brand.repoUrl}/blob/main/wyzie-tutorial.md`,
                  )
                }
              >
                {t("settings.subtitles.howToGetKey")}
              </button>
            </div>
            <div
              style={{
                display: "flex",
                gap: 8,
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <input
                className="apikey-input"
                style={{ flex: 1, maxWidth: 340, marginBottom: 0 }}
                type={showWyzieKey ? "text" : "password"}
                placeholder="wyzie-..."
                value={wyzieApiKey}
                onChange={(e) => setWyzieApiKey(e.target.value)}
              />
              <button
                className="btn btn-ghost"
                style={{ padding: "6px 12px", fontSize: 12 }}
                onClick={() => setShowWyzieKey((v) => !v)}
              >
                {showWyzieKey
                  ? t("settings.subtitles.hide")
                  : t("settings.subtitles.show")}
              </button>
              {hasWyzieKey && (
                <button
                  className="btn btn-ghost"
                  style={{ padding: "6px 12px", fontSize: 12 }}
                  onClick={handleWyzieCopy}
                  title={t("settings.subtitles.copyKey")}
                >
                  {wyzieCopied
                    ? t("settings.subtitles.copied")
                    : t("settings.subtitles.copy")}
                </button>
              )}
              {hasWyzieKey && (
                <button
                  className="btn btn-ghost"
                  style={{ padding: "6px 12px", fontSize: 12 }}
                  onClick={() =>
                    window.electron?.openExternal(
                      `https://store.wyzie.io/dashboard?key=${wyzieApiKey.trim()}`,
                    )
                  }
                  title={t("settings.subtitles.openDashboard")}
                >
                  {t("settings.subtitles.dashboard")}
                </button>
              )}
            </div>
          </div>

          {/* SubDL API key */}
          <div style={{ marginBottom: 8 }}>
            <div
              style={{ fontSize: 12, color: "var(--text3)", marginBottom: 6 }}
            >
              {t("settings.subtitles.subdlKey")}{" "}
              <span
                style={{
                  color: "var(--text3)",
                  cursor: "pointer",
                  fontSize: 11,
                }}
                onClick={() =>
                  window.electron?.openExternal("https://subdl.com/settings")
                }
              >
                {t("settings.subtitles.subdlRegister")}
              </span>
              <span
                style={{
                  marginLeft: 8,
                  fontSize: 10,
                  fontWeight: 700,
                  padding: "1px 5px",
                  borderRadius: 3,
                  background: "rgba(99,202,183,0.12)",
                  color: "#63cab7",
                  border: "1px solid rgba(99,202,183,0.25)",
                }}
              >
                {t("settings.subtitles.keyOptional")}
              </span>
            </div>
            <div
              style={{
                fontSize: 12,
                color: "var(--text3)",
                marginBottom: 8,
                lineHeight: 1.5,
              }}
            >
              <Trans
                i18nKey="settings.subtitles.subdlKeyDesc"
                components={{
                  strong: <strong style={{ color: "var(--text)" }} />,
                }}
              />
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input
                className="apikey-input"
                style={{ flex: 1, maxWidth: 400, marginBottom: 0 }}
                type={showSubdlKey ? "text" : "password"}
                placeholder={t("settings.subtitles.subdlPlaceholder")}
                value={subdlApiKey}
                onChange={(e) => setSubdlApiKey(e.target.value)}
              />
              <button
                className="btn btn-ghost"
                style={{ padding: "6px 12px", fontSize: 12 }}
                onClick={() => setShowSubdlKey((v) => !v)}
              >
                {showSubdlKey
                  ? t("settings.subtitles.hide")
                  : t("settings.subtitles.show")}
              </button>
              {subdlApiKey.trim() && (
                <button
                  className="btn btn-ghost"
                  style={{
                    padding: "6px 12px",
                    fontSize: 12,
                    color: "var(--text3)",
                  }}
                  onClick={() => setSubdlApiKey("")}
                  title={t("settings.subtitles.clearKey")}
                >
                  {t("settings.subtitles.clear")}
                </button>
              )}
            </div>
          </div>
        </>
      )}

      <div
        style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8 }}
      ></div>
    </div>
  );
}

// ── Notifications Section ─────────────────────────────────────────────────────
// scope "profile": new-episode alerts. "device": download-complete alerts.
function NotificationsSection({ scope }) {
  const isProfile = scope === "profile";
  const { t } = useTranslation();
  const [notifyDownload, setNotifyDownload] = useState(
    () => storage.get(STORAGE_KEYS.NOTIFY_DOWNLOAD_COMPLETE) !== false,
  );
  const [notifyEpisode, setNotifyEpisode] = useState(() => {
    const stored = storage.get(STORAGE_KEYS.NOTIFY_NEW_EPISODE);
    return stored === null || stored === undefined ? true : !!stored;
  });

  const saveSettings = () => {
    if (isProfile) storage.set(STORAGE_KEYS.NOTIFY_NEW_EPISODE, notifyEpisode);
    else storage.set(STORAGE_KEYS.NOTIFY_DOWNLOAD_COMPLETE, notifyDownload);
    notifySaved();
  };
  useAutosave(saveSettings, [notifyEpisode, notifyDownload]);

  const ToggleRow = ({ label, description, value, onChange }) => (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 14,
        padding: "16px 0",
        borderBottom: "1px solid var(--border)",
      }}
    >
      <Toggle value={value} onChange={onChange} />
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}>
          {label}
        </div>
        <div
          style={{
            fontSize: 12,
            color: "var(--text3)",
            marginTop: 3,
            lineHeight: 1.5,
          }}
        >
          {description}
        </div>
      </div>
    </div>
  );

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">
        {isProfile
          ? t("settings.notifications.title")
          : t("settings.notifications.downloadsTitle")}
      </div>
      <div
        style={{
          fontSize: 13,
          color: "var(--text3)",
          marginBottom: 16,
          lineHeight: 1.6,
        }}
      >
        {t("settings.notifications.description")}
      </div>

      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 10,
          padding: "0 16px",
          marginBottom: 20,
        }}
      >
        {!isProfile && (
          <ToggleRow
            label={t("settings.notifications.downloadLabel")}
            description={t("settings.notifications.downloadDesc")}
            value={notifyDownload}
            onChange={setNotifyDownload}
          />
        )}
        {isProfile && (
          <ToggleRow
            label={t("settings.notifications.episodeLabel")}
            description={t("settings.notifications.episodeDesc")}
            value={notifyEpisode}
            onChange={setNotifyEpisode}
          />
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}></div>
    </div>
  );
}

// ── Discord Rich Presence ─────────────────────────────────────────────────────
function DiscordRpcSection() {
  const { t } = useTranslation();
  const [enabled, setEnabledState] = useState(
    () => !!storage.get(STORAGE_KEYS.DISCORD_RPC_ENABLED),
  );
  const [showCover, setShowCover] = useState(
    () => storage.get(STORAGE_KEYS.DISCORD_RPC_SHOW_COVER) !== false,
  );
  const [showTimestamp, setShowTimestamp] = useState(
    () => storage.get(STORAGE_KEYS.DISCORD_RPC_SHOW_TIMESTAMP) !== false,
  );
  const [showButton, setShowButton] = useState(
    () => storage.get(STORAGE_KEYS.DISCORD_RPC_SHOW_BUTTON) !== false,
  );

  const saveSettings = () => {
    storage.set(STORAGE_KEYS.DISCORD_RPC_ENABLED, enabled);
    storage.set(STORAGE_KEYS.DISCORD_RPC_SHOW_COVER, showCover);
    storage.set(STORAGE_KEYS.DISCORD_RPC_SHOW_TIMESTAMP, showTimestamp);
    storage.set(STORAGE_KEYS.DISCORD_RPC_SHOW_BUTTON, showButton);
    window.dispatchEvent(
      new CustomEvent("streambert:discord-rpc-settings-changed"),
    );
    notifySaved();
  };
  useAutosave(saveSettings, [enabled, showCover, showTimestamp, showButton]);

  const ToggleRow = ({ label, description, value, onChange, disabled }) => (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 14,
        padding: "16px 0",
        borderBottom: "1px solid var(--border)",
        opacity: disabled ? 0.45 : 1,
        pointerEvents: disabled ? "none" : "auto",
      }}
    >
      <Toggle value={value} onChange={onChange} />
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}>
          {label}
        </div>
        <div
          style={{
            fontSize: 12,
            color: "var(--text3)",
            marginTop: 3,
            lineHeight: 1.5,
          }}
        >
          {description}
        </div>
      </div>
    </div>
  );

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">
        {t("settings.discord.title")}
      </div>
      <div
        style={{
          fontSize: 13,
          color: "var(--text3)",
          marginBottom: 16,
          lineHeight: 1.6,
        }}
      >
        {t("settings.discord.description")}
      </div>

      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 10,
          padding: "0 16px",
          marginBottom: 20,
        }}
      >
        <ToggleRow
          label={t("settings.discord.enableLabel")}
          description={t("settings.discord.enableDesc")}
          value={enabled}
          onChange={setEnabledState}
        />
        <ToggleRow
          label={t("settings.discord.coverLabel")}
          description={t("settings.discord.coverDesc")}
          value={showCover}
          onChange={setShowCover}
          disabled={!enabled}
        />
        <ToggleRow
          label={t("settings.discord.timeLabel")}
          description={t("settings.discord.timeDesc")}
          value={showTimestamp}
          onChange={setShowTimestamp}
          disabled={!enabled}
        />
        <ToggleRow
          label={t("settings.discord.buttonLabel")}
          description={t("settings.discord.buttonDesc")}
          value={showButton}
          onChange={setShowButton}
          disabled={!enabled}
        />
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}></div>
    </div>
  );
}

// ── Scope headers: Profile settings vs General settings ──────────────────────
/**
 * Everything that belongs to the active profile. Guarded by the profile's PIN
 * (or an adult's PIN for a kid profile), asked for once per session.
 */
function ProfileSettingsGroup({ children, hidden }) {
  const { t } = useTranslation();
  const profile = useSession((s) => s.profile);
  const profiles = useSession((s) => s.profiles);
  const unlocked = useSession((s) => s.unlocked);
  const [asking, setAsking] = useState(false);
  if (!profile) return null;
  const guard = settingsGuardOf(
    profiles.find((p) => p.id === profile.id) ?? profile,
    profiles,
  );
  const open = guard === null || unlocked.includes(profile.id);

  return (
    <section className="settings-scope settings-scope-profile" hidden={hidden}>
      <div className="settings-scope-note" role="note">
        <Avatar profile={profile} size={24} />
        {t("settings.scope.profileSubtitle", { name: profile.name })}
      </div>
      {open ? (
        children
      ) : asking ? (
        <GuardPad
          profile={profile}
          onCancel={() => setAsking(false)}
          onUnlocked={() => setAsking(false)}
        />
      ) : (
        <div className="settings-locked">
          <span className="settings-locked-icon" aria-hidden="true">
            🔒
          </span>
          <div className="settings-locked-text">
            {guard === "adult"
              ? t("profiles.kidLocked", { name: profile.name })
              : t("profiles.settingsLocked", { name: profile.name })}
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setAsking(true)}
          >
            {t("settings.scope.unlock")}
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * Device-wide settings. While kid profiles exist they need an adult's PIN
 * (once per session) — otherwise a kid could reset the app or restore an
 * old backup to undo their limits.
 */
function GeneralSettingsGroup({ children, hidden, active }) {
  const { t } = useTranslation();
  const profiles = useSession((s) => s.profiles);
  const adultVerified = useSession((s) => s.adultVerified);
  const [asking, setAsking] = useState(false);
  const open = generalGuardOf(profiles) === null || adultVerified;
  // Switching to All profiles while kids exist asks for an adult PIN at once.
  useEffect(() => {
    if (active && !open) setAsking(true);
  }, [active, open]);
  return (
    <section className="settings-scope settings-scope-general" hidden={hidden}>
      <div className="settings-scope-banner" role="note">
        {t("settings.scope.allBanner")}
      </div>
      {open ? (
        children
      ) : asking ? (
        <GuardPad
          reason={t("settings.scope.generalLocked")}
          onCancel={() => setAsking(false)}
          onUnlocked={() => setAsking(false)}
        />
      ) : (
        <div className="settings-locked">
          <span className="settings-locked-icon" aria-hidden="true">
            🔒
          </span>
          <div className="settings-locked-text">
            {t("settings.scope.generalLocked")}
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setAsking(true)}
          >
            {t("settings.scope.unlock")}
          </button>
        </div>
      )}
    </section>
  );
}

/** The active profile's name, picture, kid flag, PIN — and delete. */
function ProfileSection() {
  const profile = useSession((s) => s.profile);
  const [version, setVersion] = useState(0);
  if (!profile) return null;
  return (
    <div style={{ marginBottom: 40 }}>
      <ProfileEditor
        key={`${profile.id}:${version}`}
        embedded
        profile={profile}
        onDone={(result) => {
          setVersion((v) => v + 1); // reload from the stored profile
          if (result?.saved) {
            notifySaved();
          }
        }}
      />
    </div>
  );
}

// ── Section divider ───────────────────────────────────────────────────────────
function Divider() {
  return (
    <div style={{ height: 1, background: "var(--border)", marginBottom: 40 }} />
  );
}

// ── Settings layout pieces (§17.5 WP4) ───────────────────────────────────────

/** One category's settings in one view. Hidden panes stay mounted so search
 *  can look inside them. */
function Pane({ scope, cat, view, children }) {
  const { t } = useTranslation();
  const active = view.scope === scope && view.cat === cat;
  return (
    <section
      className="settings-pane"
      data-pane={`${scope}/${cat}`}
      hidden={!active}
      aria-label={t(`settings.categories.${cat}`)}
    >
      <h2 className="settings-pane-title">{t(`settings.categories.${cat}`)}</h2>
      {children}
    </section>
  );
}

/** "Settings for: This profile | All profiles" — a labelled two-way choice. */
function ScopeSwitch({ scope, onChange }) {
  const { t } = useTranslation();
  const profile = useSession((s) => s.profile);
  return (
    <div
      className="settings-scope-switch"
      role="radiogroup"
      aria-label={t("settings.scope.switchLabel")}
    >
      <span className="settings-scope-switch-label">
        {t("settings.scope.switchLabel")}
      </span>
      {[
        {
          id: "profile",
          label: t("settings.scope.thisProfile"),
          icon: profile && <Avatar profile={profile} size={20} />,
        },
        { id: "all", label: t("settings.scope.allProfiles") },
      ].map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={scope === o.id}
          data-scope={o.id}
          className={`settings-scope-option${scope === o.id ? " active" : ""}`}
          onClick={() => scope !== o.id && onChange(o.id)}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

function CategoryRail({ view, onPick }) {
  const { t } = useTranslation();
  return (
    <nav className="settings-rail" aria-label={t("settings.categoriesLabel")}>
      {catsFor(view.scope).map((cat) => (
        <button
          key={cat}
          type="button"
          data-cat={cat}
          aria-current={view.cat === cat ? "page" : undefined}
          className={`settings-rail-item${view.cat === cat ? " active" : ""}`}
          onClick={() => onPick(cat)}
        >
          {t(`settings.categories.${cat}`)}
        </button>
      ))}
    </nav>
  );
}

/** Text matches inside panes (hidden ones too), one per setting section. */
function searchPanes(root, query, t) {
  const q = query.trim().toLowerCase();
  if (!root || q.length < 2) return [];
  const out = [];
  const seen = new Set();
  // Category names themselves (they're findable even when a view is locked).
  for (const c of CATEGORIES) {
    const label = t(`settings.categories.${c.id}`);
    if (!label.toLowerCase().includes(q)) continue;
    for (const scope of c.scopes) {
      out.push({ key: `${scope}/${c.id}`, scope, cat: c.id, title: label });
      seen.add(`${scope}/${c.id}/`);
    }
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode()) && out.length < 40) {
    const text = node.nodeValue;
    if (!text || !text.toLowerCase().includes(q)) continue;
    const el = node.parentElement;
    if (!el || el.closest("button, select, option, .settings-pane-title"))
      continue;
    const pane = el.closest("[data-pane]");
    if (!pane) continue;
    const [scope, cat] = pane.dataset.pane.split("/");
    // The setting it belongs to: the nearest section title at or before it.
    const titles = [...pane.querySelectorAll(".settings-section-title")];
    let title = null;
    for (const h of titles) {
      if (h === el || h.contains(el)) {
        title = h;
        break;
      }
      if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
        title = h;
    }
    const titleText = (title?.textContent || "").trim();
    const key = `${scope}/${cat}/${titleText}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      scope,
      cat,
      title: titleText || t(`settings.categories.${cat}`),
      focus: titleText || text.trim(),
    });
  }
  return out.slice(0, 12);
}

/** Scroll a pane to the text and flash the block it's in. */
function revealInPane(root, view, text) {
  const pane = root?.querySelector(`[data-pane="${view.scope}/${view.cat}"]`);
  if (!pane) return;
  const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue?.includes(text)) continue;
    const el = node.parentElement;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    const block = el.closest(".settings-section-title")?.parentElement || el;
    block.classList.add("settings-flash");
    setTimeout(() => block.classList.remove("settings-flash"), 1600);
    return;
  }
}

/** Search across both views; results from the other view are tagged. */
function SettingsSearch({ panesRef, scope, onPick }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    const tid = setTimeout(
      () => setResults(searchPanes(panesRef.current, query, t)),
      120,
    );
    return () => clearTimeout(tid);
  }, [query, panesRef, t]);

  useEffect(() => {
    const close = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (r) => {
    setOpen(false);
    onPick(r.scope, r.cat, r.focus);
  };

  return (
    <div className="settings-search" ref={boxRef}>
      <input
        className="apikey-input settings-search-input"
        type="search"
        value={query}
        placeholder={t("settings.search.placeholder")}
        aria-label={t("settings.search.placeholder")}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results[0]) pick(results[0]);
          if (e.key === "Escape" && query) {
            e.stopPropagation();
            setQuery("");
          }
          if (e.key === "ArrowDown") {
            e.preventDefault();
            boxRef.current?.querySelector(".settings-search-result")?.focus();
          }
        }}
      />
      {open && query.trim().length >= 2 && (
        <div className="settings-search-results" role="listbox">
          {results.length === 0 ? (
            <div className="settings-search-empty">
              {t("settings.search.none", { query: query.trim() })}
            </div>
          ) : (
            results.map((r) => (
              <button
                key={r.key}
                type="button"
                role="option"
                className="settings-search-result"
                onClick={() => pick(r)}
                onKeyDown={(e) => {
                  const list = [
                    ...boxRef.current.querySelectorAll(
                      ".settings-search-result",
                    ),
                  ];
                  const i = list.indexOf(e.currentTarget);
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    list[i + 1]?.focus();
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    (
                      list[i - 1] || boxRef.current.querySelector("input")
                    )?.focus();
                  }
                }}
              >
                <span className="settings-search-result-title">{r.title}</span>
                <span className="settings-search-result-where">
                  {t(`settings.categories.${r.cat}`)}
                </span>
                {r.scope !== scope && (
                  <span className="settings-search-tag">
                    {r.scope === "all"
                      ? t("settings.scope.allProfiles")
                      : t("settings.scope.thisProfile")}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/** Quiet "Saved" toast for autosave. */
function SavedToast() {
  const { t } = useTranslation();
  const [n, setN] = useState(0);
  useEffect(() => {
    let tid;
    const on = () => {
      setN((x) => x + 1);
      clearTimeout(tid);
      tid = setTimeout(() => setN(0), 1600);
    };
    window.addEventListener(SETTINGS_SAVED_EVENT, on);
    return () => {
      window.removeEventListener(SETTINGS_SAVED_EVENT, on);
      clearTimeout(tid);
    };
  }, []);
  if (!n) return null;
  return (
    <div className="settings-saved-toast" role="status" key={n}>
      ✓ {t("settings.common.saved")}
    </div>
  );
}

export default function SettingsPage({
  apiKey,
  onChangeApiKey,
  initialSection,
  initialScope,
  initialCategory,
}) {
  const { t } = useTranslation();
  const [watchedThreshold, setWatchedThreshold] = useState(
    () => storage.get(STORAGE_KEYS.WATCHED_THRESHOLD) ?? 20,
  );
  const [introSkipMode, setIntroSkipMode] = useState(
    () => storage.get(STORAGE_KEYS.INTRO_SKIP_MODE) || "off",
  );
  const [autoplayNextEnabled, setAutoplayNextEnabled] = useState(
    () => storage.get(STORAGE_KEYS.AUTOPLAY_NEXT_ENABLED) ?? true,
  );
  const [autoplayNextDuration, setAutoplayNextDuration] = useState(
    () => storage.get(STORAGE_KEYS.AUTOPLAY_NEXT_DURATION) ?? 5,
  );
  const [autoplayNextLayout, setAutoplayNextLayout] = useState(
    () => storage.get(STORAGE_KEYS.AUTOPLAY_NEXT_LAYOUT) || "right",
  );
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetHovered, setResetHovered] = useState(false);
  const [showProgressConfirm, setShowProgressConfirm] = useState(false);
  const [showDeleteDlConfirm, setShowDeleteDlConfirm] = useState(false);

  // ── View: scope (This profile | All profiles) + category (§17.5 WP4) ──
  // Always opens on This profile unless a deep link asks otherwise.
  const [view, setView] = useState(() =>
    resolveView(initialScope, initialCategory, initialSection),
  );
  const panesRef = useRef(null);
  const contentRef = useRef(null);
  const openView = useCallback((scope, cat, focusText) => {
    const next = { scope, cat: firstCat(scope, cat) };
    setView(next);
    if (focusText) {
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          revealInPane(panesRef.current, next, focusText),
        ),
      );
    } else {
      contentRef.current?.closest(".main")?.scrollTo?.({ top: 0 });
    }
  }, []);

  // LB / RB and Ctrl+Tab / Ctrl+Shift+Tab step through categories.
  useEffect(() => {
    const step = (dir) =>
      setView((v) => {
        const cats = catsFor(v.scope);
        const i = cats.indexOf(v.cat);
        return { ...v, cat: cats[(i + dir + cats.length) % cats.length] };
      });
    const onTab = (e) => step(e.detail?.dir === -1 ? -1 : 1);
    const onKey = (e) => {
      if (e.ctrlKey && e.key === "Tab") {
        e.preventDefault();
        step(e.shiftKey ? -1 : 1);
      }
    };
    window.addEventListener(TAB_STEP_EVENT, onTab);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(TAB_STEP_EVENT, onTab);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // Age Rating
  const [ratingCountry, setRatingCountry] = useState(
    () => storage.get(STORAGE_KEYS.RATING_COUNTRY) || "US",
  );
  const [ageLimit, setAgeLimit] = useState(() => {
    const v = storage.get(STORAGE_KEYS.AGE_LIMIT);
    return v === null || v === undefined ? "" : String(v);
  });

  const saveAgeSettings = () => {
    storage.set(STORAGE_KEYS.RATING_COUNTRY, ratingCountry);
    if (ageLimit === "" || ageLimit === null) {
      storage.remove(STORAGE_KEYS.AGE_LIMIT);
    } else {
      storage.set(STORAGE_KEYS.AGE_LIMIT, Number(ageLimit));
    }
    notifySaved();
  };

  // Invidious
  const [invidiousBase, setInvidiousBase] = useState(
    () => storage.get(STORAGE_KEYS.INVIDIOUS_BASE) || DEFAULT_INVIDIOUS_BASE,
  );
  const [invidiousStatus, setInvidiousStatus] = useState(null); // null | { ok: bool, msg: string }
  const [invidiousChecking, setInvidiousChecking] = useState(false);

  const checkInvidious = async (baseUrl) => {
    const clean = (baseUrl || "").trim().replace(/\/$/, "");
    if (!clean) {
      setInvidiousStatus({
        ok: false,
        msg: t("settings.playback.enterUrl"),
      });
      return;
    }
    setInvidiousChecking(true);
    setInvidiousStatus(null);
    try {
      const url = `${clean}/api/v1/stats`;
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        setInvidiousStatus({
          ok: true,
          msg: t("settings.playback.reachable"),
        });
      } else {
        setInvidiousStatus({
          ok: false,
          msg: t("settings.playback.serverStatus", { status: res.status }),
        });
      }
    } catch (e) {
      setInvidiousStatus({
        ok: false,
        msg: t("settings.playback.unreachable"),
      });
    } finally {
      setInvidiousChecking(false);
    }
  };

  const saveInvidiousBase = () => {
    const clean = (invidiousBase || "").trim().replace(/\/$/, "");
    storage.set(STORAGE_KEYS.INVIDIOUS_BASE, clean || DEFAULT_INVIDIOUS_BASE);
    setInvidiousBase(clean || DEFAULT_INVIDIOUS_BASE);
    notifySaved();
  };

  // Storage sizes - null = loading, -1 = unavailable, ≥0 = real value
  const [sizes, setSizes] = useState({ cache: null, downloads: null });

  useEffect(() => {
    if (typeof window === "undefined" || !window.electron) {
      setSizes({ cache: -1, downloads: -1 });
      return;
    }
    (async () => {
      try {
        const [cacheRes, downloadsRes] = await Promise.all([
          window.electron.getCacheSize?.() ?? null,
          window.electron.getDownloadsSize?.() ?? null,
        ]);
        setSizes({
          cache: cacheRes?.bytes ?? -1,
          downloads: downloadsRes?.bytes ?? -1,
        });
      } catch {
        setSizes({ cache: -1, downloads: -1 });
      }
    })();
  }, []);

  const handleSaveThreshold = () => {
    const val = Math.max(1, Math.min(300, Number(watchedThreshold) || 20));
    setWatchedThreshold(val);
    storage.set(STORAGE_KEYS.WATCHED_THRESHOLD, val);
    flash();
  };

  const flash = () => notifySaved();

  // Autosave (§17.5 WP4): text fields save a moment after typing stops.
  useAutosave(saveAgeSettings, [ratingCountry, ageLimit]);
  useAutosave(handleSaveThreshold, [watchedThreshold], { delay: 900 });
  useAutosave(saveInvidiousBase, [invidiousBase], { delay: 1200 });

  // ── Clean handlers ─────────────────────────────────────────────────────────

  const handleClearCache = async () => {
    await clearAppCaches();
    setSizes((prev) => ({ ...prev, cache: 0 }));
    return { msg: t("settings.storage.cacheCleared") };
  };

  const handleClearWatchProgress = async () => {
    // Clears the active profile's progress, watched marks and history.
    const profileId = sessionStore.getState().activeProfileId;
    if (isElectron && profileId) {
      await window.electron.library.call("clearWatchData", profileId);
    }
    if (isElectron) await window.electron.clearWatchData(profileId);
    setTimeout(() => window.location.reload(), 800);
    return { msg: t("settings.storage.watchDataCleared") };
  };

  const handleDeleteAllDownloads = async () => {
    let msg = t("settings.storage.allRemoved");
    setSizes((prev) => ({ ...prev, downloads: 0 }));
    if (isElectron) {
      const res = await window.electron.deleteAllDownloads();
      if (res?.deleted != null) {
        msg = t("settings.storage.removedFiles", { count: res.deleted });
        if (res.errors > 0)
          msg +=
            " " + t("settings.storage.couldNotDelete", { errors: res.errors });
      }
    } else {
      storage.remove(STORAGE_KEYS.LOCAL_FILES);
    }
    return { msg };
  };

  const handleResetApp = async () => {
    setShowResetConfirm(false);
    if (isElectron) await window.electron.resetApp();
    if (isElectron) await window.electron.library.resetAll();
    storage.clearAll();
    // Clear non-prefixed localStorage caches
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("dlDur_")) localStorage.removeItem(key);
    }
    window.location.reload();
  };

  return (
    <>
      {showProgressConfirm && (
        <ConfirmDialog
          title={t("settings.storage.progressConfirmTitle")}
          description={t("settings.storage.progressConfirmDesc")}
          confirmLabel={t("settings.storage.progressConfirmBtn")}
          onConfirm={async () => {
            setShowProgressConfirm(false);
            await handleClearWatchProgress();
            window.__progressConfirmResolve?.({
              msg: t("settings.storage.watchDataCleared"),
            });
            window.__progressConfirmResolve = null;
          }}
          onCancel={() => {
            setShowProgressConfirm(false);
            window.__progressConfirmResolve?.({ cancelled: true });
            window.__progressConfirmResolve = null;
          }}
        />
      )}
      {showDeleteDlConfirm && (
        <ConfirmDialog
          title={t("settings.storage.deleteConfirmTitle")}
          description={t("settings.storage.deleteConfirmDesc")}
          confirmLabel={t("settings.storage.deleteConfirmBtn")}
          onConfirm={async () => {
            setShowDeleteDlConfirm(false);
            const result = await handleDeleteAllDownloads();
            window.__deleteDlConfirmResolve?.(result);
            window.__deleteDlConfirmResolve = null;
          }}
          onCancel={() => {
            setShowDeleteDlConfirm(false);
            window.__deleteDlConfirmResolve?.({ cancelled: true });
            window.__deleteDlConfirmResolve = null;
          }}
        />
      )}
      {showResetConfirm && (
        <ResetConfirmDialog
          onConfirm={handleResetApp}
          onCancel={() => setShowResetConfirm(false)}
        />
      )}

      <SavedToast />
      <div ref={contentRef} className="fade-in settings-page">
        <div className="settings-head">
          <h1 className="settings-page-title">{t("settings.page.title")}</h1>
          <ScopeSwitch
            scope={view.scope}
            onChange={(sc) => openView(sc, view.cat)}
          />
          <SettingsSearch
            panesRef={panesRef}
            scope={view.scope}
            onPick={openView}
          />
        </div>
        <div className="settings-body">
          <CategoryRail
            view={view}
            onPick={(cat) => openView(view.scope, cat)}
          />
          <div className="settings-panes" ref={panesRef}>
            <ProfileSettingsGroup hidden={view.scope !== "profile"}>
              <Pane scope="profile" cat="profile" view={view}>
                <ProfileSection />
              </Pane>
              <Pane scope="profile" cat="kids" view={view}>
                <div style={{ marginBottom: 40 }}>
                  <div className="settings-section-title">
                    {t("settings.content.ageTitle")}
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: "var(--text3)",
                      marginBottom: 20,
                      lineHeight: 1.6,
                    }}
                  >
                    <Trans
                      i18nKey="settings.content.ageDescription"
                      components={{
                        strong: <strong style={{ color: "var(--text)" }} />,
                        em: <em />,
                      }}
                    />
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 16,
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 600,
                          color: "var(--text2)",
                          marginBottom: 8,
                        }}
                      >
                        {t("settings.content.ratingCountry")}
                      </div>
                      <SettingsSelect
                        value={ratingCountry}
                        onChange={(v) => setRatingCountry(v)}
                        options={RATING_COUNTRIES.map((c) => ({
                          value: c.code,
                          label: c.label,
                        }))}
                      />
                    </div>

                    <div>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 600,
                          color: "var(--text2)",
                          marginBottom: 8,
                        }}
                      >
                        {t("settings.content.maxAge")}
                      </div>
                      <SettingsSelect
                        value={ageLimit}
                        onChange={(v) => setAgeLimit(v)}
                        options={AGE_LIMIT_OPTIONS.map((o) => ({
                          value: o.value,
                          label: t(o.labelKey),
                        }))}
                      />
                    </div>

                    <div
                      style={{ display: "flex", alignItems: "center", gap: 12 }}
                    ></div>
                  </div>
                </div>
              </Pane>
              <Pane scope="profile" cat="playback" view={view}>
                {/* Auto-Watched Threshold */}
                <div style={{ marginBottom: 40 }}>
                  <div className="settings-section-title">
                    {t("settings.playback.thresholdTitle")}
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: "var(--text3)",
                      marginBottom: 16,
                      lineHeight: 1.6,
                    }}
                  >
                    <Trans
                      i18nKey="settings.playback.thresholdDesc"
                      components={{
                        ok: (
                          <span style={{ color: "#48c774", fontWeight: 600 }} />
                        ),
                      }}
                    />
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: 12,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 8 }}
                    >
                      <input
                        type="number"
                        min={1}
                        max={300}
                        className="apikey-input"
                        style={{ width: 90, marginBottom: 0 }}
                        value={watchedThreshold}
                        onChange={(e) => setWatchedThreshold(e.target.value)}
                      />
                      <span style={{ fontSize: 14, color: "var(--text2)" }}>
                        {t("settings.playback.seconds")}
                      </span>
                    </div>
                  </div>
                </div>

                <Divider />

                {/* Autoplay Next Episode */}
                <div style={{ marginBottom: 40 }}>
                  <div className="settings-section-title">
                    {t("settings.playback.autoplayTitle")}
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: "var(--text3)",
                      marginBottom: 16,
                      lineHeight: 1.6,
                    }}
                  >
                    {t("settings.playback.autoplayDesc")}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 16,
                    }}
                  >
                    {/* Enable/Disable Toggle */}
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 12 }}
                    >
                      <Toggle
                        value={autoplayNextEnabled}
                        onChange={(val) => {
                          setAutoplayNextEnabled(val);
                          storage.set(STORAGE_KEYS.AUTOPLAY_NEXT_ENABLED, val);
                          flash();
                        }}
                      />
                      <div>
                        <div
                          style={{
                            fontSize: 14,
                            fontWeight: 500,
                            color: "var(--text)",
                          }}
                        >
                          {t("settings.playback.enableAutoplay")}
                        </div>
                        <div
                          style={{
                            fontSize: 12,
                            color: "var(--text3)",
                            marginTop: 2,
                          }}
                        >
                          {t("settings.playback.enableAutoplayDesc")}
                        </div>
                      </div>
                    </div>

                    {autoplayNextEnabled && (
                      <>
                        {/* Duration input */}
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 8,
                            marginTop: 8,
                          }}
                        >
                          <div
                            style={{
                              fontSize: 13,
                              fontWeight: 600,
                              color: "var(--text2)",
                            }}
                          >
                            {t("settings.playback.countdown")}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: "var(--text3)",
                              marginBottom: 4,
                            }}
                          >
                            {t("settings.playback.countdownDesc")}
                          </div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 12,
                            }}
                          >
                            <input
                              type="number"
                              min={0}
                              max={60}
                              className="apikey-input"
                              style={{ width: 90, marginBottom: 0 }}
                              value={autoplayNextDuration}
                              onChange={(e) =>
                                setAutoplayNextDuration(e.target.value)
                              }
                              onBlur={() => {
                                const num = Math.max(
                                  0,
                                  Math.min(
                                    60,
                                    parseInt(autoplayNextDuration, 10) || 0,
                                  ),
                                );
                                setAutoplayNextDuration(num);
                                storage.set(
                                  STORAGE_KEYS.AUTOPLAY_NEXT_DURATION,
                                  num,
                                );
                                flash();
                              }}
                            />
                            <span
                              style={{ fontSize: 14, color: "var(--text2)" }}
                            >
                              {t("settings.playback.seconds")}
                            </span>
                          </div>
                        </div>

                        {/* Overlay Layout selection */}
                        <div style={{ marginTop: 16 }}>
                          <div
                            style={{
                              fontSize: 13,
                              fontWeight: 600,
                              color: "var(--text2)",
                              marginBottom: 8,
                            }}
                          >
                            {t("settings.playback.overlayPosition")}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: "var(--text3)",
                              marginBottom: 12,
                            }}
                          >
                            {t("settings.playback.overlayDesc")}
                          </div>
                          <SettingsSelect
                            value={autoplayNextLayout}
                            onChange={(val) => {
                              setAutoplayNextLayout(val);
                              storage.set(
                                STORAGE_KEYS.AUTOPLAY_NEXT_LAYOUT,
                                val,
                              );
                              flash();
                            }}
                            options={[
                              {
                                value: "left",
                                label: t("settings.playback.left"),
                              },
                              {
                                value: "right",
                                label: t("settings.playback.right"),
                              },
                            ]}
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <Divider />

                {/* Intro Skip */}
                <div style={{ marginBottom: 40 }}>
                  <div className="settings-section-title">
                    {t("settings.playback.introTitle")}
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: "var(--text3)",
                      marginBottom: 16,
                      lineHeight: 1.6,
                    }}
                  >
                    <Trans
                      i18nKey="settings.playback.introDesc"
                      components={{
                        hl: (
                          <span
                            style={{ color: "var(--text)", fontWeight: 600 }}
                          />
                        ),
                      }}
                    />
                  </div>
                  <div
                    style={{
                      background: "var(--surface)",
                      border: "1px solid var(--border)",
                      borderRadius: 10,
                      padding: "0 16px",
                    }}
                  >
                    {[
                      {
                        value: "off",
                        label: t("settings.playback.introOff"),
                        desc: t("settings.playback.introOffDesc"),
                      },
                      {
                        value: "auto",
                        label: t("settings.playback.introAuto"),
                        desc: t("settings.playback.introAutoDesc"),
                      },
                      {
                        value: "manual",
                        label: t("settings.playback.introManual"),
                        desc: t("settings.playback.introManualDesc"),
                      },
                    ].map(({ value, label, desc }, i, arr) => (
                      <div
                        key={value}
                        onClick={() => {
                          setIntroSkipMode(value);
                          storage.set(STORAGE_KEYS.INTRO_SKIP_MODE, value);
                        }}
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 14,
                          padding: "16px 0",
                          borderBottom:
                            i < arr.length - 1
                              ? "1px solid var(--border)"
                              : "none",
                          cursor: "pointer",
                        }}
                      >
                        {/* Radio dot */}
                        <div
                          style={{
                            width: 18,
                            height: 18,
                            borderRadius: "50%",
                            border: `2px solid ${introSkipMode === value ? "var(--red)" : "var(--border)"}`,
                            background:
                              introSkipMode === value
                                ? "var(--red)"
                                : "transparent",
                            flexShrink: 0,
                            marginTop: 1,
                            boxShadow:
                              introSkipMode === value
                                ? "0 0 0 3px rgba(229,9,20,0.18)"
                                : "none",
                            transition: "all 0.15s",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {introSkipMode === value && (
                            <div
                              style={{
                                width: 6,
                                height: 6,
                                borderRadius: "50%",
                                background: "#fff",
                              }}
                            />
                          )}
                        </div>
                        <div style={{ flex: 1 }}>
                          <div
                            style={{
                              fontSize: 14,
                              fontWeight: 500,
                              color: "var(--text)",
                            }}
                          >
                            {label}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: "var(--text3)",
                              marginTop: 3,
                              lineHeight: 1.5,
                            }}
                          >
                            {desc}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </Pane>
              <Pane scope="profile" cat="subtitles" view={view}>
                <SubtitleSettingsSection scope="profile" />
              </Pane>
              <Pane scope="profile" cat="home" view={view}>
                <HomeLayoutSection />
                <Divider />
                <StartPageSection />
                <Divider />
                <LibraryPrivacySection />
                <div className="settings-card">
                  {/* Watch Progress */}
                  <div style={{ padding: "22px 24px" }}>
                    <CleanRow
                      title={t("settings.storage.progressTitle")}
                      description={t("settings.storage.progressDesc")}
                      buttonLabel={t("settings.storage.clearProgress")}
                      onAction={() =>
                        new Promise((resolve) => {
                          setShowProgressConfirm(true);
                          window.__progressConfirmResolve = resolve;
                        })
                      }
                      danger
                    />
                  </div>
                </div>
              </Pane>
              <Pane scope="profile" cat="appearance" view={view}>
                <ClockSection />
              </Pane>
              <Pane scope="profile" cat="language" view={view}>
                <TmdbLanguageSection />
              </Pane>
              <Pane scope="profile" cat="notifications" view={view}>
                <NotificationsSection scope="profile" />
              </Pane>
            </ProfileSettingsGroup>

            <GeneralSettingsGroup
              hidden={view.scope !== "all"}
              active={view.scope === "all"}
            >
              <Pane scope="all" cat="playback" view={view}>
                <div style={{ marginBottom: 40 }}>
                  <div className="settings-section-title">
                    {t("settings.playback.invidiousTitle")}
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: "var(--text3)",
                      marginBottom: 16,
                      lineHeight: 1.6,
                    }}
                  >
                    <Trans
                      i18nKey="settings.playback.invidiousDesc"
                      values={{ defaultBase: DEFAULT_INVIDIOUS_BASE }}
                      components={{
                        hl: (
                          <span
                            style={{ color: "var(--text)", fontWeight: 600 }}
                          />
                        ),
                        code: <code style={{ fontSize: 12 }} />,
                      }}
                    />
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: 12,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <input
                      className="apikey-input"
                      style={{ flex: 1, minWidth: 260, marginBottom: 0 }}
                      placeholder={DEFAULT_INVIDIOUS_BASE}
                      value={invidiousBase}
                      onChange={(e) => {
                        setInvidiousBase(e.target.value);
                        setInvidiousStatus(null);
                      }}
                    />
                    <button
                      className="btn btn-ghost"
                      disabled={invidiousChecking}
                      onClick={() => checkInvidious(invidiousBase)}
                      style={{ opacity: invidiousChecking ? 0.5 : 1 }}
                    >
                      {invidiousChecking
                        ? t("settings.playback.checking")
                        : t("settings.playback.check")}
                    </button>
                  </div>

                  {invidiousStatus && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        marginTop: 12,
                      }}
                    >
                      <div
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: "50%",
                          flexShrink: 0,
                          background: invidiousStatus.ok
                            ? "#48c774"
                            : "#ff3860",
                          boxShadow: invidiousStatus.ok
                            ? "0 0 6px rgba(72,199,116,0.6)"
                            : "0 0 6px rgba(255,56,96,0.6)",
                        }}
                      />
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: 500,
                          color: invidiousStatus.ok ? "#48c774" : "#ff3860",
                        }}
                      >
                        {invidiousStatus.msg}
                      </span>
                    </div>
                  )}
                </div>
              </Pane>
              <Pane scope="all" cat="subtitles" view={view}>
                <SubtitleSettingsSection scope="device" />
              </Pane>
              <Pane scope="all" cat="appearance" view={view}>
                <AppearanceSection />
              </Pane>
              <Pane scope="all" cat="controller" view={view}>
                <ControllerSection />
              </Pane>
              <Pane scope="all" cat="language" view={view}>
                <UiLanguageSection />
              </Pane>
              <Pane scope="all" cat="notifications" view={view}>
                <NotificationsSection scope="device" />
              </Pane>
              <Pane scope="all" cat="downloads" view={view}>
                {isElectron && (
                  <div style={{ marginBottom: 40 }}>
                    <div className="settings-section-title">
                      {t("settings.downloads.setupTitle")}
                    </div>
                    <DownloadsSetup autosave />
                  </div>
                )}
                <Divider />
                <div className="settings-card settings-card--rows">
                  <div style={{ padding: "22px 24px" }}>
                    <CleanRow
                      title={t("settings.storage.installTitle")}
                      description={t("settings.storage.installDesc")}
                      buttonLabel={t("settings.storage.openFolder")}
                      onAction={async () => {
                        const p = await window.electron?.getInstallPath?.();
                        if (p) window.electron.openPath(p);
                      }}
                    />
                  </div>
                  <div style={{ height: 1, background: "var(--border)" }} />
                  <div style={{ padding: "22px 24px" }}>
                    <CleanRow
                      title={t("settings.storage.clearCacheTitle")}
                      description={t("settings.storage.clearCacheDesc")}
                      buttonLabel={t("settings.storage.clearCacheBtn")}
                      onAction={handleClearCache}
                      sizeLabel={formatBytes(sizes.cache)}
                    />
                  </div>
                  <div style={{ height: 1, background: "var(--border)" }} />
                  <div style={{ padding: "22px 24px" }}>
                    <CleanRow
                      title={t("settings.storage.deleteTitle")}
                      description={t("settings.storage.deleteDesc")}
                      buttonLabel={t("settings.storage.deleteAll")}
                      onAction={() =>
                        new Promise((resolve) => {
                          setShowDeleteDlConfirm(true);
                          window.__deleteDlConfirmResolve = resolve;
                        })
                      }
                      sizeLabel={formatBytes(sizes.downloads)}
                      danger
                    />
                  </div>
                </div>
              </Pane>
              <Pane scope="all" cat="sources" view={view}>
                <div style={{ marginBottom: 40 }}>
                  <div className="settings-section-title">
                    {t("settings.general.tmdbTitle")}
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: "var(--text3)",
                      marginBottom: 16,
                      lineHeight: 1.6,
                    }}
                  >
                    {t("settings.general.tmdbDesc")}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: 12,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <code
                      style={{
                        fontSize: 13,
                        color: "var(--text2)",
                        background: "var(--surface2)",
                        padding: "6px 14px",
                        borderRadius: 6,
                        border: "1px solid var(--border)",
                      }}
                    >
                      {apiKey
                        ? apiKey.slice(0, 8) + "••••••••••••••••"
                        : t("settings.general.notSet")}
                    </code>
                    <button className="btn btn-ghost" onClick={onChangeApiKey}>
                      {t("settings.general.changeToken")}
                    </button>
                  </div>
                </div>
                <Divider />
                <DiscordRpcSection />
              </Pane>
              <Pane scope="all" cat="backup" view={view}>
                <BackupRestoreSection />
              </Pane>
              <Pane scope="all" cat="about" view={view}>
                <VersionSection />
                <Divider />
                <div className="settings-card settings-card--rows">
                  <div
                    style={{
                      padding: "22px 24px",
                      background: "rgba(229,9,20,0.03)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        justifyContent: "space-between",
                        gap: 24,
                      }}
                    >
                      <div style={{ flex: 1 }}>
                        <div
                          style={{
                            fontSize: 15,
                            fontWeight: 600,
                            color: "var(--text)",
                            marginBottom: 4,
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          {t("settings.storage.resetApp")}
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              letterSpacing: 1,
                              color: "var(--red)",
                              background: "rgba(229,9,20,0.12)",
                              border: "1px solid rgba(229,9,20,0.25)",
                              padding: "2px 7px",
                              borderRadius: 4,
                              textTransform: "uppercase",
                            }}
                          >
                            {t("settings.storage.irreversible")}
                          </span>
                        </div>
                        <div
                          style={{
                            fontSize: 13,
                            color: "var(--text3)",
                            lineHeight: 1.6,
                          }}
                        >
                          {t("settings.storage.resetDesc")}
                        </div>
                      </div>
                      <div style={{ flexShrink: 0, paddingTop: 2 }}>
                        <button
                          className="btn"
                          onClick={() => setShowResetConfirm(true)}
                          onMouseEnter={() => setResetHovered(true)}
                          onMouseLeave={() => setResetHovered(false)}
                          style={{
                            color: resetHovered ? "#fff" : "var(--red)",
                            background: resetHovered
                              ? "rgba(229,9,20,0.85)"
                              : "rgba(229,9,20,0.08)",
                            border: resetHovered
                              ? "1px solid transparent"
                              : "1px solid rgba(229,9,20,0.3)",
                            transition: "all 0.2s",
                          }}
                        >
                          {t("settings.storage.resetApp")}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </Pane>
            </GeneralSettingsGroup>
          </div>
        </div>
      </div>
    </>
  );
}
