import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import BrandLockup from "./brand/BrandLockup";

// Only rendered on Windows (platform === 'win32')
// Provides minimize / maximize / close buttons and a draggable title area.
export default function WindowTitlebar() {
  const { t } = useTranslation();
  const [maximized, setMaximized] = useState(false);

  // Defined outside useEffect so toggleMaximize can also call it.
  // Syncs both React state and the html[data-maximized] attribute together.
  const apply = (v) => {
    setMaximized(v);
    if (v) {
      document.documentElement.setAttribute("data-maximized", "1");
    } else {
      document.documentElement.removeAttribute("data-maximized");
    }
  };

  useEffect(() => {
    if (!window.electron) return;

    window.electron.windowIsMaximized?.().then(apply);
    const handler = window.electron.onWindowMaximize?.(apply);

    return () => {
      window.electron.offWindowMaximize?.(handler);
      document.documentElement.removeAttribute("data-maximized");
    };
  }, []);

  const minimize = () => window.electron?.windowMinimize();
  const toggleMaximize = () => window.electron?.windowToggleMaximize();
  const close = () => window.electron?.windowClose();

  return (
    <div
      className="window-titlebar"
      // Window chrome is for the mouse: the controller ring stays in the app
      // (feedback.md: windowed, it jumped past the avatar to these buttons).
      data-gamepad-ignore
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        height: "2rem",
        zIndex: 10000,
        background: "var(--bg)",
        borderBottom: "1px solid var(--border)",
        display: "flex",
        alignItems: "center",
        userSelect: "none",
        // WebkitAppRegion makes the bar draggable in Electron
        WebkitAppRegion: "drag",
      }}
    >
      {/* App name / logo */}
      <div
        style={{
          paddingLeft: "0.75rem", // sit over the sidebar
          color: "var(--text3)",
          flexGrow: 1,
          overflow: "hidden",
          display: "flex",
          alignItems: "center",
        }}
      >
        <BrandLockup size="sm" className="titlebar-brand" />
      </div>

      {/* Window control buttons, NOT draggable */}
      <div
        style={{
          display: "flex",
          height: "100%",
          WebkitAppRegion: "no-drag",
        }}
      >
        {/* Minimize */}
        <TitlebarBtn
          onClick={minimize}
          hoverBg="color-mix(in srgb, var(--text) 10%, transparent)"
          title={t("titlebar.minimize")}
        >
          <svg width="0.625rem" height="1" viewBox="0 0 10 1" fill="none">
            <rect width="10" height="1" fill="currentColor" />
          </svg>
        </TitlebarBtn>

        {/* Maximize / Restore */}
        <TitlebarBtn
          onClick={toggleMaximize}
          hoverBg="color-mix(in srgb, var(--text) 10%, transparent)"
          title={maximized ? t("titlebar.restore") : t("titlebar.maximize")}
        >
          {maximized ? (
            // Restore icon (two overlapping squares)
            <svg
              width="0.625rem"
              height="0.625rem"
              viewBox="0 0 10 10"
              fill="none"
            >
              <rect
                x="2"
                y="0"
                width="8"
                height="8"
                rx="0.5"
                stroke="currentColor"
                strokeWidth="1"
                fill="none"
              />
              <rect
                x="0"
                y="2"
                width="8"
                height="8"
                rx="0.5"
                stroke="currentColor"
                strokeWidth="1"
                fill="none"
                style={{ fill: "var(--bg)" }}
              />
            </svg>
          ) : (
            // Maximize icon (square)
            <svg
              width="0.625rem"
              height="0.625rem"
              viewBox="0 0 10 10"
              fill="none"
            >
              <rect
                x="0.5"
                y="0.5"
                width="9"
                height="9"
                rx="0.5"
                stroke="currentColor"
                strokeWidth="1"
                fill="none"
              />
            </svg>
          )}
        </TitlebarBtn>

        {/* Close */}
        <TitlebarBtn
          onClick={close}
          hoverBg="rgba(229,9,20,0.85)"
          title={t("titlebar.close")}
        >
          <svg
            width="0.625rem"
            height="0.625rem"
            viewBox="0 0 10 10"
            fill="none"
          >
            <line
              x1="0"
              y1="0"
              x2="10"
              y2="10"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <line
              x1="10"
              y1="0"
              x2="0"
              y2="10"
              stroke="currentColor"
              strokeWidth="1.2"
            />
          </svg>
        </TitlebarBtn>
      </div>
    </div>
  );
}

function TitlebarBtn({ children, onClick, hoverBg, title }) {
  const [hovered, setHovered] = useState(false);
  return (
    <button
      type="button"
      tabIndex={-1}
      onClick={onClick}
      title={title}
      aria-label={title}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        width: "2.875rem",
        height: "100%",
        background: hovered ? hoverBg : "transparent",
        border: "none",
        cursor: "default",
        color: hovered ? "var(--text)" : "var(--text3)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        transition: "background 0.15s, color 0.15s",
        flexShrink: 0,
      }}
    >
      {children}
    </button>
  );
}
