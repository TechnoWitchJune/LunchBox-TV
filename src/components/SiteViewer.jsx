// A website from the FMHY catalog (Live TV, archives…), full screen in the
// player's session: the same ad blocking, unsafe-site block, off-site
// navigation guard and popup denial as the player (Phase 3 WP6). Driven
// with the pad cursor (SitePadCursor); B, Escape or "Leave site" closes it.

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSession, playerPartitionFor } from "../store/session";
import { storage, STORAGE_KEYS } from "../utils/storage";
import { setPlayerGamepadActive } from "../utils/gamepadPlayerState";
import { siteHost } from "../utils/tier5";
import SitePadCursor from "./player/SitePadCursor";

export default function SiteViewer({ site, onClose }) {
  const { t } = useTranslation();
  const webviewRef = useRef(null);
  const partition = playerPartitionFor(useSession((st) => st.activeProfileId));
  const [blocked, setBlocked] = useState(null);
  const gamepad = storage.get(STORAGE_KEYS.GAMEPAD_ENABLED) !== false;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // The pad drives the cursor, not the app's menus, while a site is open.
  useEffect(() => {
    setPlayerGamepadActive(true);
    return () => setPlayerGamepadActive(false);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current?.();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    const h = window.electron?.onPlayerUnsafeBlocked?.((d) => {
      if (d?.mainFrame) setBlocked(d);
    });
    return () => h && window.electron.offPlayerUnsafeBlocked(h);
  }, []);

  const host = siteHost(site.url);
  return (
    <div className="site-viewer" data-site-viewer={host}>
      <div className="player-site-bar" data-site-mode={host}>
        <span>{t("player.sites.on", { site: site.name || host })}</span>
        <span className="player-site-bar__keys">{t("player.sites.keys")}</span>
        <button
          type="button"
          className="player-overlay-btn"
          data-site-exit
          onClick={onClose}
        >
          {t("player.sites.exit")}
        </button>
      </div>
      <webview
        ref={webviewRef}
        className="site-viewer__webview"
        src={site.url}
        partition={partition}
        allowpopups="false"
      />
      {blocked && (
        <div className="site-viewer__blocked" role="alert">
          <span>{t("player.unsafe.title", { site: blocked.domain })}</span>
          {blocked.reason && (
            <span className="site-viewer__reason">
              {t("player.unsafe.reason", { reason: blocked.reason })}
            </span>
          )}
        </div>
      )}
      {gamepad && <SitePadCursor webviewRef={webviewRef} onExit={onClose} />}
    </div>
  );
}
