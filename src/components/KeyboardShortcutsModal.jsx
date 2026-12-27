// Keyboard Shortcuts reference modal
import { useTranslation, Trans } from "react-i18next";
import { useDialog } from "../utils/useDialog";
import brand from "../brand.json";

export default function KeyboardShortcutsModal({ onClose }) {
  const dialogRef = useDialog(onClose);
  const { t } = useTranslation();
  const shortcuts = [
    { keys: ["Ctrl", "F"], desc: t("shortcuts.openSearch") },
    { keys: ["Ctrl", "K"], desc: t("shortcuts.searchOnPage") },
    { keys: ["Esc"], desc: t("shortcuts.closeSearch") },
    { keys: ["Ctrl", "Z"], desc: t("shortcuts.navigateBack") },
    { keys: ["Ctrl", "R"], desc: t("shortcuts.reloadApp") },
    { keys: ["F11"], desc: t("shortcuts.fullscreen") },
    { keys: ["Shift", "F10"], desc: t("shortcuts.quickActions") },
    { keys: ["?"], desc: t("shortcuts.showOverview") },
  ];

  return (
    <div
      ref={dialogRef}
      className="shortcuts-modal"
      role="dialog"
      aria-label={t("shortcuts.title")}
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 5000,
        background: "rgba(0,0,0,0.72)",
        backdropFilter: "blur(0.5rem)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "0.875rem",
          minWidth: "23.75rem",
          maxWidth: "30rem",
          width: "90%",
          // Fixed height cap
          maxHeight: "85vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 1.5rem 4rem rgba(0,0,0,0.6)",
          overflow: "hidden",
        }}
      >
        {/* Header (fixed, does not scroll) */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexShrink: 0,
            padding: "1.75rem 2.5rem 1.25rem",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <div
            style={{
              fontFamily: "var(--font-display)",
              fontSize: "1.375rem",
              letterSpacing: 1,
              color: "var(--text)",
            }}
          >
            {t("shortcuts.title")}
          </div>
          <button
            onClick={onClose}
            data-gamepad-close
            aria-label={t("actions.close")}
            style={{
              background: "transparent",
              border: "1px solid var(--border)",
              borderRadius: "0.375rem",
              color: "var(--text3)",
              cursor: "pointer",
              fontSize: "1.125rem",
              lineHeight: 1,
              width: "1.75rem",
              height: "1.75rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            ×
          </button>
        </div>

        {/* Scrollable body */}
        <div
          style={{
            overflowY: "auto",
            minHeight: 0,
            padding: "1.5rem 2.5rem 2rem",
          }}
        >
          {/* Shortcut rows */}
          <div
            style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}
          >
            {shortcuts.map(({ keys, desc }, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "1rem",
                  padding: "0.625rem 0.875rem",
                  background: "var(--surface2)",
                  border: "1px solid var(--border)",
                  borderRadius: "0.5rem",
                }}
              >
                <span style={{ fontSize: "0.875rem", color: "var(--text2)" }}>
                  {desc}
                </span>
                <div
                  style={{ display: "flex", gap: "0.375rem", flexShrink: 0 }}
                >
                  {keys.map((k, j) => (
                    <kbd
                      key={j}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: "0.1875rem 0.5625rem",
                        background: "var(--surface)",
                        border: "1px solid var(--border)",
                        borderBottom: "0.125rem solid rgba(255,255,255,0.12)",
                        borderRadius: "0.3125rem",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        color: "var(--text)",
                        fontFamily: "monospace",
                        minWidth: "1.75rem",
                      }}
                    >
                      {k}
                    </kbd>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Controller support */}
          <div
            style={{
              marginTop: "1.5rem",
              marginBottom: "0.25rem",
              fontSize: "0.8125rem",
              fontWeight: 600,
              letterSpacing: 0.5,
              color: "var(--text3)",
              textTransform: "uppercase",
            }}
          >
            {t("shortcuts.controller")}
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "0.75rem",
              marginTop: "0.75rem",
            }}
          >
            {[
              { keys: ["D-Pad"], desc: t("shortcuts.navigateMenus") },
              { keys: ["A"], desc: t("shortcuts.selectConfirm") },
              { keys: ["B"], desc: t("shortcuts.backClose") },
              { keys: ["Start"], desc: t("shortcuts.openSearch") },
              {
                keys: ["A / D-Pad / LB / RB"],
                desc: t("shortcuts.inPlayer"),
              },
            ].map(({ keys, desc }, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "1rem",
                  padding: "0.625rem 0.875rem",
                  background: "var(--surface2)",
                  border: "1px solid var(--border)",
                  borderRadius: "0.5rem",
                }}
              >
                <span style={{ fontSize: "0.875rem", color: "var(--text2)" }}>
                  {desc}
                </span>
                <div
                  style={{ display: "flex", gap: "0.375rem", flexShrink: 0 }}
                >
                  {keys.map((k, j) => (
                    <kbd
                      key={j}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: "0.1875rem 0.5625rem",
                        background: "var(--surface)",
                        border: "1px solid var(--border)",
                        borderBottom: "0.125rem solid rgba(255,255,255,0.12)",
                        borderRadius: "0.3125rem",
                        fontSize: "0.75rem",
                        fontWeight: 600,
                        color: "var(--text)",
                        fontFamily: "monospace",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {k}
                    </kbd>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* GitHub support link */}
          <div
            style={{
              marginTop: "1.25rem",
              padding: "0.875rem 1rem",
              background: "var(--surface2)",
              border: "1px solid var(--border)",
              borderRadius: "0.5rem",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "0.75rem",
            }}
          >
            <div>
              <div
                style={{
                  fontSize: "0.8125rem",
                  fontWeight: 600,
                  color: "var(--text)",
                  marginBottom: "0.125rem",
                }}
              >
                {t("shortcuts.needHelp")}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text3)" }}>
                {t("shortcuts.openIssue")}
              </div>
            </div>
            <a
              href={brand.repoUrl}
              onClick={(e) => {
                e.preventDefault();
                window.electron?.openExternal(brand.repoUrl);
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.375rem",
                padding: "0.4375rem 0.875rem",
                background: "var(--surface)",
                border: "1px solid var(--border)",
                borderRadius: "0.4375rem",
                fontSize: "0.8125rem",
                fontWeight: 600,
                color: "var(--text)",
                textDecoration: "none",
                flexShrink: 0,
                cursor: "pointer",
              }}
            >
              <svg
                width="0.875rem"
                height="0.875rem"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M12 0C5.37 0 0 5.37 0 12c0 5.3 3.44 9.8 8.2 11.39.6.11.82-.26.82-.58v-2.03c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.09-.75.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.8 1.3 3.49 1 .11-.78.42-1.3.76-1.6-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.12-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 3-.4c1.02.005 2.04.14 3 .4 2.28-1.55 3.29-1.23 3.29-1.23.66 1.66.25 2.88.12 3.18.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.22.7.83.58C20.57 21.8 24 17.3 24 12c0-6.63-5.37-12-12-12z" />
              </svg>
              GitHub ↗
            </a>
          </div>

          <div
            style={{
              marginTop: "0.75rem",
              fontSize: "0.75rem",
              color: "var(--text3)",
              textAlign: "center",
            }}
          >
            <Trans
              i18nKey="shortcuts.pressToClose"
              components={{
                kbd: (
                  <kbd
                    style={{
                      fontSize: "0.6875rem",
                      padding: "1px 0.3125rem",
                      background: "var(--surface2)",
                      border: "1px solid var(--border)",
                      borderRadius: "0.1875rem",
                    }}
                  />
                ),
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
