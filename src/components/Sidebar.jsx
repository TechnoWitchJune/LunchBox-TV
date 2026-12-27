import { useTranslation } from "react-i18next";
import { useSeasonalEvent } from "../components/seasonalEvents.jsx";
import { pressable } from "../utils/pressable";
import {
  AppLogo,
  HomeIcon,
  LibraryIcon,
  DownloadsQueueIcon,
  BackIcon,
  SettingsIcon,
  PowerIcon,
} from "./Icons";
import brand from "../brand.json";

/**
 * Left rail (§17.5 WP3): Back, Home, Library, Downloads, Settings (a
 * shortcut; also in the profile menu); at the bottom, Power (exit, sleep, restart,
 * shut down — the PowerMenu). Icons when collapsed; labels show
 * when the rail is hovered or focused.
 */
export default function Sidebar({
  page,
  onNavigate,
  activeDownloads,
  canGoBack,
  onBack,
  onPower,
}) {
  const { t } = useTranslation();
  const seasonalEvent = useSeasonalEvent();

  return (
    <nav
      className="sidebar"
      aria-label={t("rail.label")}
      data-focus-row="rail"
      data-focus-axis="y"
      data-focus-noinitial
    >
      {/* The mark; the wordmark appears beside it when the rail expands. */}
      <div
        className="sidebar-brand"
        {...pressable(() => onNavigate("home"))}
        title={brand.name}
        aria-label={brand.name}
        data-rail="brand"
      >
        <div className="sidebar-logo" style={{ position: "relative" }}>
          <AppLogo decorative />
          {seasonalEvent && seasonalEvent.render()}
        </div>
        <span className="sidebar-wordmark" aria-hidden="true">
          {brand.wordmark}
        </span>
      </div>

      {/* Always there so the rail doesn't shift; greyed out and disabled
          when there's nothing to go back to. */}
      <SideBtn
        onClick={onBack}
        icon={<BackIcon />}
        label={t("rail.back")}
        hint="Ctrl+Z"
        dataId="back"
        disabled={!canGoBack}
      />
      <SideBtn
        active={page === "home" || page === "row"}
        onClick={() => onNavigate("home")}
        icon={<HomeIcon />}
        label={t("rail.home")}
        dataId="home"
      />
      <SideBtn
        active={page === "history" || page === "playlist"}
        onClick={() => onNavigate("history")}
        icon={<LibraryIcon />}
        label={t("rail.library")}
        dataId="library"
      />
      <SideBtn
        active={page === "downloads"}
        onClick={() => onNavigate("downloads")}
        icon={<DownloadsQueueIcon />}
        label={t("rail.downloads")}
        dataId="downloads"
        badge={activeDownloads > 0 ? activeDownloads : null}
      />
      <SideBtn
        active={page === "settings"}
        onClick={() => onNavigate("settings")}
        icon={<SettingsIcon />}
        label={t("rail.settings")}
        dataId="settings"
      />

      <div className="sidebar-end">
        <SideBtn
          onClick={(e) => onPower?.(e.currentTarget)}
          icon={<PowerIcon />}
          label={t("rail.power")}
          dataId="power"
        />
      </div>
    </nav>
  );
}

function SideBtn({
  active,
  onClick,
  icon,
  label,
  hint,
  badge,
  dataId,
  disabled = false,
}) {
  return (
    <button
      className={`sidebar-btn ${active ? "active" : ""}`}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      data-focus-default={active || undefined}
      data-rail={dataId}
      disabled={disabled}
      title={hint ? `${label} (${hint})` : label}
    >
      <span className="sidebar-btn-icon">{icon}</span>
      <span className="sidebar-btn-label">{label}</span>
      {badge && <span className="sidebar-badge">{badge}</span>}
    </button>
  );
}
