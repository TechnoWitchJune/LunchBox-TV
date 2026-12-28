// Catalog (design §6.5 "Catalog", Phase 3 WP6): what TMDB can't reach,
// from the FMHY registry: Live TV, Live Sports, Sports Replays, Film
// Archives, Classics / Public Domain. Each entry opens its site in the
// SiteViewer. Sites are FMHY's picks, ranked as FMHY ranks them (🌟, ⭐,
// then page order); FMHY's notes for a section show above it.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { siteHost } from "../utils/tier5";

export const CATALOG_TABS = [
  { id: "liveTv", heading: "video/live-tv" },
  { id: "liveSports", heading: "video/live-sports" },
  { id: "sportsReplays", heading: "video/sports-replays" },
  { id: "archives", heading: "video/film-archives" },
  { id: "classics", heading: "video/classics-public-domain" },
];

const isSite = (e) => e.kind === 0 && /^https?:\/\//i.test(e.url || "");

export default function CatalogPage({ onOpenSite }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState(CATALOG_TABS[0].id);
  const [entries, setEntries] = useState(null);
  const [status, setStatus] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const heading = CATALOG_TABS.find((x) => x.id === tab).heading;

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
      ?.entries(heading)
      .then((rows) => live && setEntries((rows || []).filter(isSite)))
      .catch(() => live && setEntries([]));
    return () => {
      live = false;
    };
  }, [heading, status?.entries]);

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
      <div
        className="library-tabs"
        data-tab-bar
        role="tablist"
        aria-label={t("catalog.title")}
      >
        {CATALOG_TABS.map(({ id }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`library-tab${tab === id ? " active" : ""}`}
            data-tab={id}
            onClick={() => setTab(id)}
          >
            {t(`catalog.tabs.${id}`)}
          </button>
        ))}
        <span className="library-tabs-hint">{t("library.tabsHint")}</span>
      </div>
      <div className="catalog-note">{t("catalog.note")}</div>
      <div className="library-panel" role="tabpanel" data-panel={tab}>
        {body}
      </div>
    </div>
  );
}
