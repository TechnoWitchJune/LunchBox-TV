import { useTranslation } from "react-i18next";
import { SearchIcon } from "../Icons";
import Avatar from "../profiles/Avatar";
import Clock from "./Clock";
import { useSession } from "../../store/session";
import brand from "../../brand.json";

/**
 * Thin top bar on every page (§17.5 WP3), right-aligned:
 * [ LunchBox TV ] [ search launcher ] [ clock ] [ avatar → profile menu ].
 * The search box is a launcher for the search pop-up until Phase 2 adds an
 * on-screen keyboard; typing into it opens the pop-up with what was typed.
 */
export default function TopBar({ onSearch, onProfileMenu }) {
  const { t } = useTranslation();
  const profile = useSession((s) => s.profile);
  return (
    <div
      className="topbar"
      role="banner"
      data-focus-noinitial
      data-focus-fallback
    >
      {/* Sits level with the rail's logo, so logo + title read as one mark. */}
      <div className="topbar-title" aria-hidden="true">
        {brand.name}
      </div>
      <button
        type="button"
        className="topbar-search"
        onClick={() => onSearch("")}
        onKeyDown={(e) => {
          if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            onSearch(e.key);
          }
        }}
        aria-label={t("topbar.search")}
      >
        <SearchIcon />
        <span className="topbar-search-text">{t("topbar.search")}</span>
      </button>
      <Clock />
      {profile && (
        <button
          type="button"
          className="topbar-avatar"
          aria-haspopup="menu"
          aria-label={t("topbar.profileMenu", { name: profile.name })}
          title={t("topbar.profileMenu", { name: profile.name })}
          onClick={(e) => onProfileMenu(e.currentTarget)}
        >
          <Avatar profile={profile} size={32} />
        </button>
      )}
    </div>
  );
}
