// ── Site tweaks ───────────────────────────────────────────────────────────────
// Per-host CSS that is injected into the player webview (and the pop-out
// window) to strip a streaming site down to just its player.
//
// Add a new entry to SITE_RULES to tweak another site. `hosts` matches the
// hostname itself and all its subdomains; `source` also matches wherever
// that source currently lives (its definition's base_url, so a rotated or
// hand-set domain keeps its tweaks). Optional `js` runs in the page's
// main frame as soon as each navigation commits (site preferences etc.).

// Builds the CSS that hides the whole page except `selector`, which then fills
// the entire view on a black background.
function onlyElementCss(selector) {
  return `
    html, body {
      overflow: hidden !important;
      background: #000 !important;
    }
    /* Hide everything ... */
    body * {
      visibility: hidden !important;
    }
    /* ... except the target element and its content */
    ${selector},
    ${selector} * {
      visibility: visible !important;
    }
    /* Let the target fill the whole view */
    ${selector} {
      position: fixed !important;
      inset: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      max-width: none !important;
      margin: 0 !important;
      z-index: 2147483647 !important;
      background: #000 !important;
      overflow: auto !important;
    }
  `;
}

// Builds the CSS that simply hides the given selectors.
function hideCss(...selectors) {
  return `${selectors.join(",\n")} { display: none !important; }`;
}

// movie-web / P-Stream forks (Aether) load their pop-under and fake-captcha
// ad scripts only while the persisted `enableAds` preference is on (their own
// /noads route turns it off). Turn it off before the app reads it; if the ads
// already got in on this first load, reload once without them.
const MW_NO_ADS_JS = `(() => {
  try {
    const key = "__MW::preferences";
    const saved = JSON.parse(localStorage.getItem(key) || "null") || { state: {}, version: 0 };
    if (saved.state && saved.state.enableAds === false) return;
    saved.state = { ...(saved.state || {}), enableAds: false };
    localStorage.setItem(key, JSON.stringify(saved));
    if (document.getElementById("profiton-pops-script") || document.getElementById("shuffle-script")) location.reload();
  } catch {}
})()`;

const SITE_RULES = [
  {
    // KinoHub: player picker + player only
    source: "kinohub",
    hosts: ["on.kinohub.vip"],
    css: onlyElementCss("section.player_section"),
  },
  {
    source: "aether",
    hosts: ["aether.st", "aether.ist"],
    js: MW_NO_ADS_JS,
    css: hideCss(
      "div:has(> .top-content)",
      // top bar
      ".top-content",
      // Episode selector
      '[id="__overlayRouter::episodes"]',
      '[id="__overlayRouter::episodes"] + button',
      // Back to home button
      'a.tabbable[class*="cancelHover"]',
      // Skip to next episode button
      'button.tabbable.p-2.rounded-full:has(> span.text-xl > svg[width="18"][height="18"])',
    ),
  },

  // VidSrc on vsembed.su (until 2026-12-31): an invisible full-page div at the
  // top z-index swallows the first click for a pop-under (the window is
  // denied, so the click just vanishes). The source moved to vidsrc.to, whose
  // player has no such div; kept for anyone with a domain override back.
  {
    source: "vidsrc",
    hosts: ["vsembed.su"],
    css: hideCss("#dontfoid"),
  },

  // try to remove popup ads (doesnt really work)
  {
    source: "vidnest",
    hosts: ["vidnest.org", "vidnest.fun"],
    css: hideCss(".popup-selector", "#overlay-id"),
  },
  {
    source: "frembed",
    hosts: ["frembed.uno"],
    css: hideCss(".popup-selector"),
  },
];

let hostFor = () => null;
/** (sourceId) => current hostname | null, from the source definitions. */
function setHostFor(fn) {
  hostFor = typeof fn === "function" ? fn : () => null;
}

function findRule(url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  const matches = (h) => !!h && (host === h || host.endsWith("." + h));
  return (
    SITE_RULES.find(
      (rule) =>
        rule.hosts.some(matches) ||
        (rule.source && matches(hostFor(rule.source))),
    ) ?? null
  );
}

/**
 * Attach the tweaks to a player webContents (webview or pop-out window).
 * CSS is (re)inserted after every navigation of the main frame.
 */
function attach(wc) {
  if (!wc || wc.isDestroyed()) return;

  const apply = () => {
    try {
      if (wc.isDestroyed()) return;
      const rule = findRule(wc.getURL());
      if (!rule) return;
      // "user" origin: !important beats the site's own !important rules
      if (rule.css)
        wc.insertCSS(rule.css, { cssOrigin: "user" }).catch(() => {});
      if (rule.js) wc.executeJavaScript(rule.js).catch(() => {});
    } catch {}
  };

  // Early (right after the navigation committed) to avoid a visible flash,
  // plus dom-ready / in-page navigation as fallbacks (SPA route changes).
  wc.on("did-frame-navigate", (_e, _url, _code, _text, isMainFrame) => {
    if (isMainFrame) apply();
  });
  wc.on("dom-ready", apply);
  wc.on("did-navigate-in-page", apply);
}

module.exports = { attach, findRule, setHostFor, SITE_RULES, MW_NO_ADS_JS };
