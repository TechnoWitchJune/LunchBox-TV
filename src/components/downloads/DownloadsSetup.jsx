import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { storage, isElectron } from "../../utils/storage";
import { useAutosave, notifySaved } from "../../utils/useAutosave";

// Storage keys shared with DownloadModal / Settings (device-scoped).
export const DOWNLOAD_PATH_KEY = "downloadPath";
export const DOWNLOADER_FOLDER_KEY = "downloaderFolder";
export const DOWNLOADS_SETUP_SEEN_KEY = "downloadsSetupSeen";

/** Whether downloads can run right now: a folder and a working downloader. */
export async function downloadsReady() {
  if (!isElectron) return false;
  const folder = storage.get(DOWNLOADER_FOLDER_KEY);
  if (!storage.get(DOWNLOAD_PATH_KEY) || !folder) return false;
  const r = await window.electron.checkDownloader(folder);
  return !!r?.exists;
}

const fmtMB = (b) => `${(b / 1024 / 1024).toFixed(0)} MB`;

/**
 * Set up downloads: where files go, and the vid-dl downloader — installed
 * for you (src/ipc/downloaderInstall.js) or located by hand. Used by the
 * first-run setup and by the download dialog until downloads are ready.
 *
 * onDone({ downloadPath, downloaderFolder }) after saving both to storage.
 * onSkip (optional) shows "Set up later".
 */
export default function DownloadsSetup({
  onDone,
  onSkip,
  doneLabel,
  autosave = false,
}) {
  const { t } = useTranslation();
  const [info, setInfo] = useState(null);
  const [path, setPath] = useState(() => storage.get(DOWNLOAD_PATH_KEY) || "");
  const [folder, setFolder] = useState(
    () => storage.get(DOWNLOADER_FOLDER_KEY) || "",
  );
  const [check, setCheck] = useState(null); // check-downloader result
  const [install, setInstall] = useState(null); // { phase, received, total }
  const [error, setError] = useState(null);

  useEffect(() => {
    let live = true;
    window.electron.downloaderInfo().then((i) => {
      if (!live) return;
      setInfo(i);
      // Settings (autosave) shows what's stored, not a suggestion.
      if (!autosave) setPath((p) => p || i.defaultDownloadPath);
      // A previous install (e.g. before a reset of settings) is reused.
      setFolder((f) => f || i.installedFolder || "");
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setCheck(null);
    if (!folder) return;
    let live = true;
    window.electron.checkDownloader(folder).then((r) => live && setCheck(r));
    return () => {
      live = false;
    };
  }, [folder]);

  const ready = !!check?.exists;
  const [changing, setChanging] = useState(false);

  // Settings: a working downloader is stored as soon as it's found/installed…
  useEffect(() => {
    if (!autosave || !ready) return;
    if (storage.get(DOWNLOADER_FOLDER_KEY) === folder) return;
    storage.set(DOWNLOADER_FOLDER_KEY, folder);
    setChanging(false);
    notifySaved();
  }, [autosave, ready, folder]);

  // …and the folder a moment after typing stops (created if missing).
  useAutosave(
    async () => {
      const p = path.trim();
      if (!p) return;
      if (!(await window.electron.ensureFolder(p))) {
        setError(t("downloadsSetup.errors.folder"));
        return;
      }
      setError(null);
      storage.set(DOWNLOAD_PATH_KEY, p);
      notifySaved();
    },
    [path],
    { delay: 900, skip: !autosave },
  );

  const runInstall = async () => {
    setError(null);
    setInstall({ phase: "download", received: 0, total: 0 });
    const off = window.electron.onDownloaderInstallProgress(setInstall);
    try {
      const r = await window.electron.installDownloader();
      if (r.ok) setFolder(r.folder);
      else
        setError(
          t(`downloadsSetup.errors.${r.error}`, {
            defaultValue: t("downloadsSetup.errors.generic", {
              error: r.error,
            }),
          }),
        );
    } finally {
      off();
      setInstall(null);
    }
  };

  const locate = async () => {
    const f = await window.electron.pickFolder();
    if (f) {
      setError(null);
      setFolder(f);
    }
  };

  const choosePath = async () => {
    const f = await window.electron.pickFolder();
    if (f) setPath(f);
  };

  const save = async () => {
    const p = path.trim();
    if (!(await window.electron.ensureFolder(p))) {
      setError(t("downloadsSetup.errors.folder"));
      return;
    }
    storage.set(DOWNLOAD_PATH_KEY, p);
    storage.set(DOWNLOADER_FOLDER_KEY, folder);
    storage.set(DOWNLOADS_SETUP_SEEN_KEY, true);
    onDone?.({ downloadPath: p, downloaderFolder: folder });
  };

  const pct =
    install?.total > 0
      ? Math.round((install.received / install.total) * 100)
      : null;

  return (
    <div className="downloads-setup">
      <div className="downloads-setup-step">
        <div className="downloads-setup-label">
          {t("downloadsSetup.folderLabel")}
        </div>
        <div className="downloads-setup-row">
          <input
            className="apikey-input"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            aria-label={t("downloadsSetup.folderLabel")}
          />
          <button
            type="button"
            className="btn btn-secondary"
            onClick={choosePath}
          >
            {t("downloadsSetup.change")}
          </button>
        </div>
      </div>

      <div className="downloads-setup-step">
        <div className="downloads-setup-label">
          {t("downloadsSetup.downloaderLabel")}
        </div>
        {ready && !changing ? (
          <div className="downloads-setup-ok" role="status">
            ✓ {t("downloadsSetup.ready")}
            <span className="downloads-setup-path">{folder}</span>
            {autosave && (
              <button
                type="button"
                className="btn btn-ghost downloads-setup-change"
                onClick={() => setChanging(true)}
              >
                {t("downloadsSetup.change")}
              </button>
            )}
          </div>
        ) : install ? (
          <div className="downloads-setup-progress" role="status">
            <div
              className="spinner"
              style={{ width: "1rem", height: "1rem", borderWidth: 2 }}
            />
            {install.phase === "download"
              ? t("downloadsSetup.downloading", {
                  progress:
                    pct != null
                      ? `${pct}% · ${fmtMB(install.received)} / ${fmtMB(install.total)}`
                      : fmtMB(install.received),
                })
              : t(`downloadsSetup.phase.${install.phase}`)}
          </div>
        ) : (
          <>
            <p className="downloads-setup-help">
              {t("downloadsSetup.downloaderHelp", {
                repo: info?.repo || "truelockmc/vid-dl-cli-only",
              })}
            </p>
            <div className="downloads-setup-row">
              {info?.supported !== false && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={runInstall}
                  disabled={!info}
                >
                  {t("downloadsSetup.install", {
                    version: info?.version || "",
                  })}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={locate}
              >
                {t("downloadsSetup.locate")}
              </button>
            </div>
            {info?.supported === false && (
              <p className="downloads-setup-help">
                {t("downloadsSetup.unsupported")}
              </p>
            )}
            {folder && check && !check.exists && (
              <div className="download-error">
                {t(`downloadsSetup.invalid.${check.reason}`, {
                  defaultValue: t("downloadsSetup.invalid.generic"),
                })}
              </div>
            )}
          </>
        )}
      </div>

      {error && (
        <div className="download-error" role="alert">
          {error}
        </div>
      )}

      {!autosave && (
        <div className="downloads-setup-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!ready || !path.trim() || !!install}
            onClick={save}
          >
            {doneLabel || t("downloadsSetup.done")}
          </button>
          {onSkip && (
            <button
              type="button"
              className="btn btn-ghost"
              data-setup-later
              onClick={() => {
                storage.set(DOWNLOADS_SETUP_SEEN_KEY, true);
                onSkip();
              }}
              disabled={!!install}
            >
              {t("downloadsSetup.later")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
