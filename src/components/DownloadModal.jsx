import { useState, useEffect, useCallback } from "react";
import { rem } from "../utils/rem";
import { pressable } from "../utils/pressable";
import { useDialog } from "../utils/useDialog";
import DownloadsSetup from "./downloads/DownloadsSetup";
import { useTranslation, Trans } from "react-i18next";
import { CloseIcon, DownloadIcon, SettingsIcon, SubtitlesIcon } from "./Icons";
import {
  storage,
  STORAGE_KEYS,
  secureStorage,
  isElectron,
} from "../utils/storage";
import {
  SUBTITLE_LANGUAGES,
  LANG_LABEL,
  sourceBadgeStyle,
  sourceBadgeLabel,
} from "../utils/subtitles";

// ── Subtitle Browser (standalone component to avoid re-mount on parent re-render) ──
export function SubtitleBrowser({
  tmdbId,
  mediaType,
  season,
  episode,
  subdlApiKey,
  wyzieApiKey,
  selectedSubs,
  setSelectedSubs,
  onClose,
  defaultLang,
}) {
  const dialogRef = useDialog(onClose);
  const { t, i18n } = useTranslation();
  const [langFilter, setLangFilter] = useState(defaultLang);
  const [browseResults, setBrowseResults] = useState(null);
  const [browsing, setBrowsing] = useState(false);
  const [browseError, setBrowseError] = useState(null);

  const doSearch = async (lang) => {
    setBrowsing(true);
    setBrowseError(null);
    try {
      const res = await window.electron.searchSubtitles({
        tmdbId,
        mediaType,
        season,
        episode,
        languages: lang || "",
        subdlApiKey,
        wyzieApiKey,
      });
      if (!res.ok) {
        const errMsg = res.error || t("downloadModal.searchFailed");
        const is403 =
          errMsg.includes("403") ||
          errMsg.toLowerCase().includes("cannot consume");
        setBrowseError(is403 ? t("downloadModal.apiError403") : errMsg);
        setBrowseResults([]);
      } else setBrowseResults(res.results);
    } catch (e) {
      setBrowseError(e.message);
      setBrowseResults([]);
    } finally {
      setBrowsing(false);
    }
  };

  useEffect(() => {
    doSearch(langFilter);
  }, []);

  return (
    <div
      ref={dialogRef}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 999999,
        background: "rgba(0,0,0,0.75)",
        backdropFilter: "blur(0.375rem)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      onClick={() => onClose()}
    >
      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "0.75rem",
          width: "36.25rem",
          maxWidth: "95vw",
          maxHeight: "80vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 1.5rem 4rem rgba(0,0,0,0.6)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "1rem 1.25rem",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <span
            style={{
              fontWeight: 600,
              fontSize: "0.9375rem",
              display: "flex",
              alignItems: "center",
              gap: "0.375rem",
            }}
          >
            <SubtitlesIcon size={14} />{" "}
            {selectedSubs.length > 0
              ? t("downloadModal.browser.titleSelected", {
                  count: selectedSubs.length,
                })
              : t("downloadModal.browser.title")}
          </span>
          <button className="icon-btn" onClick={() => onClose()}>
            <CloseIcon />
          </button>
        </div>

        <div
          style={{
            padding: "0.625rem 1rem",
            borderBottom: "1px solid var(--border)",
            display: "flex",
            gap: "0.5rem",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <span style={{ fontSize: "0.75rem", color: "var(--text3)" }}>
            {t("downloadModal.browser.language")}
          </span>
          <select
            value={langFilter}
            onChange={(e) => {
              setLangFilter(e.target.value);
              doSearch(e.target.value);
            }}
            style={{
              background: "var(--surface2)",
              border: "1px solid var(--border)",
              borderRadius: "0.375rem",
              color: "var(--text)",
              padding: "0.3125rem 0.625rem",
              fontSize: "0.75rem",
              cursor: "pointer",
            }}
          >
            <option value="">{t("downloadModal.browser.allLanguages")}</option>
            {SUBTITLE_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div style={{ overflowY: "auto", flex: 1, padding: "0.25rem 0" }}>
          {browsing && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "0.625rem",
                padding: "1.5rem",
                color: "var(--text3)",
                fontSize: "0.8125rem",
              }}
            >
              <div
                className="spinner"
                style={{ width: "1rem", height: "1rem", borderWidth: 2 }}
              />{" "}
              {t("downloadModal.searching")}
            </div>
          )}
          {browseError && (
            <div
              style={{
                padding: "1rem 1.25rem",
                color: "var(--accent)",
                fontSize: "0.8125rem",
              }}
            >
              ⚠ {browseError}
            </div>
          )}
          {!browsing && browseResults?.length === 0 && (
            <div
              style={{
                padding: "1.25rem",
                color: "var(--text3)",
                fontSize: "0.8125rem",
                textAlign: "center",
              }}
            >
              {t("downloadModal.noSubtitlesFound")}
            </div>
          )}
          {!browsing &&
            browseResults?.map((r) => {
              const isSelected = selectedSubs.some(
                (s) => s.file_id === r.file_id,
              );
              return (
                <div
                  key={r.file_id}
                  {...pressable(() => {
                    setSelectedSubs((prev) =>
                      isSelected
                        ? prev.filter((s) => s.file_id !== r.file_id)
                        : [...prev, r],
                    );
                  })}
                  style={{
                    padding: "0.5625rem 1rem",
                    cursor: "pointer",
                    borderBottom: "1px solid var(--border)",
                    background: isSelected
                      ? "color-mix(in srgb, var(--accent) 8%, transparent)"
                      : "transparent",
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "0.625rem",
                    transition: "background 0.12s",
                  }}
                  onMouseEnter={(e) => {
                    if (!isSelected)
                      e.currentTarget.style.background = "var(--surface2)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = isSelected
                      ? "color-mix(in srgb, var(--accent) 8%, transparent)"
                      : "transparent";
                  }}
                >
                  {/* Checkbox */}
                  <div
                    style={{
                      width: "1rem",
                      height: "1rem",
                      borderRadius: "0.1875rem",
                      border: `2px solid ${isSelected ? "var(--accent)" : "var(--border)"}`,
                      background: isSelected ? "var(--accent)" : "transparent",
                      flexShrink: 0,
                      marginTop: "0.125rem",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      transition: "all 0.15s",
                    }}
                  >
                    {isSelected && (
                      <span
                        style={{
                          color: "#fff",
                          fontSize: "0.625rem",
                          lineHeight: 1,
                        }}
                      >
                        ✓
                      </span>
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.3125rem",
                        marginBottom: "0.1875rem",
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "0.625rem",
                          fontWeight: 700,
                          padding: "1px 0.375rem",
                          borderRadius: "0.1875rem",
                          background: "rgba(99,202,183,0.15)",
                          color: "#63cab7",
                          border: "1px solid rgba(99,202,183,0.3)",
                          textTransform: "uppercase",
                        }}
                      >
                        {r.language}
                      </span>
                      <span style={sourceBadgeStyle(r)}>
                        {sourceBadgeLabel(r)}
                      </span>
                      {r.hearing_impaired && (
                        <span
                          style={{
                            fontSize: "0.625rem",
                            color: "var(--text3)",
                          }}
                          title={t("downloadModal.browser.hearingImpaired")}
                        >
                          ♿
                        </span>
                      )}
                      {r.ai_translated && (
                        <span
                          style={{
                            fontSize: "0.625rem",
                            color: "var(--text3)",
                          }}
                          title={t("downloadModal.browser.aiTranslated")}
                        >
                          🤖
                        </span>
                      )}
                      {r.from_trusted && (
                        <span
                          style={{ fontSize: "0.625rem", color: "#4caf50" }}
                          title={t("downloadModal.browser.trusted")}
                        >
                          ✓
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: "0.8125rem",
                        color: "var(--text)",
                        marginBottom: "0.125rem",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {r.release ||
                        r.file_name ||
                        t("downloadModal.subtitleFallbackName", {
                          lang: r.language.toUpperCase(),
                        })}
                    </div>
                    <div
                      style={{ fontSize: "0.6875rem", color: "var(--text3)" }}
                    >
                      {t("downloadModal.browser.uploaderDownloads", {
                        uploader: r.uploader ?? "",
                        downloads: (r.download_count || 0).toLocaleString(
                          i18n.language,
                        ),
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
        </div>

        <div
          style={{
            padding: "0.625rem 1rem",
            borderTop: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
          }}
        >
          <span style={{ fontSize: "0.6875rem", color: "var(--text3)" }}>
            {selectedSubs.length === 0
              ? t("downloadModal.browser.clickRows")
              : t("downloadModal.browser.subtitlesSelected", {
                  count: selectedSubs.length,
                })}
          </span>
          <button
            className="btn btn-primary"
            style={{ padding: "0.375rem 1.125rem", fontSize: "0.8125rem" }}
            onClick={() => onClose()}
          >
            {t("downloadModal.done")}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function DownloadModal({
  onClose,
  m3u8Url,
  subtitles = [],
  mediaName,
  downloaderFolder,
  setDownloaderFolder,
  onOpenSettings,
  onDownloadStarted,
  mediaId,
  mediaType,
  season,
  episode,
  posterPath,
  tmdbId,
}) {
  const dialogRef = useDialog(onClose);
  const { t } = useTranslation();
  const [downloadPath, setDownloadPath] = useState(
    () => storage.get("downloadPath") || "",
  );
  const [settingPath, setSettingPath] = useState(false);
  const [downloader, setDownloader] = useState(null);
  const [checking, setChecking] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState(null);
  const [externalStatus, setExternalStatus] = useState(null); // null | {ok, text}

  const [subEnabled, setSubEnabled] = useState(
    () =>
      storage.get(STORAGE_KEYS.SUBTITLE_ENABLED) !== 0 &&
      storage.get(STORAGE_KEYS.SUBTITLE_ENABLED) !== "0",
  );
  const [subdlApiKey, setSubdlApiKey] = useState("");
  const [wyzieApiKey, setWyzieApiKey] = useState(null); // null = not yet loaded

  useEffect(() => {
    let mounted = true;
    Promise.all([
      secureStorage.get(STORAGE_KEYS.SUBDL_API_KEY),
      secureStorage.get(STORAGE_KEYS.WYZIE_API_KEY),
    ]).then(([subdl, wyzie]) => {
      if (!mounted) return;
      if (subdl) setSubdlApiKey(subdl);
      const wyzieKey = wyzie || "";
      setWyzieApiKey(wyzieKey);
    });
    return () => {
      mounted = false;
    };
  }, []);
  const defaultLang = storage.get(STORAGE_KEYS.SUBTITLE_LANG) || "en";

  const [subResults, setSubResults] = useState(null);
  const [subSearching, setSubSearching] = useState(false);
  const [subSearchError, setSubSearchError] = useState(null);
  const [selectedSubs, setSelectedSubs] = useState([]);
  const [showBrowser, setShowBrowser] = useState(false);

  const canSearchOS = isElectron && !!tmdbId;

  useEffect(() => {
    if (!downloaderFolder || !isElectron) return;
    let mounted = true;
    setChecking(true);
    window.electron.checkDownloader(downloaderFolder).then((result) => {
      if (!mounted) return;
      setDownloader(result);
      setChecking(false);
    });
    return () => {
      mounted = false;
    };
  }, [downloaderFolder]);

  const searchSubtitles = useCallback(
    async (lang) => {
      if (!canSearchOS) return;
      setSubSearching(true);
      setSubSearchError(null);
      setSubResults(null);
      setSelectedSubs([]);
      try {
        const res = await window.electron.searchSubtitles({
          tmdbId,
          mediaType,
          season,
          episode,
          languages: lang,
          subdlApiKey,
          wyzieApiKey: wyzieApiKey || "",
        });
        if (!res.ok) {
          const errMsg = res.error || t("downloadModal.searchFailed");
          const is403 =
            errMsg.includes("403") ||
            errMsg.toLowerCase().includes("cannot consume");
          setSubSearchError(is403 ? t("downloadModal.apiError403") : errMsg);
          setSubResults([]);
          return;
        }
        setSubResults(res.results);
        if (res.results.length > 0) setSelectedSubs([res.results[0]]);
      } catch (e) {
        setSubSearchError(e.message);
        setSubResults([]);
      } finally {
        setSubSearching(false);
      }
    },
    [canSearchOS, tmdbId, mediaType, season, episode, subdlApiKey, wyzieApiKey],
  );

  useEffect(() => {
    if (!m3u8Url || !subEnabled || !canSearchOS) return;
    if (wyzieApiKey === null) return; // still loading
    if (!wyzieApiKey && !subdlApiKey) return;
    searchSubtitles(defaultLang);
  }, [m3u8Url, subEnabled, wyzieApiKey]);

  const pickBinaryFolder = async () => {
    const folder = await window.electron.pickFolder();
    if (folder) setDownloaderFolder(folder);
  };
  const pickDownloadFolder = async () => {
    const folder = await window.electron.pickFolder();
    if (folder) {
      setDownloadPath(folder);
      storage.set("downloadPath", folder);
      setSettingPath(false);
    }
  };

  const handleOpenExternal = async () => {
    if (!m3u8Url || !isElectron) return;
    setExternalStatus({ ok: true, text: t("downloadModal.opening") });
    try {
      // Pass found subtitles (intercepted + selected from search) to the player
      const subs = [...subtitles];
      if (subEnabled) {
        for (const sub of selectedSubs) {
          if (sub.direct_url) subs.push({ url: sub.direct_url });
        }
      }
      const res = await window.electron.openStreamExternal({
        url: m3u8Url,
        title: mediaName,
        subtitles: subs,
      });
      setExternalStatus(
        res?.ok
          ? {
              ok: true,
              text: t("downloadModal.openedIn", {
                player: res.player === "vlc" ? "VLC" : "mpv",
              }),
            }
          : {
              ok: false,
              text: res?.error || t("downloadModal.couldNotOpenExternal"),
            },
      );
    } catch (e) {
      setExternalStatus({ ok: false, text: e.message });
    }
  };

  const handleDownload = async () => {
    if (!downloader?.token || !downloadPath || !m3u8Url) return;
    setDownloadStatus("starting");

    let resolvedSubs = [...subtitles];
    if (subEnabled && selectedSubs.length > 0) {
      for (const sub of selectedSubs) {
        try {
          let url = sub.direct_url || null;
          let resolvedFileName = null;
          if (!url && sub.file_id) {
            const urlRes = await window.electron.getSubtitleUrl({
              fileId: sub.file_id,
            });
            if (urlRes.ok) {
              url = urlRes.url;
              resolvedFileName = urlRes.file_name || null;
            }
          }
          if (url) {
            resolvedSubs.push({
              url,
              lang: sub.language,
              name: resolvedFileName || sub.release || sub.file_name,
              file_id: sub.file_id || null,
            });
          }
        } catch {}
      }
    }

    const result = await window.electron.runDownload({
      token: downloader.token,
      m3u8Url,
      subtitles: resolvedSubs,
      name: mediaName,
      downloadPath,
      mediaId,
      mediaType,
      season,
      episode,
      posterPath: posterPath || null,
      tmdbId: tmdbId || mediaId || null,
    });

    if (result.ok) {
      onDownloadStarted?.({
        id: result.id,
        name: mediaName,
        m3u8Url,
        downloadPath,
        filePath: null,
        status: "downloading",
        progress: 0,
        speed: "",
        size: "",
        totalFragments: 0,
        lastMessage: t("downloadModal.starting"),
        startedAt: Date.now(),
        completedAt: null,
        mediaId,
        mediaType,
        season,
        episode,
        posterPath: posterPath || null,
        tmdbId: tmdbId || mediaId || null,
        subtitles: resolvedSubs,
        subtitlePaths: [],
      });
      setDownloadStatus("ok");
    } else {
      setDownloadStatus(result.error || t("downloadModal.failedToStart"));
    }
  };

  // ── Downloads not set up yet: the shared setup (install or locate the
  // downloader, pick a folder), then straight on to the download.
  const needsSetup =
    !downloadPath ||
    !downloaderFolder ||
    (downloader && !downloader.exists && !checking);
  if (needsSetup && !settingPath && isElectron) {
    return (
      <div ref={dialogRef} className="modal-backdrop" onClick={onClose}>
        <div className="download-modal" onClick={(e) => e.stopPropagation()}>
          <div className="download-modal-header">
            <span
              style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
            >
              <DownloadIcon /> {t("downloadsSetup.title")}
            </span>
            <button className="icon-btn" onClick={onClose} data-gamepad-close>
              <CloseIcon />
            </button>
          </div>
          <div style={{ padding: "1.5rem" }}>
            <DownloadsSetup
              doneLabel={t("downloadModal.confirm")}
              onDone={({ downloadPath: p, downloaderFolder: f }) => {
                setDownloadPath(p);
                setDownloaderFolder(f);
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  // ── Change the download path ───────────────────────────────────────────────
  if (!downloadPath || settingPath) {
    return (
      <div ref={dialogRef} className="modal-backdrop" onClick={onClose}>
        <div className="download-modal" onClick={(e) => e.stopPropagation()}>
          <div className="download-modal-header">
            <span
              style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
            >
              <DownloadIcon /> {t("downloadModal.setFolder.title")}
            </span>
            <button className="icon-btn" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
          <div style={{ padding: "1.5rem" }}>
            <div
              style={{
                fontSize: "0.875rem",
                color: "var(--text2)",
                marginBottom: "1.25rem",
                lineHeight: 1.6,
              }}
            >
              {settingPath ? (
                t("downloadModal.setFolder.chooseWhereSaved")
              ) : (
                <>
                  <span style={{ color: "var(--accent)", fontWeight: 600 }}>
                    {t("downloadModal.setFolder.noFolderSet")}
                  </span>
                  <br />
                  {t("downloadModal.setFolder.chooseWhereToSave")}
                </>
              )}
            </div>
            <div
              style={{
                display: "flex",
                gap: "0.625rem",
                alignItems: "center",
                flexWrap: "wrap",
                marginBottom: "1rem",
              }}
            >
              <input
                className="apikey-input"
                style={{ flex: 1, minWidth: "12.5rem", marginBottom: 0 }}
                placeholder="/home/you/Movies"
                value={downloadPath}
                onChange={(e) => setDownloadPath(e.target.value)}
              />
              {isElectron && (
                <button
                  className="btn btn-secondary"
                  onClick={pickDownloadFolder}
                >
                  {t("downloadModal.setFolder.browse")}
                </button>
              )}
            </div>
            <div style={{ display: "flex", gap: "0.625rem" }}>
              <button
                className="btn btn-primary"
                style={{ flex: 1, justifyContent: "center" }}
                disabled={!downloadPath.trim()}
                onClick={() => {
                  storage.set("downloadPath", downloadPath.trim());
                  setSettingPath(false);
                }}
              >
                {t("downloadModal.confirm")}
              </button>
              {settingPath && (
                <button
                  className="btn btn-ghost"
                  onClick={() => setSettingPath(false)}
                >
                  {t("downloadModal.cancel")}
                </button>
              )}
            </div>
            {onOpenSettings && (
              <div style={{ marginTop: "0.875rem", textAlign: "center" }}>
                <button
                  className="btn btn-ghost"
                  style={{ fontSize: "0.75rem", color: "var(--text3)" }}
                  onClick={() => {
                    onClose();
                    onOpenSettings("downloads");
                  }}
                >
                  <SettingsIcon /> {t("downloadModal.openSettings")}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── Main modal ─────────────────────────────────────────────────────────────
  return (
    <>
      <div ref={dialogRef} className="modal-backdrop" onClick={onClose}>
        <div className="download-modal" onClick={(e) => e.stopPropagation()}>
          <div className="download-modal-header">
            <span
              style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
            >
              <DownloadIcon /> {t("downloadModal.title")}
            </span>
            <button className="icon-btn" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>

          {!m3u8Url && (
            <div className="download-waiting">
              <div
                className="spinner"
                style={{ width: "1.5rem", height: "1.5rem", borderWidth: 2 }}
              />
              {t("downloadModal.waitingForStream")}
            </div>
          )}

          {m3u8Url && (
            <>
              <div className="download-url-block">
                <div className="download-url-label">
                  {t("downloadModal.streamUrlFound")}
                </div>
                <code className="download-url-code">{m3u8Url}</code>
              </div>

              {/* ── Open in external player ───────────────────────────────── */}
              {isElectron && (
                <div
                  style={{
                    padding: "0.75rem 1.25rem",
                    borderBottom: "1px solid var(--border)",
                    display: "flex",
                    alignItems: "center",
                    gap: "0.625rem",
                    flexWrap: "wrap",
                  }}
                >
                  <button
                    className="btn btn-secondary"
                    onClick={handleOpenExternal}
                    title={t("downloadModal.playExternalTitle")}
                  >
                    {t("downloadModal.openExternal")}
                  </button>
                  {externalStatus && (
                    <span
                      style={{
                        fontSize: "0.75rem",
                        color: externalStatus.ok
                          ? "var(--text3)"
                          : "var(--accent)",
                      }}
                    >
                      {externalStatus.text}
                    </span>
                  )}
                </div>
              )}

              {/* ── Subtitle section ──────────────────────────────────────── */}
              <div
                style={{
                  padding: "0.75rem 1.25rem",
                  borderBottom: "1px solid var(--border)",
                  background: "rgba(255,255,255,0.02)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.625rem",
                    marginBottom: subEnabled ? rem(8) : 0,
                  }}
                >
                  <span
                    style={{
                      fontSize: "0.8125rem",
                      fontWeight: 600,
                      display: "flex",
                      alignItems: "center",
                      gap: "0.375rem",
                    }}
                  >
                    <SubtitlesIcon size={14} /> {t("downloadModal.subtitles")}
                  </span>
                  <div style={{ flex: 1 }} />
                  {/* Toggle */}
                  <button
                    onClick={() => {
                      const next = !subEnabled;
                      setSubEnabled(next);
                      storage.set(STORAGE_KEYS.SUBTITLE_ENABLED, next ? 1 : 0);
                      if (next && canSearchOS) {
                        if (wyzieApiKey || subdlApiKey) {
                          if (!subResults) searchSubtitles(defaultLang);
                        }
                      }
                    }}
                    title={
                      subEnabled
                        ? t("downloadModal.disableSubtitleDownload")
                        : t("downloadModal.enableSubtitleDownload")
                    }
                    style={{
                      width: "2.25rem",
                      height: "1.25rem",
                      borderRadius: "0.625rem",
                      border: "1px solid var(--border)",
                      cursor: "pointer",
                      background: subEnabled
                        ? "var(--accent)"
                        : "var(--surface2)",
                      position: "relative",
                      transition: "background 0.2s",
                      flexShrink: 0,
                      outline: "none",
                    }}
                  >
                    <span
                      style={{
                        position: "absolute",
                        top: "0.125rem",
                        left: rem(subEnabled ? 18 : 2),
                        width: "0.875rem",
                        height: "0.875rem",
                        borderRadius: "50%",
                        background: "#fff",
                        transition: "left 0.2s",
                      }}
                    />
                  </button>
                </div>

                {subEnabled && (
                  <>
                    {!canSearchOS && (
                      <div
                        style={{ fontSize: "0.75rem", color: "var(--text3)" }}
                      >
                        {t("downloadModal.noTmdbId")}
                      </div>
                    )}
                    {canSearchOS &&
                      !wyzieApiKey &&
                      !subdlApiKey &&
                      wyzieApiKey !== null && (
                        <div
                          style={{
                            fontSize: "0.75rem",
                            color: "var(--text2)",
                            background: "var(--surface2)",
                            border: "1px solid var(--border)",
                            borderRadius: "0.5rem",
                            padding: "0.625rem 0.75rem",
                            display: "flex",
                            flexDirection: "column",
                            gap: "0.375rem",
                          }}
                        >
                          <span>
                            <span
                              style={{
                                color: "var(--accent)",
                                fontWeight: 600,
                              }}
                            >
                              {t("downloadModal.noApiKeySet")}
                            </span>{" "}
                            {t("downloadModal.addApiKeyHint")}
                          </span>
                          {onOpenSettings && (
                            <button
                              className="btn btn-ghost"
                              style={{
                                alignSelf: "flex-start",
                                padding: "0.125rem 0.5rem",
                                fontSize: "0.6875rem",
                              }}
                              onClick={() => {
                                onClose();
                                onOpenSettings("subtitles");
                              }}
                            >
                              <SettingsIcon />{" "}
                              {t("downloadModal.openSettingsSubtitles")}
                            </button>
                          )}
                        </div>
                      )}
                    {subSearching && (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.5rem",
                          fontSize: "0.75rem",
                          color: "var(--text3)",
                        }}
                      >
                        <div
                          className="spinner"
                          style={{
                            width: "0.75rem",
                            height: "0.75rem",
                            borderWidth: 1.5,
                          }}
                        />
                        {t("downloadModal.searchingFor", {
                          lang: LANG_LABEL[defaultLang] || defaultLang,
                        })}
                      </div>
                    )}
                    {subSearchError && !subSearching && (
                      <div
                        style={{
                          fontSize: "0.75rem",
                          color: "var(--accent)",
                          display: "flex",
                          gap: "0.5rem",
                          alignItems: "center",
                          flexWrap: "wrap",
                        }}
                      >
                        ⚠ {subSearchError}
                        <button
                          className="btn btn-ghost"
                          style={{
                            padding: "0.125rem 0.5rem",
                            fontSize: "0.6875rem",
                          }}
                          onClick={() => searchSubtitles(defaultLang)}
                        >
                          {t("downloadModal.retry")}
                        </button>
                        {onOpenSettings && (
                          <button
                            className="btn btn-ghost"
                            style={{
                              padding: "0.125rem 0.5rem",
                              fontSize: "0.6875rem",
                            }}
                            onClick={() => {
                              onClose();
                              onOpenSettings("subtitles");
                            }}
                          >
                            {t("downloadModal.openSettings")}
                          </button>
                        )}
                      </div>
                    )}
                    {canSearchOS &&
                      !subSearching &&
                      subResults !== null &&
                      !subSearchError && (
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "0.375rem",
                            width: "100%",
                          }}
                        >
                          {selectedSubs.length > 0 ? (
                            <>
                              {selectedSubs.map((sub) => (
                                <div
                                  key={sub.file_id}
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "0.375rem",
                                    background: "rgba(255,255,255,0.03)",
                                    border: "1px solid var(--border)",
                                    borderRadius: "0.375rem",
                                    padding: "0.25rem 0.5rem",
                                  }}
                                >
                                  <span
                                    style={{
                                      fontSize: "0.625rem",
                                      fontWeight: 700,
                                      padding: "1px 0.3125rem",
                                      borderRadius: "0.1875rem",
                                      background: "rgba(99,202,183,0.15)",
                                      color: "#63cab7",
                                      border: "1px solid rgba(99,202,183,0.3)",
                                      textTransform: "uppercase",
                                      flexShrink: 0,
                                    }}
                                  >
                                    {sub.language}
                                  </span>
                                  <span style={sourceBadgeStyle(sub)}>
                                    {sourceBadgeLabel(sub)}
                                  </span>
                                  <span
                                    style={{
                                      fontSize: "0.75rem",
                                      color: "var(--text2)",
                                      flex: 1,
                                      overflow: "hidden",
                                      textOverflow: "ellipsis",
                                      whiteSpace: "nowrap",
                                      minWidth: 0,
                                    }}
                                  >
                                    {sub.release ||
                                      sub.file_name ||
                                      t("downloadModal.subtitleFallbackName", {
                                        lang: sub.language.toUpperCase(),
                                      })}
                                  </span>
                                  <button
                                    className="btn btn-ghost"
                                    style={{
                                      padding: "1px 0.375rem",
                                      fontSize: "0.6875rem",
                                      flexShrink: 0,
                                      color: "var(--text3)",
                                    }}
                                    onClick={() =>
                                      setSelectedSubs((prev) =>
                                        prev.filter(
                                          (s) => s.file_id !== sub.file_id,
                                        ),
                                      )
                                    }
                                    title={t("downloadModal.remove")}
                                  >
                                    ✕
                                  </button>
                                </div>
                              ))}
                            </>
                          ) : (
                            <span
                              style={{
                                fontSize: "0.75rem",
                                color: "var(--text3)",
                              }}
                            >
                              {t("downloadModal.noSubtitlesFoundFor", {
                                lang: LANG_LABEL[defaultLang] || defaultLang,
                              })}
                            </span>
                          )}
                          <div
                            style={{
                              display: "flex",
                              gap: "0.5rem",
                              marginTop: "0.125rem",
                            }}
                          >
                            <button
                              className="btn btn-ghost"
                              style={{
                                padding: "0.1875rem 0.625rem",
                                fontSize: "0.6875rem",
                              }}
                              onClick={() => setShowBrowser(true)}
                            >
                              {selectedSubs.length > 0
                                ? t("downloadModal.addChange")
                                : t("downloadModal.browse")}
                            </button>
                            {selectedSubs.length > 0 && (
                              <button
                                className="btn btn-ghost"
                                style={{
                                  padding: "0.1875rem 0.5rem",
                                  fontSize: "0.6875rem",
                                  color: "var(--text3)",
                                }}
                                onClick={() => setSelectedSubs([])}
                                title={t("downloadModal.clearAll")}
                              >
                                {t("downloadModal.clearAll")}
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    {canSearchOS &&
                      !subSearching &&
                      subResults === null &&
                      !subSearchError && (
                        <div
                          style={{
                            display: "flex",
                            gap: "0.5rem",
                            alignItems: "center",
                          }}
                        >
                          <span
                            style={{
                              fontSize: "0.75rem",
                              color: "var(--text3)",
                            }}
                          >
                            {t("downloadModal.notSearchedYet")}
                          </span>
                          <button
                            className="btn btn-ghost"
                            style={{
                              padding: "0.1875rem 0.625rem",
                              fontSize: "0.6875rem",
                            }}
                            onClick={() => searchSubtitles(defaultLang)}
                          >
                            {t("downloadModal.search")}
                          </button>
                        </div>
                      )}
                    {!subdlApiKey && (
                      <div
                        style={{
                          marginTop: "0.3125rem",
                          fontSize: "0.6875rem",
                          color: "var(--text3)",
                        }}
                      >
                        {t("downloadModal.subdlKeyTip")}
                      </div>
                    )}
                  </>
                )}
              </div>

              {downloader?.exists && (
                <div className="download-ready">
                  <div className="download-found-badge">
                    {t("downloadModal.ready.found")}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      gap: "0.625rem",
                      alignItems: "center",
                      marginBottom: "0.875rem",
                    }}
                  >
                    <span
                      style={{ fontSize: "0.75rem", color: "var(--text3)" }}
                    >
                      {t("downloadModal.ready.wrongFolder")}
                    </span>
                    <button
                      className="btn btn-ghost"
                      style={{
                        padding: "0.25rem 0.625rem",
                        fontSize: "0.75rem",
                      }}
                      onClick={pickBinaryFolder}
                    >
                      {t("downloadModal.ready.change")}
                    </button>
                  </div>

                  {downloadStatus !== "ok" && (
                    <button
                      className="btn btn-primary"
                      onClick={handleDownload}
                      disabled={downloadStatus === "starting"}
                      style={{ width: "100%", justifyContent: "center" }}
                    >
                      <DownloadIcon />
                      {downloadStatus === "starting"
                        ? t("downloadModal.ready.startingEllipsis")
                        : t("downloadModal.ready.startDownload")}
                    </button>
                  )}

                  {downloadStatus === "ok" && (
                    <div style={{ textAlign: "center", padding: "0.75rem 0" }}>
                      <div
                        className="download-success"
                        style={{
                          fontSize: "0.9375rem",
                          marginBottom: "0.5rem",
                        }}
                      >
                        {t("downloadModal.ready.started")}
                      </div>
                      <button
                        className="btn btn-ghost"
                        style={{ fontSize: "0.8125rem" }}
                        onClick={onClose}
                      >
                        {t("downloadModal.ready.closeTrack")}
                      </button>
                    </div>
                  )}
                  {downloadStatus &&
                    downloadStatus !== "ok" &&
                    downloadStatus !== "starting" && (
                      <div className="download-error">{downloadStatus}</div>
                    )}

                  <div
                    style={{
                      display: "flex",
                      gap: "0.625rem",
                      alignItems: "center",
                      marginTop: "0.875rem",
                    }}
                  >
                    <span
                      style={{ fontSize: "0.75rem", color: "var(--text3)" }}
                    >
                      <Trans
                        i18nKey="downloadModal.ready.saveTo"
                        values={{ path: downloadPath }}
                        components={{ code: <code /> }}
                      />
                    </span>
                    <button
                      className="btn btn-ghost"
                      style={{
                        padding: "0.25rem 0.625rem",
                        fontSize: "0.75rem",
                      }}
                      onClick={() => setSettingPath(true)}
                    >
                      {t("downloadModal.ready.change")}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {showBrowser && (
        <SubtitleBrowser
          tmdbId={tmdbId}
          mediaType={mediaType}
          season={season}
          episode={episode}
          subdlApiKey={subdlApiKey}
          wyzieApiKey={wyzieApiKey || ""}
          selectedSubs={selectedSubs}
          setSelectedSubs={setSelectedSubs}
          onClose={() => setShowBrowser(false)}
          defaultLang={defaultLang}
        />
      )}
    </>
  );
}
