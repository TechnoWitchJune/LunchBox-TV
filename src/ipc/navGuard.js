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

// ── Inner frames (2027-01-01) ─────────────────────────────────────────────
// Players sit in frames inside frames, and an ad can take over one of those
// (VidSrc: player.vidmario.net sent its own frame to a click tracker).
// Players load their frames by the parent setting the src, so that's always
// allowed. Blocked: a frame already showing a web page that navigates
// itself (or is navigated by a frame inside it) to a site that is neither
// its own nor the top page's. Measured on 12 player pages with clicks: it
// caught the takeover and blocked nothing else.

const sameFrame = (a, b) =>
  !!a && !!b && a.processId === b.processId && a.routingId === b.routingId;

/** Is `f` the frame `anc` or inside it? */
function within(f, anc) {
  for (let x = f, n = 0; x && n < 32; x = x.parent, n++)
    if (sameFrame(x, anc)) return true;
  return false;
}

/**
 * Whether an inner-frame navigation is an ad taking the frame over.
 * @param o.fromUrl  what the frame shows now
 * @param o.toUrl    where it's going
 * @param o.topUrl   the top page
 * @param o.bySelf   the frame itself (or one inside it) started it
 */
function framesAway({ fromUrl, toUrl, topUrl, bySelf }) {
  if (!bySelf) return false;
  const from = siteOf(fromUrl);
  const to = siteOf(toUrl);
  if (!from || !to) return false; // a new / blank frame, or a non-web target
  return to !== from && to !== siteOf(topUrl);
}

/**
 * Installs the guard on a player webContents. `onBlocked(from, to, o)` is
 * told about each blocked navigation (o.frame: an inner frame's).
 */
function installNavGuard(wc, onBlocked) {
  wc.on("will-navigate", (event, url) => {
    const from = wc.getURL();
    if (leavesSite(from, url)) {
      event.preventDefault();
      onBlocked?.(from, url);
    }
  });
  wc.on("will-frame-navigate", (event) => {
    if (event.isMainFrame) return; // will-navigate has it
    const frame = event.frame;
    let fromUrl = "";
    try {
      fromUrl = frame?.url || "";
    } catch {}
    const ini = event.initiator;
    if (
      framesAway({
        fromUrl,
        toUrl: event.url,
        topUrl: wc.getURL(),
        bySelf: !!ini && !!frame && within(ini, frame),
      })
    ) {
      event.preventDefault();
      onBlocked?.(fromUrl, event.url, { frame: true });
    }
  });
}

module.exports = { siteOf, leavesSite, framesAway, installNavGuard };
