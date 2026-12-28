// Player navigation guard (Phase 3 WP0).
//
// Embed pages carry ads, and some ads navigate the whole player away: Aether
// (2026-12-28) sent the player to an affiliate link on viator.com. Popups
// are already denied (installPopupHandler); this stops the page itself from
// leaving its site. Only page-initiated navigations are checked
// ("will-navigate": scripts, meta refresh, links). The app's own loads
// (setting the webview's src) and server redirects during them are left
// alone, since sources use redirects when they rotate domains.

// Public suffixes with two labels that we're likely to meet; good enough to
// tell "same site" for embed hosts (no PSL dependency).
const TWO_LABEL_SUFFIXES = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "com.au",
  "net.au",
  "co.nz",
  "co.jp",
  "com.br",
  "com.tr",
  "com.mx",
  "co.in",
  "co.za",
  "com.cn",
  "com.tw",
  "com.ar",
  "com.ua",
  "co.kr",
]);

/** "a.b.example.co.uk" → "example.co.uk"; null for non-http(s) or IPs. */
function siteOf(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (/^[\d.]+$/.test(host) || host.includes(":")) return host; // IP: itself
  const labels = host.split(".");
  if (labels.length <= 2) return host;
  const last2 = labels.slice(-2).join(".");
  return TWO_LABEL_SUFFIXES.has(last2) ? labels.slice(-3).join(".") : last2;
}

/**
 * Whether a page-initiated navigation from `fromUrl` to `toUrl` leaves the
 * site. Same site (any subdomain) is fine; about:/data:/blob: targets, or a
 * page that isn't http(s) yet (about:blank), are not ours to judge.
 */
function leavesSite(fromUrl, toUrl) {
  const from = siteOf(fromUrl);
  const to = siteOf(toUrl);
  if (!from || !to) return false;
  return from !== to;
}

/**
 * Installs the guard on a player webContents. `onBlocked(from, to)` is told
 * about each blocked navigation (for logging / the renderer).
 */
function installNavGuard(wc, onBlocked) {
  wc.on("will-navigate", (event, url) => {
    const from = wc.getURL();
    if (leavesSite(from, url)) {
      event.preventDefault();
      onBlocked?.(from, url);
    }
  });
}

module.exports = { siteOf, leavesSite, installNavGuard };
