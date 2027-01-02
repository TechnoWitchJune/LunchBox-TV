// -- LunchBox TV main process entry point -------------------------------------
// Responsible for: window creation, session setup, ad-blocking, scheduled
// backup trigger, and app lifecycle. All heavy IPC logic lives in src/ipc/.

const {
  app,
  BrowserWindow,
  ipcMain,
  session,
  webContents,
  Notification,
} = require("electron");
const path = require("path");

// -- RAM / performance flags ---------------------------------------------------
// Low-RAM mode is ON by default. Disable it with LUNCHBOX_LOW_RAM=0.
// (The upstream STREAMBERT_LOW_RAM name is still honoured.)
if (process.env.LUNCHBOX_LOW_RAM === undefined) {
  process.env.LUNCHBOX_LOW_RAM = process.env.STREAMBERT_LOW_RAM ?? "1";
}
const LOW_RAM = process.env.LUNCHBOX_LOW_RAM === "1";
if (LOW_RAM) {
  app.commandLine.appendSwitch(
    "js-flags",
    "--max-old-space-size=256 --expose-gc",
  );
  console.log("low-RAM mode on");
  // Run the network stack in the browser process → one less utility process
  app.commandLine.appendSwitch("enable-features", "NetworkServiceInProcess2");
  // Cap disk cache and limit renderer processes
  app.commandLine.appendSwitch("disk-cache-size", String(80 * 1024 * 1024));
  app.commandLine.appendSwitch("renderer-process-limit", "3");
} else {
  console.log("low-RAM mode off");
}

// -- Startup benchmark ---------------------------------------------------------
const _t0 = Date.now();
const _bench = (label) =>
  console.log(`[boot] ${label}: +${Date.now() - _t0}ms`);

// -- Sub-modules ---------------------------------------------------------------
const blockStats = require("./src/ipc/blockStats");
const siteTweaks = require("./src/ipc/siteTweaks");
const { installNavGuard } = require("./src/ipc/navGuard");
const adblock = require("./src/ipc/adblock");
const registryIpc = require("./src/ipc/registry");
const sourceDefsIpc = require("./src/ipc/sourceDefs");
const storageIpc = require("./src/ipc/storage");
const downloadsIpc = require("./src/ipc/downloads");
const downloaderInstall = require("./src/ipc/downloaderInstall");
const subtitlesIpc = require("./src/ipc/subtitles");
const hianimeIpc = require("./src/ipc/hianime");
const playerIpc = require("./src/ipc/player");
const powerIpc = require("./src/ipc/power");
const discordRpc = require("./src/ipc/discordRpc");
const libraryIpc = require("./src/ipc/library");
const playerPartitions = require("./src/ipc/playerPartitions");
const themesIpc = require("./src/ipc/themes");
const windowPrefs = require("./src/ipc/windowPrefs");
const streamRelay = require("./src/ipc/streamRelay");

// UI test runs (tools/drive.mjs) are silent: every page starts muted.
if (process.env.LUNCHBOX_TEST_MUTE === "1")
  app.on("web-contents-created", (_e, wc) => wc.setAudioMuted(true));

// -- Ad/tracker block list -----------------------------------------------------
const BLOCKED_HOSTS = [
  "*://www.google-analytics.com/*",
  "*://analytics.google.com/*",
  "*://googletagmanager.com/*",
  "*://www.googletagmanager.com/*",
  "*://googletagservices.com/*",
  "*://doubleclick.net/*",
  "*://*.doubleclick.net/*",
  "*://adservice.google.com/*",
  "*://adservice.google.de/*",
  "*://pagead2.googlesyndication.com/*",
  "*://stats.g.doubleclick.net/*",
  "*://yt3.ggpht.com/ytc/*",
  "*://fonts.googleapis.com/*",
  "*://fonts.gstatic.com/*",
  "*://googleapis.com/*",
  "*://gstatic.com/*",
  "*://cdn.adx1.com/*",
  "*://intelligenceadx.com/*",
  "*://adsco.re/*",
  "*://mc.yandex.com/*",
  "*://mc.yandex.ru/*",
  "*://bvtpk.com/*",
  "*://my.rtmark.net/*",
  "*://b7510.com/*",
  "*://gt.unbrownunflat.com/*",
  "*://im.malocacomals.com/*",
  "*://users.videasy.net/*",
  "*://nf.sixmossin.com/*",
  "*://realizationnewestfangs.com/*",
  "*://acscdn.com/*",
  "*://lt.taloseempest.com/*",
  "*://pl26708123.profitableratecpm.com/*",
  "*://preferencenail.com/*",
  "*://protrafficinspector.com/*",
  "*://s10.histats.com/*",
  "*://weirdopt.com/*",
  "*://cloudflareinsights.com/*",
  "*://*.cloudflareinsights.com/*",
  "*://kettledroopingcontinuation.com/*",
  "*://wayfarerorthodox.com/*",
  "*://woxaglasuy.net/*",
  "*://adeptspiritual.com/*",
  "*://www.calculating-laugh.com/*",
  "*://amavhxdlofklxjg.xyz/*",
  "*://7jtjubf8p5kq7x3z2.u3qleufcm6vure326ktfpbj.cfd/*",
  "*://5mq.get64t9vqg8pnbex1y463o.rest/*",
  "*://usrpubtrk.com/*",
  "*://adexchangeclear.com/*",
  "*://rzjzjnavztycv.online/*",
  "*://tmstr4.cloudnestra.com/*",
  "*://tmstr4.neonhorizonworkshops.com/*",
  "*://hameltnoummos.com/*",
  "*://ancillammmm.com/*",
  "*://*.ancillammmm.com/*",
  "*://hubeamily.com/*",
  "*://*.hubeamily.com/*",
  "*://llvpn.com/*",
  "*://americanacademyofthermology.org/*",
  "*://d2pf0ys5xus6n.cloudfront.net/*",
  "*://gillyspencie.com/*",
  "*://soakysecrets.com/*",
  "*://*.soakysecrets.com/*",
  "*://mdstats.info/*",
  "*://ads-twitter.com/*",
  "*://*.ads-twitter.com/*",
  "*://connatix.com/*",
  "*://*.connatix.com/*",
  "*://imasdk.googleapis.com/*",
  "*://jwpltx.com/*",
  "*://*.jwpltx.com/*",
  "*://improving.duckduckgo.com/*",
  "*://openfpcdn.io/*",
  "*://phruk.org/*",
  "*://welcomingexpulsion.com/*",
  "*://pgo99.com/*",
  "*://todditehexarch.com/*",
  "*://*.todditehexarch.com/*",
  "*://uniolaicecaps.com/*",
  "*://*.uniolaicecaps.com/*",
  "*://alloha.tv/*",
  "*://*.alloha.tv/*",
  "*://pc.alloviewroll.com/*",
  "*://yadro.ru/*",
  "*://*.yadro.ru/*",
  "*://getaim.org/*",
  "*://*.getaim.org/*",
  "*://myangular.life/*",
  "*://*.myangular.life/*",
  "*://rstprgapipt.com/*",
  "*://*.rstprgapipt.com/*",
  "*://veselchaga.link/*",
  "*://webvisor.org/*",
  "*://*.webvisor.org/*",
  "*://datariaarpent.com/*",
  "*://*.datariaarpent.com/*",
  "*://gamesrevenue.com/*",
  "*://*.gamesrevenue.com/*",
  "*://73ed366d3137ec936bd60b1184467776.com/*",
  "*://shankedunwindy.cyou/*",
  "*://*.shankedunwindy.cyou/*",
  "*://908df012d9bb72e6d26b41054588d758.com/*",
  "*://asemquips.cfd/*",
  "*://*.asemquips.cfd/*",
  "*://epicgameshubham.com/*",
  "*://tantrajoni.cfd/*",
  "*://thatdisform.cyou/*",
  "*://vdrk.site/*",
  "*://*.vdrk.site/*",
  "*://*.adsco.re/*",
  "*://aarems.org/*",
  "*://*.aarems.org/*",
  "*://aerionvel.com/*",
  "*://*.aerionvel.com/*",
  "*://cdn4ads.com/*",
  "*://*.cdn4ads.com/*",
  "*://directyp.org/*",
  "*://*.directyp.org/*",
  "*://fakerstoterframing.qpon/*",
  "*://*.fakerstoterframing.qpon/*",
  "*://karthliunstagy.com/*",
  "*://*.karthliunstagy.com/*",
  "*://nresystems.com/*",
  "*://*.nresystems.com/*",
  "*://sainwertapr.com/*",
  "*://*.sainwertapr.com/*",
  "*://*.tantrajoni.cfd/*",
  "*://*.thatdisform.cyou/*",
  "*://pxltag.com/*",
  "*://*.pxltag.com/*",
  "*://runative-syndicate.com/*",
  "*://*.runative-syndicate.com/*",
  "*://saidairakas.com/*",
  "*://*.saidairakas.com/*",
  "*://coiffesreal.qpon/*",
  "*://*.coiffesreal.qpon/*",
  "*://solarcyclonesky.com/*",
  "*://*.solarcyclonesky.com/*",
  "*://bawrelcuttail.com/*",
  "*://*.bawrelcuttail.com/*",
  "*://tabaxirethnize.cyou/*",
  "*://*.tabaxirethnize.cyou/*",
  "*://thyriswh.cyou/*",
  "*://*.thyriswh.cyou/*",
  "*://ukankingwithea.com/*",
  "*://*.ukankingwithea.com/*",
  "*://uuidksinc.net/*",
  "*://*.uuidksinc.net/*",
  "*://blockadsnot.com/*",
  "*://*.blockadsnot.com/*",
  "*://canseealltheugline.org/*",
  "*://*.canseealltheugline.org/*",
  "*://eifitcannotke.org/*",
  "*://*.eifitcannotke.org/*",
  "*://embercascademaple.com/*",
  "*://*.embercascademaple.com/*",
  "*://bancadeltempoidea.org/*",
  "*://*.bancadeltempoidea.org/*",
  "*://1158060716.rsc.cdn77.org/*",
  "*://facebook.com/*",
  "*://tryedesign.com/*",
  "*://*.tryedesign.com/*",
  "*://ahacdn.me/*",
  "*://*.ahacdn.me/*",
  "*://autorepairworcester.com/*",
  "*://aelwynvel.com/*",
  "*://*.aelwynvel.com/*",
  "*://cometslourdy.cfd/*",
  "*://*.cometslourdy.cfd/*",
  "*://pusleybrand.cyou/*",
  "*://*.pusleybrand.cyou/*",
  "*://luugy.com/*",
  "*://*.luugy.com/*",
  "*://nimbusgrovelodge.com/*",
  "*://*.nimbusgrovelodge.com/*",
  "*://brushetenglandagacant.qpon/*",
  "*://*.brushetenglandagacant.qpon/*",
  "*://hyaloidsatury.com/*",
  "*://*.hyaloidsatury.com/*",
  "*://*.google-analytics.com/*",
  "*://stummelbeelbow.com/*",
  "*://*.stummelbeelbow.com/*",
  "*://mgid.com/*",
  "*://*.mgid.com/*",
  "*://deedwaifpleas.org/*",
  "*://*.deedwaifpleas.org/*",
  "*://pushaffiliate.net/*",
  "*://*.pushaffiliate.net/*",
  "*://imp-mintads.site/*",
  "*://*.imp-mintads.site/*",
  "*://oceanicdreamcove.com/*",
  "*://*.oceanicdreamcove.com/*",
  "*://xadsmart.com/*",
  "*://*.xadsmart.com/*",
  "*://srvqk3.com/*",
  "*://*.srvqk3.com/*",
  "*://1376341044.rsc.cdn77.org/*",
  "*://adright.xml-v4.ak-is2.net/*",
  "*://csp-reporting.cloudflare.com/*",
  "*://*.facebook.com/*",
  "*://cysyjucymudity.com/*",
  "*://*.cysyjucymudity.com/*",
  "*://pncloudfl.com/*",
  "*://*.pncloudfl.com/*",
  "*://cruzswim.org/*",
  "*://*.cruzswim.org/*",
  "*://darnobedienceupscale.com/*",
  "*://*.darnobedienceupscale.com/*",
  "*://derricknationtop.com/*",
  "*://*.derricknationtop.com/*",
  "*://e89d45b16370ee7e43daeaf6ce8d9547.com/*",
  "*://*.e89d45b16370ee7e43daeaf6ce8d9547.com/*",
  "*://tsyndicate.com/*",
  "*://*.tsyndicate.com/*",
  "*://rapidadexchange.com/*",
  "*://*.rapidadexchange.com/*",
  "*://cepesbritons.qpon/*",
  "*://*.cepesbritons.qpon/*",
  "*://sarplerlacunes.qpon/*",
  "*://*.sarplerlacunes.qpon/*",
  "*://usrpubtrck.com/*",
  "*://*.usrpubtrck.com/*",
  "*://ixiondartman.com/*",
  "*://*.ixiondartman.com/*",
  "*://varnishtala.cyou/*",
  "*://*.varnishtala.cyou/*",
  "*://1037973644.rsc.cdn77.org/*",
  "*://cdn.pncloudfl.com.cdn.cloudflare.net/*",
];

// -- Module-level state --------------------------------------------------------
let mainWindow = null;
const getMainWindow = () => mainWindow;

const playerWcIds = new Set();
let trailerConfigured = false;

// Returns the default Chromium user agent without Electron/app identifiers.
// Electron inserts "<app.getName()>/<version>", and our name contains a
// space ("LunchBox TV/0.1.0"), so match the brand with an optional separator.
function buildCleanUserAgent() {
  return app.userAgentFallback
    .replace(/\s?Electron\/\S+/i, "")
    .replace(/\s?lunchbox[\s-]?tv\/\S+/i, "")
    .replace(/\s?streambert\/\S+/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// Single source of truth for the cleaned UA; the renderer reads it synchronously
// via preload (window.electron.cleanUserAgent) for per-source player UAs.
ipcMain.on("get-clean-user-agent", (event) => {
  event.returnValue = buildCleanUserAgent();
});

// -- Popup handling ------------------------------------------------------------
// Webview/pop-out popups are denied. Some players (e.g. Vidrift) test
// window.open() on the first click and show "Remove sandboxing to enable
// playback" when it returns null. For those hosts, hand out a real but
// hidden, stopped window instead (window.open succeeds, nothing is shown).
// The hosts come from the source definitions (sources/sources.json,
// `embed.popup_stub_hosts`, plus that source's current domain).

function urlMatchesHosts(url, hosts) {
  try {
    const host = new URL(url).hostname;
    return hosts.some((h) => host === h || host.endsWith("." + h));
  } catch {
    return false;
  }
}

function installPopupHandler(wc) {
  wc.setWindowOpenHandler(() => {
    if (!urlMatchesHosts(wc.getURL(), sourceDefsIpc.popupStubHosts())) {
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        show: false,
        width: 1,
        height: 1,
        skipTaskbar: true,
        webPreferences: { backgroundThrottling: true },
      },
    };
  });
  wc.on("did-create-window", (win) => {
    try {
      win.webContents.setAudioMuted(true);
      // Don't load the popup target; keep the window object alive briefly so
      // `popup.closed` stays false for the opener's check.
      win.webContents.stop();
      setTimeout(() => {
        if (!win.isDestroyed()) win.destroy();
      }, 5000);
    } catch {}
  });
}

// Sets the YouTube consent cookie (suppresses the consent gate) in a session.
function setYoutubeConsentCookies(sess) {
  const ytCookie = {
    url: "https://www.youtube.com",
    name: "SOCS",
    value: "CAI",
    path: "/",
    secure: true,
    httpOnly: false,
    sameSite: "no_restriction",
    expirationDate: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365 * 2,
  };
  for (const domain of [".youtube.com", ".youtube-nocookie.com"]) {
    sess.cookies.set({ ...ytCookie, domain }).catch(() => {});
  }
}

// Shared by player and trailer sessions.
function stripFrameHeaders(details, callback) {
  const headers = { ...details.responseHeaders };
  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase();
    if (lower === "x-frame-options" || lower === "content-security-policy")
      delete headers[key];
  }
  callback({ responseHeaders: headers });
}

const blockDownloads = (event) => event.preventDefault();

// Hostnames from BLOCKED_HOSTS ("*://*.x.com/*" → x.com and subdomains).
const BLOCKED_HOSTNAMES = BLOCKED_HOSTS.map((pat) =>
  pat
    .replace(/^\*:\/\//, "")
    .split("/")[0]
    .replace(/^\*\./, ""),
);
function isBlockedHost(url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return BLOCKED_HOSTNAMES.some((h) => host === h || host.endsWith("." + h));
}

function ensureTrailerSession() {
  const trailerSession = session.fromPartition("persist:trailer");
  if (trailerConfigured) return trailerSession;
  trailerConfigured = true;
  trailerSession.on("will-download", blockDownloads);
  trailerSession.webRequest.onHeadersReceived(
    { urls: ["*://*/*"] },
    stripFrameHeaders,
  );
  // Trailer: block ads only (no media intercept needed)
  trailerSession.webRequest.onBeforeRequest({ urls: ["<all_urls>"] }, (d, cb) =>
    cb(isBlockedHost(d.url) ? { cancel: true } : adblock.check(d) || {}),
  );
  adblock.attach(trailerSession);
  // YouTube consent cookie → suppress consent gate (trailer session only)
  setYoutubeConsentCookies(trailerSession);
  return trailerSession;
}

// Configures one profile's player partition (called once per partition by
// playerPartitions.ensure).
function setupPlayerSession(playerSession) {
  // Use the REAL Chromium UA of this Electron build, only without the
  // "Electron/x.y.z" and app-name tokens.
  const UA = buildCleanUserAgent();
  // The player session keeps Electron's untouched default UA: setUserAgent() is
  // applied only after the first <webview> already started loading, so the first
  // player used the default UA and passed cloudflare Turnstile, while every later player
  // used the modified UA and failed with error 600010.
  // playerSession.setUserAgent(UA); <--- removed on purpose

  // No browser downloads from player/trailer pages (also covers the pop-out,
  // which uses the player partition). Video/subtitle downloads go exclusively
  // through the app's own download manager, never through the webview.
  playerSession.on("will-download", blockDownloads);
  adblock.attach(playerSession);
  playerSession.webRequest.onHeadersReceived(
    { urls: ["*://*/*"] },
    stripFrameHeaders,
  );

  // Every request: the host list, then the filter lists (Phase 3), then
  // m3u8 / subtitle capture for whatever is let through.
  playerSession.webRequest.onBeforeRequest(
    { urls: ["<all_urls>"] },
    (details, callback) => {
      const { url } = details;
      // The stream relay's own fetches (no page behind them): Ghostery
      // would block them for having no source page.
      if (details.webContentsId == null && streamRelay.claim(url)) {
        callback({});
        return;
      }
      if (isBlockedHost(url)) {
        blockStats.recordBlockedRequest(url);
        callback({ cancel: true });
        return;
      }
      // A site on FMHY's unsafe list (FMHYFilterlist) never loads in the
      // player, as a page or a frame; the player shows why (Phase 3 WP3).
      if (
        details.resourceType === "mainFrame" ||
        details.resourceType === "subFrame"
      ) {
        const unsafe = registryIpc.unsafeFor(url);
        if (unsafe) {
          blockStats.recordBlockedRequest(url);
          const mw = getMainWindow();
          if (mw && !mw.isDestroyed())
            mw.webContents.send("player-unsafe-blocked", {
              url,
              ...unsafe,
              mainFrame: details.resourceType === "mainFrame",
            });
          callback({ cancel: true });
          return;
        }
      }
      const verdict = adblock.check(details);
      if (verdict) {
        blockStats.recordBlockedRequest(url);
        callback(verdict);
        return;
      }
      const isM3u8 = url.includes(".m3u8");
      const isFile =
        !isM3u8 &&
        details.resourceType === "media" &&
        /\.(mp4|m4v|webm|mkv)(\?|$)/i.test(url);
      const isMedia = isM3u8 || isFile || url.includes(".vtt");
      if (!isMedia) {
        callback({});
        return;
      }
      // Pass through + notify renderer
      const mw = getMainWindow();
      if (mw && !mw.isDestroyed()) {
        // Which page found it: the hidden pages that look for a stream
        // (useHarvest) each listen for their own.
        if (details.webContentsId != null)
          mw.webContents.send("media-found", {
            url,
            kind: isM3u8 ? "hls" : isFile ? "file" : "vtt",
            webContentsId: details.webContentsId,
            // The frame that asked for it (the episode check reads its URL).
            frameUrl: (() => {
              try {
                return details.frame?.url || null;
              } catch {
                return null;
              }
            })(),
          });
      }
      if (mw && !mw.isDestroyed()) {
        if (url.includes(".m3u8")) {
          mw.webContents.send("m3u8-found", url);
        } else if (url.includes(".vtt")) {
          const { extractSubtitleLang } = require("./src/ipc/subtitles");
          mw.webContents.send("subtitle-found", {
            url,
            lang: extractSubtitleLang(url),
          });
        }
      }
      callback({});
    },
  );

  // Record the real request headers of captured m3u8 requests so the external
  // player can replay them (hosts often 403 without Referer/Origin/UA).
  // Cookies are intentionally NOT captured or forwarded.
  // Performance: the request is released immediately and recorded only once
  // per URL, so live playlists that are re-requested every few seconds add
  // no latency or repeated work.
  // The stream relay's requests get the page's Referer / Origin / UA here
  // (Chromium drops them from fetch()).
  playerSession.webRequest.onBeforeSendHeaders(
    { urls: ["*://*/*"] },
    (details, callback) => {
      if (details.webContentsId == null) {
        const add = streamRelay.claim(details.url);
        if (add) {
          callback({ requestHeaders: { ...details.requestHeaders, ...add } });
          return;
        }
      }
      callback({ requestHeaders: details.requestHeaders });
      if (!details.url.includes(".m3u8") && details.resourceType !== "media")
        return;
      try {
        if (playerIpc.hasStreamMeta(details.url)) return;
        const h = details.requestHeaders || {};
        const get = (n) =>
          h[Object.keys(h).find((k) => k.toLowerCase() === n) || ""] || "";
        let pageUrl = "";
        try {
          pageUrl = details.frame?.url || details.webContents?.getURL() || "";
        } catch {}
        const pageOrigin = /^https?:/.test(pageUrl)
          ? new URL(pageUrl).origin
          : "";
        const meta = {
          referer: get("referer") || details.referrer || pageUrl,
          origin: get("origin") || pageOrigin,
          userAgent: get("user-agent"),
        };
        playerIpc.rememberStreamMeta(details.url, meta);
      } catch {}
    },
  );
  playerSession.webRequest.onBeforeRedirect({ urls: ["*://*/*"] }, (d) => {
    if (d.webContentsId == null)
      streamRelay.followRedirect(d.url, d.redirectURL);
  });
}
playerPartitions.setSetup(setupPlayerSession);

function createWindow() {
  storageIpc.applySecretMigrationIfNeeded();
  downloadsIpc.loadDownloads();
  blockStats.loadBlockStats();

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    // No white flash (§10.4): the theme's --bg from last time, and hidden
    // until the first paint is ready.
    backgroundColor: themesIpc.windowBackground(),
    show: false,
    // Fullscreen by default (Settings → Appearance → Fullscreen). Only ever
    // pass `true`: an explicit `false` makes the window un-fullscreenable
    // on macOS, so the setting / F11 couldn't switch it on later.
    ...(windowPrefs.startFullscreen() ? { fullscreen: true } : {}),
    icon:
      process.platform === "linux"
        ? path.join(__dirname, "public/sized/256x256.png")
        : undefined,
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
    frame: process.platform !== "win32",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      backgroundThrottling: true,
      spellcheck: false,
      // Caps the renderer's V8 heap + exposes gc() for manual GC hints after navigation
      additionalArguments: LOW_RAM
        ? ["--js-flags=--max-old-space-size=256 --expose-gc"]
        : [],
    },
  });

  windowPrefs.attachWindow(mainWindow);

  // Force long-lived disk caching for TMDB images in the default session.
  session.defaultSession.webRequest.onHeadersReceived(
    { urls: ["*://image.tmdb.org/*"] },
    (details, callback) => {
      const headers = { ...details.responseHeaders };
      headers["cache-control"] = ["public, max-age=604800, immutable"]; // 7 days
      delete headers["pragma"];
      delete headers["expires"];
      callback({ responseHeaders: headers });
    },
  );

  // -- Lazy session setup ----------------------------------------------------
  // Player/trailer sessions are configured on the first webview attach or
  // when the pop-out window opens, whichever comes first.

  // Configure the player/trailer sessions BEFORE the guest is created, so the
  // very first player load already has ad blocking + document-start guards.
  // The partition comes from the <webview partition> attribute: player
  // webviews use persist:profile-<id>, trailers persist:trailer. Anything
  // else is refused rather than run unconfigured (no ad blocking).
  mainWindow.webContents.on("will-attach-webview", (event, _prefs, params) => {
    const partition = params.partition;
    if (partition === "persist:trailer") {
      ensureTrailerSession();
    } else if (playerPartitions.isPlayerPartition(partition)) {
      playerPartitions.ensure(partition);
    } else {
      console.warn("[webview] refused unknown partition", partition);
      event.preventDefault();
    }
  });

  // Block popups from webviews, intercept fullscreen, lazy-init sessions
  mainWindow.webContents.on("did-attach-webview", (_, wc) => {
    // Track player webviews for cleanup on player-stopped
    try {
      if (playerPartitions.isPlayerSession(wc.session)) {
        playerWcIds.add(wc.id);
        wc.once("destroyed", () => playerWcIds.delete(wc.id));
        // Per-site CSS (e.g. show only the player on KinoHub)
        siteTweaks.attach(wc);
        // An ad may not navigate the player to another site (Phase 3 WP0)
        installNavGuard(wc, (from, to, o) =>
          console.warn(
            `[player] blocked ${o?.frame ? "an inner frame leaving" : "off-site navigation"}`,
            from,
            "→",
            to,
          ),
        );
      }
    } catch {}

    installPopupHandler(wc);
    wc.on("enter-html-full-screen", () =>
      mainWindow.webContents.send("webview-enter-fullscreen"),
    );
    wc.on("leave-html-full-screen", () => {
      mainWindow.webContents.send("webview-leave-fullscreen");
      windowPrefs.restoreAfterHtmlFullscreen(getMainWindow);
    });
  });

  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.loadFile(path.join(__dirname, "dist/index.html"));

  // Trigger scheduled backup after load
  mainWindow.webContents.once("did-finish-load", () => {
    _bench("renderer loaded");
    const sbSettings = storageIpc.loadScheduledBackupSettings();
    if (storageIpc.shouldRunScheduledBackup(sbSettings)) {
      mainWindow.webContents.send("scheduled-backup-requested");
    }
  });

  // Intercept close if downloads are active
  let closeResponsePending = false;
  mainWindow.on("close", (e) => {
    const running = downloadsIpc
      .getDownloads()
      .filter((d) => d.status === "downloading");
    if (running.length === 0) return;
    e.preventDefault();
    if (closeResponsePending) return;
    closeResponsePending = true;
    mainWindow.webContents.send("confirm-close", { count: running.length });
  });

  ipcMain.on("close-response", (_, confirmed) => {
    closeResponsePending = false;
    if (confirmed) {
      downloadsIpc.killAllDownloads();
      mainWindow.destroy();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
    app.quit();
  });
}

// -- Register all IPC modules --------------------------------------------------
storageIpc.register();
powerIpc.register();
downloadsIpc.register(getMainWindow);
downloaderInstall.register(getMainWindow);
subtitlesIpc.register({
  getDownloads: downloadsIpc.getDownloads,
  saveDownloads: downloadsIpc.saveDownloads,
});
hianimeIpc.register();
playerIpc.register(getMainWindow, {
  writeSecretMigration: storageIpc.writeSecretMigration,
});
blockStats.init(getMainWindow);
discordRpc.register(ipcMain);
libraryIpc.register(getMainWindow);
themesIpc.register(getMainWindow);
registryIpc.register();
sourceDefsIpc.register();
siteTweaks.setHostFor(sourceDefsIpc.hostFor);
windowPrefs.register(getMainWindow);
streamRelay.register({
  metaFor: playerIpc.streamMetaFor,
  isPartition: (p) => {
    if (!playerPartitions.isPlayerPartition(p)) return false;
    playerPartitions.ensure(p); // its hooks let the relay's requests through
    return true;
  },
});

// get-block-stats lives with its data
ipcMain.handle("get-block-stats", () => blockStats.getBlockStats());

// -- Player memory cleanup ---------------------------------------------
// Called by MoviePage / TVPage on component unmount.
// Mutes the tracked player webview WebContents and triggers GC hints.
// The <webview> teardown itself is left to Electron (no manual destroy).
ipcMain.on("player-stopped", () => {
  // Step 1: Only mute the tracked player WebContents. They must NOT be destroyed
  // manually with wc.destroy(): the <webview> element removal in the renderer
  // already tears the guest down cleanly.
  for (const id of playerWcIds) {
    try {
      const wc = webContents.fromId(id);
      if (wc && !wc.isDestroyed()) {
        try {
          wc.setAudioMuted(true);
        } catch {}
      }
    } catch {}
  }
  playerWcIds.clear();

  // Step 2: HTTP/shader cache flushing of the player session was removed on
  // purpose.

  // Step 3: GC hints
  if (typeof global.gc === "function") global.gc();
  const mw = mainWindow;
  if (mw && !mw.isDestroyed()) {
    mw.webContents
      .executeJavaScript("if(typeof gc==='function') gc();")
      .catch(() => {});
  }
});

// -- Desktop notifications -----------------------------------------------------
// Called from the renderer whenever it wants a native OS notification.
ipcMain.handle(
  "show-notification",
  (_event, { title, body, silent = false }) => {
    try {
      if (!Notification.isSupported()) return;
      const n = new Notification({
        title: String(title),
        body: String(body),
        silent,
      });
      n.show();
    } catch {}
  },
);

// -- Picture-in-Picture / Pop-Out window --------------------------------------
// Opens the player URL in a small always-on-top BrowserWindow (full site UI,
// with subtitles and controls). The Main Window closes the stream to avoid duplication.
let pipWindow = null;
let pipUaCustom = false;
let pipPartition = null;
const getPipWindow = () => pipWindow;

ipcMain.handle(
  "open-pip-window",
  (event, { url, title, userAgent, partition }) => {
    if (event.sender !== mainWindow?.webContents) return { ok: false };
    if (!url || url === "about:blank") return { ok: false, reason: "no-url" };
    if (!playerPartitions.isPlayerPartition(partition)) {
      return { ok: false, reason: "bad-partition" };
    }

    // Guarantee tracker/ad blocking is active in the partition before any load
    playerPartitions.ensure(partition);

    // A pop-out from another profile must not reuse this window's session.
    if (pipWindow && !pipWindow.isDestroyed() && pipPartition !== partition) {
      pipWindow.destroy();
      pipWindow = null;
    }
    pipPartition = partition;

    // Per-source UA (null = Electron default). loadURL's userAgent sticks to the
    // WebContents, so always pass the explicit value when reusing the window.
    const loadOpts = {};
    if (typeof userAgent === "string" && userAgent) {
      loadOpts.userAgent = userAgent;
    }

    if (pipWindow && !pipWindow.isDestroyed()) {
      // Drop a previously applied custom UA when the new source uses the default
      if (pipUaCustom && !loadOpts.userAgent) {
        pipWindow.webContents.setUserAgent(app.userAgentFallback);
      }
      pipUaCustom = !!loadOpts.userAgent;
      pipWindow.loadURL(url, loadOpts);
      pipWindow.focus();
      return { ok: true };
    }

    pipWindow = new BrowserWindow({
      width: 640,
      height: 360,
      minWidth: 320,
      minHeight: 180,
      alwaysOnTop: true,
      title: title ? `${title} - Pop-out` : "Pop-out Player",
      backgroundColor: "#000000",
      // Same custom title bar as the main window
      titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "hidden",
      frame: process.platform !== "win32",
      webPreferences: {
        partition,
        nodeIntegration: false,
        contextIsolation: true,
        // Injects the custom title bar and wires window-control IPC
        preload: path.join(__dirname, "popout-preload.js"),
      },
    });

    // Block all popup windows from the streaming site and any nested frames
    installPopupHandler(pipWindow.webContents);
    siteTweaks.attach(pipWindow.webContents);
    installNavGuard(pipWindow.webContents, (from, to, o) =>
      console.warn(
        `[pip] blocked ${o?.frame ? "an inner frame leaving" : "off-site navigation"}`,
        from,
        "→",
        to,
      ),
    );

    // If the site uses <webview> elements (unlikely but safe), block there too
    pipWindow.webContents.on("did-attach-webview", (_, wc) => {
      wc.setWindowOpenHandler(() => ({ action: "deny" }));
    });

    pipUaCustom = !!loadOpts.userAgent;
    pipWindow.loadURL(url, loadOpts);

    // Push maximize state into the popout renderer so the title bar icon updates
    pipWindow.on("maximize", () => {
      if (!pipWindow.isDestroyed())
        pipWindow.webContents.send("popout-window-maximized", true);
    });
    pipWindow.on("unmaximize", () => {
      if (!pipWindow.isDestroyed())
        pipWindow.webContents.send("popout-window-maximized", false);
    });

    const notifyMain = (channel) => {
      const mw = getMainWindow();
      if (mw && !mw.isDestroyed()) mw.webContents.send(channel);
    };

    pipWindow.on("closed", () => {
      pipWindow = null;
      notifyMain("pip-window-closed");
    });

    notifyMain("pip-window-opened");
    return { ok: true };
  },
);

ipcMain.handle("close-pip-window", () => {
  if (pipWindow && !pipWindow.isDestroyed()) pipWindow.close();
});

ipcMain.handle("get-pip-webcontents-id", () => {
  if (pipWindow && !pipWindow.isDestroyed()) return pipWindow.webContents.id;
  return null;
});

// -- Popout window controls (used by popout-preload.js title bar buttons) -----
ipcMain.handle("popout-window-minimize", () => {
  if (pipWindow && !pipWindow.isDestroyed()) pipWindow.minimize();
});
ipcMain.handle("popout-window-toggle-maximize", () => {
  if (!pipWindow || pipWindow.isDestroyed()) return;
  if (pipWindow.isMaximized()) pipWindow.unmaximize();
  else pipWindow.maximize();
});
ipcMain.handle("popout-window-close", () => {
  if (pipWindow && !pipWindow.isDestroyed()) pipWindow.close();
});
ipcMain.handle("popout-window-is-maximized", () => {
  return pipWindow && !pipWindow.isDestroyed()
    ? pipWindow.isMaximized()
    : false;
});

// -- Single-instance lock ------------------------------------------------------
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    _bench("app ready");
    // Filter lists: cached engine now, background refresh when stale.
    adblock.init();
    // FMHY registry: sync now if stale, then every 12 h (Phase 3 WP2).
    registryIpc.init();
    // Signed source definitions: check for a newer bundle (Phase 4 WP1).
    sourceDefsIpc.init();
    // Carry the shared pre-profiles player cookies (captcha clearances…)
    // into each profile once, before any player loads. Bounded so a slow
    // disk can't hold up startup.
    try {
      const ids = libraryIpc
        .getRepo()
        .listProfiles()
        .map((p) => p.id);
      await Promise.race([
        libraryIpc.seedPlayerCookies(ids),
        new Promise((r) => setTimeout(r, 3000)),
      ]);
    } catch (e) {
      console.warn("[startup] cookie seeding skipped:", e.message);
    }
    _bench("player cookies seeded");
    createWindow();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => discordRpc.shutdown());
  app.on("activate", () => {
    if (mainWindow === null) createWindow();
  });
}
