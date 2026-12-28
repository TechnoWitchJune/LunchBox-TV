// Live TV, interim (Phase 3 WP6): FMHY's Live TV sites from the registry,
// each opened in the SiteViewer, ranked as FMHY ranks them (🌟, ⭐, then
// page order). Phase 4.5 replaces this with channels played in our own
// player (design §15.2); the other catalogue sections were dropped.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { siteHost } from "../utils/tier5";

const HEADING = "video/live-tv";

const isSite = (e) => e.kind === 0 && /^https?:\/\//i.test(e.url || "");

export default function CatalogPage({ onOpenSite }) {
  const { t } = useTranslation();
  const [entries, setEntries] = useState(null);
  const [status, setStatus] = useState(null);
  const [syncing, setSyncing] = useState(false);

  const loadStatus = () =>
    window.electron?.registry
      ?.status()
      .then(setStatus)
      .catch(() => setStatus(null));
  useEffect(() => {
    loadStatus();
  }, []);

  useEffect(() => {
    let live = true;
    setEntries(null);
    window.electron?.registry
      ?.entries(HEADING)
      .then((rows) => live && setEntries((rows || []).filter(isSite)))
      .catch(() => live && setEntries([]));
    return () => {
      live = false;
    };
  }, [status?.entries]);

  const syncNow = async () => {
    setSyncing(true);
    try {
      await window.electron?.registry?.syncNow();
    } catch {}
    setSyncing(false);
    loadStatus();
  };

  let body;
  if (entries === null) {
    body = <div className="catalog-empty">{t("app.loading")}</div>;
  } else if (!entries.length) {
    body = (
      <div className="catalog-empty" data-catalog-empty>
        <span>
          {status?.entries ? t("catalog.emptyTab") : t("catalog.notSynced")}
        </span>
        {!status?.entries && (
          <button
            type="button"
            className="btn btn-secondary"
            data-catalog-sync
            disabled={syncing}
            onClick={syncNow}
          >
            {syncing ? t("catalog.syncing") : t("catalog.syncNow")}
          </button>
        )}
      </div>
    );
  } else {
    body = (
      <div className="catalog-grid" data-catalog-grid>
        {entries.map((e) => (
          <button
            key={e.id}
            type="button"
            className="catalog-card"
            data-catalog-entry={e.id}
            onClick={() => onOpenSite?.({ url: e.url, name: e.name })}
          >
            <span className="catalog-card__name">
              {e.tier === 2 ? "🌟 " : e.tier === 1 ? "⭐ " : ""}
              {e.name}
            </span>
            <span className="catalog-card__host">{siteHost(e.url)}</span>
            {e.description && (
              <span className="catalog-card__desc">{e.description}</span>
            )}
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="fade-in library-page catalog-page">
      <div className="library-header">
        <div className="library-title">{t("catalog.title")}</div>
      </div>
      <div className="catalog-note">{t("catalog.note")}</div>
      <div className="library-panel">{body}</div>
    </div>
  );
}
