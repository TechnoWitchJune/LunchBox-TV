const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electron", {
  // Cleaned Chromium UA (no Electron/app tokens)
  cleanUserAgent: ipcRenderer.sendSync("get-clean-user-agent"),

  // m3u8 capture
  onM3u8Found: (cb) => {
    const h = (_, url) => cb(url);
    ipcRenderer.on("m3u8-found", h);
    return h;
  },
  offM3u8Found: (h) => ipcRenderer.removeListener("m3u8-found", h),

  // Media a player page requested, with which page (webContentsId) asked:
  // cb receives { url, kind: "hls"|"file"|"vtt", webContentsId }
  onMediaFound: (cb) => {
    const h = (_, d) => cb(d);
    ipcRenderer.on("media-found", h);
    return () => ipcRenderer.removeListener("media-found", h);
  },

  // Stream relay (Phase 4, src/ipc/streamRelay.js)
  relay: {
    open: (o) => ipcRenderer.invoke("relay-open", o),
    info: (id) => ipcRenderer.invoke("relay-info", id),
    variants: (id) => ipcRenderer.invoke("relay-variants", id),
    setVariant: (id, index) =>
      ipcRenderer.invoke("relay-set-variant", id, index),
    close: (id) => ipcRenderer.invoke("relay-close", id),
  },
  // A subtitle file's text ({ url, partition } → { ok, text })
  subtitleText: (o) => ipcRenderer.invoke("subtitle-text", o),

  // A player page or frame on FMHY's unsafe list was blocked:
  // cb receives { url, domain, reason, mainFrame }
  onPlayerUnsafeBlocked: (cb) => {
    const h = (_, d) => cb(d);
    ipcRenderer.on("player-unsafe-blocked", h);
    return h;
  },
  offPlayerUnsafeBlocked: (h) =>
    ipcRenderer.removeListener("player-unsafe-blocked", h),

  // subtitle capture (.vtt / .srt), cb receives { url, lang }
  onSubtitleFound: (cb) => {
    const h = (_, data) => cb(data);
    ipcRenderer.on("subtitle-found", h);
    return h;
  },
  offSubtitleFound: (h) => ipcRenderer.removeListener("subtitle-found", h),

  // Download progress events
  onDownloadProgress: (cb) => {
    const h = (_, d) => cb(d);
    ipcRenderer.on("download-progress", h);
    return h;
  },
  offDownloadProgress: (h) =>
    ipcRenderer.removeListener("download-progress", h),

  // Download actions
  checkDownloader: (folder) => ipcRenderer.invoke("check-downloader", folder),
  runDownload: (args) => ipcRenderer.invoke("run-download", args),
  getDownloads: () => ipcRenderer.invoke("get-downloads"),
  deleteDownload: (args) => ipcRenderer.invoke("delete-download", args),
  showInFolder: (path) => ipcRenderer.invoke("show-in-folder", path),
  fileExists: (path) => ipcRenderer.invoke("file-exists", path),
  scanDirectory: (path) => ipcRenderer.invoke("scan-directory", path),

  // Downloader auto-install (src/ipc/downloaderInstall.js)
  downloaderInfo: () => ipcRenderer.invoke("downloader:info"),
  installDownloader: () => ipcRenderer.invoke("downloader:install"),
  ensureFolder: (folder) =>
    ipcRenderer.invoke("downloader:ensure-folder", folder),
  onDownloaderInstallProgress: (cb) => {
    const h = (_, p) => cb(p);
    ipcRenderer.on("downloader:install-progress", h);
    return () => ipcRenderer.removeListener("downloader:install-progress", h);
  },

  // Misc
  pickFolder: () => ipcRenderer.invoke("pick-folder"),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
  openPath: (filePath) => ipcRenderer.invoke("open-path", filePath),
  getInstallPath: () => ipcRenderer.invoke("get-install-path"),
  openPathAtTime: (filePath, seconds, subtitlePaths) =>
    ipcRenderer.invoke("open-path-at-time", {
      filePath,
      seconds,
      subtitlePaths,
    }),
  openStreamExternal: (args) =>
    ipcRenderer.invoke("open-stream-external", args),
  pruneSubtitlePaths: (downloadId) =>
    ipcRenderer.invoke("prune-subtitle-paths", { downloadId }),

  // Close confirmation
  onConfirmClose: (cb) => {
    const h = (_, data) => cb(data);
    ipcRenderer.on("confirm-close", h);
    return h;
  },
  offConfirmClose: (h) => ipcRenderer.removeListener("confirm-close", h),
  respondClose: (confirm) => ipcRenderer.send("close-response", confirm),

  // anime episode resolver (main-process HTTP, bypasses CORS/bot-check)
  resolveHiAnime: (args) => ipcRenderer.invoke("resolve-hianime", args),
  setPlayerVideo: (args) => ipcRenderer.invoke("set-player-video", args),
  // progress of the HiAnime lookup (stage: "search" | "episodes" | "stream");
  // returns an unsubscribe function
  onHiAnimeProgress: (cb) => {
    const h = (_, data) => cb(data?.stage);
    ipcRenderer.on("hianime-progress", h);
    return () => ipcRenderer.removeListener("hianime-progress", h);
  },
  debugHiAnime: (args) => ipcRenderer.invoke("debug-hianime", args),

  // App version (from package.json via Electron)
  getAppVersion: () => ipcRenderer.invoke("get-app-version"),

  // Webview fullscreen
  onWebviewEnterFullscreen: (cb) => {
    const h = () => cb();
    ipcRenderer.on("webview-enter-fullscreen", h);
    return h;
  },
  offWebviewEnterFullscreen: (h) =>
    ipcRenderer.removeListener("webview-enter-fullscreen", h),
  onWebviewLeaveFullscreen: (cb) => {
    const h = () => cb();
    ipcRenderer.on("webview-leave-fullscreen", h);
    return h;
  },
  offWebviewLeaveFullscreen: (h) =>
    ipcRenderer.removeListener("webview-leave-fullscreen", h),

  // Block stats
  onBlockedUpdate: (cb) => {
    const h = (_, data) => cb(data);
    ipcRenderer.on("blocked-stats-update", h);
    return h;
  },
  offBlockedUpdate: (h) =>
    ipcRenderer.removeListener("blocked-stats-update", h),
  getBlockStats: () => ipcRenderer.invoke("get-block-stats"),

  // Desktop notifications (triggered from renderer, executed in main)
  showNotification: ({ title, body, silent }) =>
    ipcRenderer.invoke("show-notification", { title, body, silent }),

  // Quit app
  quitApp: () => ipcRenderer.invoke("quit-app"),
  systemPower: (action) => ipcRenderer.invoke("system-power", action),

  // Startup flags ({ noSplash }: the test driver turns the launch animation off)
  appFlags: ipcRenderer.sendSync("app-flags"),
  // The window's own background colour = the theme's --bg (no white flash)
  setWindowBackground: (hex) =>
    ipcRenderer.invoke("window:set-background", hex),

  // User themes + background images (§10.3); see src/ipc/themes.js
  themes: {
    list: () => ipcRenderer.invoke("themes:list"),
    openFolder: () => ipcRenderer.invoke("themes:open-folder"),
    chooseBackground: () => ipcRenderer.invoke("backgrounds:choose"),
    readBackground: (name) => ipcRenderer.invoke("backgrounds:read", name),
    onChanged: (cb) => {
      const h = () => cb();
      ipcRenderer.on("themes:changed", h);
      return () => ipcRenderer.removeListener("themes:changed", h);
    },
  },

  // Signal to main process that the player has stopped
  playerStopped: () => ipcRenderer.send("player-stopped"),

  // Storage cleaning
  getCacheSize: () => ipcRenderer.invoke("get-cache-size"),
  getDownloadsSize: () => ipcRenderer.invoke("get-downloads-size"),
  clearAppCache: () => ipcRenderer.invoke("clear-app-cache"),
  queryVideoProgress: (webContentsId) =>
    ipcRenderer.invoke("query-video-progress", webContentsId),
  // Source definitions (Phase 4 WP1): the bundle in effect at startup, the
  // update check, and hand-set domains.
  sourceDefs: {
    initial: ipcRenderer.sendSync("source-defs-initial"),
    onChanged: (cb) => {
      const h = (_, bundle) => cb(bundle);
      ipcRenderer.on("source-defs-changed", h);
      return () => ipcRenderer.removeListener("source-defs-changed", h);
    },
    status: () => ipcRenderer.invoke("source-defs-status"),
    updateNow: () => ipcRenderer.invoke("source-defs-update-now"),
    setDomain: (id, url) =>
      ipcRenderer.invoke("source-defs-set-domain", id, url),
  },

  // FMHY registry (Phase 3)
  registry: {
    status: () => ipcRenderer.invoke("registry-status"),
    syncNow: () => ipcRenderer.invoke("registry-sync-now"),
    headings: (sectionId) => ipcRenderer.invoke("registry-headings", sectionId),
    entries: (headingId, opts) =>
      ipcRenderer.invoke("registry-entries", headingId, opts),
    search: (q, opts) => ipcRenderer.invoke("registry-search", q, opts),
    changes: (opts) => ipcRenderer.invoke("registry-changes", opts),
    unsafe: (url) => ipcRenderer.invoke("registry-unsafe", url),
    health: (ids) => ipcRenderer.invoke("registry-health", ids),
  },
  playerPointer: (webContentsId, input) =>
    ipcRenderer.invoke("player-pointer", webContentsId, input),
  playerVideoState: (webContentsId, opts) =>
    ipcRenderer.invoke("player-video-state", webContentsId, opts),
  seekVideo: (webContentsId, seconds) =>
    ipcRenderer.invoke("seek-video", webContentsId, seconds),
  videoControl: (webContentsId, action) =>
    ipcRenderer.invoke("video-control", webContentsId, action),
  clearWatchData: (profileId) =>
    ipcRenderer.invoke("clear-watch-data", profileId),
  deleteAllDownloads: () => ipcRenderer.invoke("delete-all-downloads"),
  resetApp: () => ipcRenderer.invoke("reset-app"),
  // Subtitles
  searchSubtitles: (args) => ipcRenderer.invoke("search-subtitles", args),
  getSubtitleUrl: (args) => ipcRenderer.invoke("get-subtitle-url", args),
  downloadSubtitlesForFile: (args) =>
    ipcRenderer.invoke("download-subtitles-for-file", args),
  deleteSubtitleFile: (args) =>
    ipcRenderer.invoke("delete-subtitle-file", args),
  // Wyzie API key redemption
  wyzieOpenRedeem: () => ipcRenderer.invoke("wyzie-open-redeem"),
  wyzieValidateKey: (key) => ipcRenderer.invoke("wyzie-validate-key", key),
  // Secure key store (OS-encrypted via safeStorage)
  secureGet: (key) =>
    ipcRenderer.invoke("secure-store-get", key).then((r) => r.value ?? null),
  secureSet: (key, value) =>
    ipcRenderer.invoke("secure-store-set", { key, value }),
  // Picture-in-Picture pop-out (full player UI, only one stream active at a time)
  openPipWindow: (url, title, userAgent = null, partition = null) =>
    ipcRenderer.invoke("open-pip-window", { url, title, userAgent, partition }),
  closePipWindow: () => ipcRenderer.invoke("close-pip-window"),
  getPipWebContentsId: () => ipcRenderer.invoke("get-pip-webcontents-id"),
  onPipOpened: (cb) => {
    const h = () => cb();
    ipcRenderer.on("pip-window-opened", h);
    return h;
  },
  offPipOpened: (h) => ipcRenderer.removeListener("pip-window-opened", h),
  onPipClosed: (cb) => {
    const h = () => cb();
    ipcRenderer.on("pip-window-closed", h);
    return h;
  },
  offPipClosed: (h) => ipcRenderer.removeListener("pip-window-closed", h),
  // Window controls (Windows custom titlebar)
  windowMinimize: () => ipcRenderer.invoke("window-minimize"),
  windowToggleMaximize: () => ipcRenderer.invoke("window-toggle-maximize"),
  windowClose: () => ipcRenderer.invoke("window-close"),
  windowIsMaximized: () => ipcRenderer.invoke("window-is-maximized"),
  // Fullscreen (Settings → Appearance): { pref, active, forcedWindowed }
  getFullscreen: () => ipcRenderer.invoke("window:get-fullscreen"),
  setFullscreen: (on) => ipcRenderer.invoke("window:set-fullscreen", on),
  onFullscreenChanged: (cb) => {
    const h = (_e, s) => cb(s);
    ipcRenderer.on("window:fullscreen-changed", h);
    return () => ipcRenderer.removeListener("window:fullscreen-changed", h);
  },
  getPlatform: () => ipcRenderer.invoke("get-platform"),
  // Push events: main process emits "window-maximized" with a boolean payload
  onWindowMaximize: (cb) => {
    const h = (_, v) => cb(v);
    ipcRenderer.on("window-maximized", h);
    return h;
  },
  offWindowMaximize: (h) => ipcRenderer.removeListener("window-maximized", h),
  getVideoDuration: (filePath) =>
    ipcRenderer.invoke("get-video-duration", filePath),
  // Auto-updater
  detectUpdateFormat: () => ipcRenderer.invoke("detect-update-format"),
  downloadAndInstallUpdate: (args) =>
    ipcRenderer.invoke("download-and-install-update", args),
  cancelUpdate: () => ipcRenderer.invoke("cancel-update"),
  onUpdateProgress: (cb) => {
    const h = (_, data) => cb(data);
    ipcRenderer.on("update-progress", h);
    return h;
  },
  offUpdateProgress: (h) => ipcRenderer.removeListener("update-progress", h),
  // Scheduled backups
  getScheduledBackupSettings: () =>
    ipcRenderer.invoke("get-scheduled-backup-settings"),
  setScheduledBackupSettings: (settings) =>
    ipcRenderer.invoke("set-scheduled-backup-settings", settings),
  performScheduledBackup: (args) =>
    ipcRenderer.invoke("perform-scheduled-backup", args),
  onScheduledBackupRequested: (cb) => {
    const h = () => cb();
    ipcRenderer.on("scheduled-backup-requested", h);
    return h;
  },
  offScheduledBackupRequested: (h) =>
    ipcRenderer.removeListener("scheduled-backup-requested", h),

  fetchReleaseImage: (url) =>
    ipcRenderer.invoke("fetch-release-image", { url }),

  // Discord Rich Presence (off by default, toggled in Settings)
  discordRpcSetEnabled: (enabled) =>
    ipcRenderer.invoke("discord-rpc-set-enabled", enabled),
  discordRpcUpdateActivity: (activity) =>
    ipcRenderer.invoke("discord-rpc-update-activity", activity),

  // library.db — profiles, watch state, playlists, profile settings
  library: {
    bootstrap: () => ipcRenderer.invoke("library:bootstrap"),
    call: (op, ...args) => ipcRenderer.invoke("library:call", op, ...args),
    updateProfile: (id, patch) =>
      ipcRenderer.invoke("library:updateProfile", id, patch),
    setLastProfile: (id) => ipcRenderer.invoke("library:setLastProfile", id),
    setPin: (id, pin) => ipcRenderer.invoke("library:setPin", id, pin),
    verifyPin: (id, pin) => ipcRenderer.invoke("library:verifyPin", id, pin),
    unlockSettings: (id, pin) =>
      ipcRenderer.invoke("library:unlockSettings", id, pin),
    verifyAdultPin: (pin) => ipcRenderer.invoke("library:verifyAdultPin", pin),
    lockSettings: () => ipcRenderer.invoke("library:lockSettings"),
    importAvatar: () => ipcRenderer.invoke("library:importAvatar"),
    avatarUrl: (sha) => ipcRenderer.invoke("library:avatarUrl", sha),
    resetAll: () => ipcRenderer.invoke("library:resetAll"),
    exportBundle: () => ipcRenderer.invoke("library:exportBundle"),
    importBundle: (bundle) =>
      ipcRenderer.invoke("library:importBundle", bundle),
  },
});

if (process.platform === "darwin") {
  navigator.mediaDevices?.addEventListener("devicechange", () => {
    ipcRenderer.send("audio-device-changed");
  });
}
