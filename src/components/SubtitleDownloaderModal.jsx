import { useState, useEffect, useRef, useCallback } from "react";
import { pressable } from "../utils/pressable";
import { useDialog } from "../utils/useDialog";
import { TrashIcon, SubtitlesIcon, SettingsIcon } from "./Icons";
import { storage, STORAGE_KEYS, secureStorage } from "../utils/storage";
import { SUBTITLE_LANGUAGES } from "../utils/subtitles";
import { useTranslation } from "react-i18next";
import { useConfirm } from "./ConfirmModal";

// ── Subtitle Downloader Modal (for retroactive subtitle download) ──────────────
export default function SubtitleDownloaderModal({
  dl,
  onClose,
  onSubtitlesSaved,
  onSubtitleDeleted,
  onOpenSettings,
}) {
  const dialogRef = useDialog(onClose);
  const { t } = useTranslation();
  const [confirmEl, ask] = useConfirm();
  const defaultLang = storage.get(STORAGE_KEYS.SUBTITLE_LANG) || "en";
  const [subdlApiKey, setSubdlApiKey] = useState(null); // null = not yet loaded
  const [wyzieApiKey, setWyzieApiKey] = useState(null); // null = not yet loaded

  useEffect(() => {
    let mounted = true;
    Promise.all([
      secureStorage.get(STORAGE_KEYS.SUBDL_API_KEY),
      secureStorage.get(STORAGE_KEYS.WYZIE_API_KEY),
    ]).then(([subdl, wyzie]) => {
      if (!mounted) return;
      setSubdlApiKey(subdl || "");
      setWyzieApiKey(wyzie || "");
    });
    return () => {
      mounted = false;
    };
  }, []);

  const [langFilter, setLangFilter] = useState(defaultLang);
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [selectedSubs, setSelectedSubs] = useState([]);
  const [downloading, setDownloading] = useState(false);
  const [dlError, setDlError] = useState(null);
  const [done, setDone] = useState(false);
  const doneTimerRef = useRef(null);
  useEffect(
    () => () => {
      if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
    },
    [],
  );
  const [deletingPath, setDeletingPath] = useState(null); // path currently being deleted

  const existingSubs = dl.subtitlePaths || [];
  const existingFileIds = new Set(
    existingSubs.map((s) => s.file_id).filter(Boolean),
  );
  const existingLangs = new Set(existingSubs.map((s) => s.lang));

  const doSearch = useCallback(
    async (lang) => {
      if (!dl.tmdbId) return;
      setSearching(true);
      setSearchError(null);
      setResults(null);
      try {
        const res = await window.electron.searchSubtitles({
          tmdbId: dl.tmdbId,
          mediaType: dl.mediaType,
          season: dl.season,
          episode: dl.episode,
          languages: lang || "",
          subdlApiKey,
          wyzieApiKey,
        });
        if (!res.ok) {
          setSearchError(res.error || "Search failed");
          setResults([]);
        } else setResults(res.results || []);
      } catch (e) {
        setSearchError(e.message);
        setResults([]);
      } finally {
        setSearching(false);
      }
    },
    [dl, subdlApiKey, wyzieApiKey],
  );

  useEffect(() => {
    if (subdlApiKey === null || wyzieApiKey === null) return;
    if (!subdlApiKey && !wyzieApiKey) return;
    doSearch(langFilter);
  }, [subdlApiKey, wyzieApiKey]);

  const handleDownload = async () => {
    if (!selectedSubs.length || !dl.filePath) return;
    setDownloading(true);
    setDlError(null);
    try {
      const res = await window.electron.downloadSubtitlesForFile({
        filePath: dl.filePath,
        selectedSubs,
      });
      if (res.ok && res.subtitlePaths?.length > 0) {
        setDone(true);
        onSubtitlesSaved(res.subtitlePaths);
        // Reset after moment so the modal stays open with updated manage-section
        doneTimerRef.current = setTimeout(() => {
          setDone(false);
          setSelectedSubs([]);
        }, 1500);
      } else {
        setDlError(res.error || "No subtitles could be saved.");
      }
    } catch (e) {
      setDlError(e.message);
    } finally {
      setDownloading(false);
    }
  };

  const handleDeleteSub = async (sp) => {
    const ok = await ask({
      title: t("subtitles.deleteTitle"),
      body: t("subtitles.deleteBody", {
        lang: (sp.lang || "?").toUpperCase(),
        release: sp.release ? ` (${sp.release})` : "",
      }),
      confirmLabel: t("subtitles.deleteAction"),
    });
    if (!ok) return;
    setDeletingPath(sp.path);
    try {
      await window.electron.deleteSubtitleFile({
        downloadId: dl.id,
        subtitlePath: sp.path,
      });
      onSubtitleDeleted(sp.path);
    } catch (e) {
      console.error("Delete subtitle error:", e);
    } finally {
      setDeletingPath(null);
    }
  };

  return (
    <>
      {confirmEl}
      <div
        ref={dialogRef}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 999999,
          background: "rgba(0,0,0,0.78)",
          backdropFilter: "blur(0.375rem)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
        onClick={onClose}
      >
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "0.75rem",
            width: "38.75rem",
            maxWidth: "95vw",
            maxHeight: "85vh",
            display: "flex",
            flexDirection: "column",
            boxShadow: "0 1.5rem 4rem rgba(0,0,0,0.6)",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "0.9375rem 1.25rem",
              borderBottom: "1px solid var(--border)",
              flexShrink: 0,
            }}
          >
            <span
              style={{
                fontWeight: 600,
                fontSize: "0.875rem",
                display: "flex",
                alignItems: "center",
                gap: "0.4375rem",
              }}
            >
              <SubtitlesIcon size={14} />
              Subtitles: {dl.name}
            </span>
            <button className="icon-btn" onClick={onClose}>
              ✕
            </button>
          </div>

          {/* ── Existing / downloaded subtitles section ── */}
          {existingSubs.length > 0 && (
            <div
              style={{
                padding: "0.625rem 1.25rem 0.75rem",
                borderBottom: "1px solid var(--border)",
                flexShrink: 0,
                background: "rgba(99,202,183,0.04)",
              }}
            >
              <div
                style={{
                  fontSize: "0.6875rem",
                  fontWeight: 700,
                  color: "var(--text3)",
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  marginBottom: "0.5rem",
                }}
              >
                Downloaded subtitles
              </div>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.3125rem",
                }}
              >
                {existingSubs.map((sp) => (
                  <div
                    key={sp.path}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.5rem",
                      background: "rgba(255,255,255,0.03)",
                      border: "1px solid var(--border)",
                      borderRadius: "0.4375rem",
                      padding: "0.375rem 0.625rem",
                    }}
                  >
                    {/* Lang badge */}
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
                        flexShrink: 0,
                      }}
                    >
                      {(sp.lang || "?").toUpperCase()}
                    </span>
                    {/* Source badge */}
                    {sp.source && (
                      <span
                        style={{
                          fontSize: "0.5625rem",
                          fontWeight: 700,
                          padding: "1px 0.3125rem",
                          borderRadius: "0.1875rem",
                          background:
                            sp.source === "subdl"
                              ? "rgba(99,149,255,0.15)"
                              : "rgba(180,130,255,0.15)",
                          color: sp.source === "subdl" ? "#6395ff" : "#b482ff",
                          border: `1px solid ${sp.source === "subdl" ? "rgba(99,149,255,0.3)" : "rgba(180,130,255,0.3)"}`,
                          textTransform: "uppercase",
                          flexShrink: 0,
                        }}
                      >
                        {sp.source === "subdl" ? "SubDL" : "Wyzie"}
                      </span>
                    )}
                    {/* Release name */}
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
                      title={sp.release || sp.path}
                    >
                      {sp.release || sp.path.split(/[\\/]/).pop()}
                    </span>
                    {/* File path hint */}
                    <span
                      style={{
                        fontSize: "0.625rem",
                        color: "var(--text3)",
                        flexShrink: 0,
                      }}
                      title={sp.path}
                    >
                      .{sp.path.split(".").pop()}
                    </span>
                    {/* Delete button */}
                    <button
                      className="icon-btn"
                      disabled={deletingPath === sp.path}
                      onClick={() => handleDeleteSub(sp)}
                      title="Delete this subtitle file"
                      style={{
                        flexShrink: 0,
                        opacity: deletingPath === sp.path ? 0.4 : 1,
                        fontSize: "0.8125rem",
                      }}
                    >
                      {deletingPath === sp.path ? "…" : <TrashIcon />}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Lang filter + search controls ── */}
          <div
            style={{
              padding: "0.625rem 1rem",
              borderBottom: "1px solid var(--border)",
              display: "flex",
              gap: "0.5rem",
              alignItems: "center",
              flexShrink: 0,
            }}
          >
            <span style={{ fontSize: "0.75rem", color: "var(--text3)" }}>
              Download more:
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
              <option value="">All languages</option>
              {SUBTITLE_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
            <button
              className="btn btn-ghost"
              style={{ padding: "0.25rem 0.625rem", fontSize: "0.6875rem" }}
              onClick={() => doSearch(langFilter)}
              disabled={searching}
            >
              {searching ? "…" : "⟳ Refresh"}
            </button>
            {selectedSubs.length > 0 && (
              <span
                style={{
                  fontSize: "0.75rem",
                  color: "var(--text3)",
                  marginLeft: "auto",
                }}
              >
                {selectedSubs.length} selected
              </span>
            )}
          </div>

          {/* ── Results list ── */}
          <div style={{ flex: 1, overflowY: "auto" }}>
            {/* No API key banner */}
            {!wyzieApiKey && !subdlApiKey && wyzieApiKey !== null && (
              <div
                style={{
                  margin: "1rem 1.25rem",
                  padding: "0.75rem 0.875rem",
                  background: "var(--surface2)",
                  border: "1px solid var(--border)",
                  borderRadius: "0.5rem",
                  fontSize: "0.8125rem",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.5rem",
                }}
              >
                <span>
                  <span style={{ color: "var(--accent)", fontWeight: 600 }}>
                    No subtitle API key set.
                  </span>{" "}
                  Add/Generate a Wyzie or SubDL key in Settings to search and
                  download subtitles.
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
                    <SettingsIcon /> Open Settings → Subtitles
                  </button>
                )}
              </div>
            )}
            {searching && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.625rem",
                  padding: "1.5rem",
                  color: "var(--text3)",
                  fontSize: "0.8125rem",
                  justifyContent: "center",
                }}
              >
                <div
                  className="spinner"
                  style={{ width: "1rem", height: "1rem", borderWidth: 2 }}
                />{" "}
                Searching…
              </div>
            )}
            {searchError && !searching && (
              <div
                style={{
                  padding: "1rem 1.25rem",
                  color: "var(--accent)",
                  fontSize: "0.8125rem",
                }}
              >
                ⚠ {searchError}
              </div>
            )}
            {!searching && results?.length === 0 && (
              <div
                style={{
                  padding: "1.25rem",
                  color: "var(--text3)",
                  fontSize: "0.8125rem",
                  textAlign: "center",
                }}
              >
                No subtitles found for this language
              </div>
            )}
            {!searching &&
              results?.map((r) => {
                const isSelected = selectedSubs.some(
                  (s) => s.file_id === r.file_id,
                );
                const rLang = (r.language || "")
                  .replace(/[^a-z0-9_-]/gi, "")
                  .toLowerCase();
                const alreadyHave = r.file_id
                  ? existingFileIds.has(r.file_id)
                  : existingLangs.has(rLang);
                return (
                  <div
                    key={r.file_id}
                    {...pressable(() => {
                      if (alreadyHave) return; // can't re-download same lang (use delete first)
                      setSelectedSubs((prev) =>
                        isSelected
                          ? prev.filter((s) => s.file_id !== r.file_id)
                          : [...prev, r],
                      );
                    })}
                    style={{
                      padding: "0.5rem 1rem",
                      cursor: alreadyHave ? "default" : "pointer",
                      borderBottom: "1px solid var(--border)",
                      background: alreadyHave
                        ? "rgba(255,255,255,0.01)"
                        : isSelected
                          ? "color-mix(in srgb, var(--accent) 7%, transparent)"
                          : "transparent",
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "0.625rem",
                      transition: "background 0.1s",
                      opacity: alreadyHave ? 0.45 : 1,
                    }}
                    onMouseEnter={(e) => {
                      if (!isSelected && !alreadyHave)
                        e.currentTarget.style.background = "var(--surface2)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = alreadyHave
                        ? "rgba(255,255,255,0.01)"
                        : isSelected
                          ? "color-mix(in srgb, var(--accent) 7%, transparent)"
                          : "transparent";
                    }}
                  >
                    {/* Checkbox */}
                    <div
                      style={{
                        width: "0.9375rem",
                        height: "0.9375rem",
                        borderRadius: "0.1875rem",
                        border: `2px solid ${alreadyHave ? "var(--border)" : isSelected ? "var(--accent)" : "var(--border)"}`,
                        background: alreadyHave
                          ? "var(--surface2)"
                          : isSelected
                            ? "var(--accent)"
                            : "transparent",
                        flexShrink: 0,
                        marginTop: "0.1875rem",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {alreadyHave ? (
                        <span
                          style={{
                            color: "var(--text3)",
                            fontSize: "0.5625rem",
                          }}
                        >
                          ✓
                        </span>
                      ) : isSelected ? (
                        <span style={{ color: "#fff", fontSize: "0.5625rem" }}>
                          ✓
                        </span>
                      ) : null}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "0.3125rem",
                          marginBottom: "0.125rem",
                          flexWrap: "wrap",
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
                          }}
                        >
                          {r.language}
                        </span>
                        <span
                          style={{
                            fontSize: "0.5625rem",
                            fontWeight: 700,
                            padding: "1px 0.3125rem",
                            borderRadius: "0.1875rem",
                            background: r.via_subdl
                              ? "rgba(99,149,255,0.15)"
                              : "rgba(180,130,255,0.15)",
                            color: r.via_subdl ? "#6395ff" : "#b482ff",
                            border: `1px solid ${r.via_subdl ? "rgba(99,149,255,0.3)" : "rgba(180,130,255,0.3)"}`,
                            textTransform: "uppercase",
                          }}
                        >
                          {r.via_subdl ? "SubDL" : "Wyzie"}
                        </span>
                        {alreadyHave && (
                          <span
                            style={{
                              fontSize: "0.625rem",
                              color: "var(--text3)",
                              fontStyle: "italic",
                            }}
                          >
                            already downloaded
                          </span>
                        )}
                        {r.hearing_impaired && (
                          <span
                            style={{
                              fontSize: "0.625rem",
                              color: "var(--text3)",
                            }}
                            title="HI"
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
                            title="AI"
                          >
                            🤖
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          fontSize: "0.75rem",
                          color: "var(--text)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {r.release ||
                          r.file_name ||
                          `${r.language?.toUpperCase()} subtitle`}
                      </div>
                      <div
                        style={{ fontSize: "0.6875rem", color: "var(--text3)" }}
                      >
                        {r.uploader} ·{" "}
                        {(r.download_count || 0).toLocaleString()} downloads
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>

          {/* Footer */}
          <div
            style={{
              padding: "0.75rem 1.25rem",
              borderTop: "1px solid var(--border)",
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
              flexShrink: 0,
            }}
          >
            {done ? (
              <span
                style={{
                  fontSize: "0.8125rem",
                  color: "#48c774",
                  fontWeight: 600,
                }}
              >
                ✓ Subtitles downloaded!
              </span>
            ) : (
              <>
                <button
                  className="btn btn-primary"
                  disabled={
                    downloading || selectedSubs.length === 0 || !dl.filePath
                  }
                  onClick={handleDownload}
                  style={{
                    opacity: downloading || selectedSubs.length === 0 ? 0.5 : 1,
                  }}
                >
                  {downloading
                    ? "Downloading…"
                    : selectedSubs.length > 0
                      ? `↓ Download (${selectedSubs.length})`
                      : "Select subtitles above"}
                </button>
                {!dl.filePath && (
                  <span style={{ fontSize: "0.75rem", color: "var(--accent)" }}>
                    No file path, needs completed download
                  </span>
                )}
                {dlError && (
                  <span style={{ fontSize: "0.75rem", color: "var(--accent)" }}>
                    ⚠ {dlError}
                  </span>
                )}
              </>
            )}
            <div style={{ flex: 1 }} />
            <button className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
