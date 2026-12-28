// Source health (design §6.4 source_health, Phase 3 WP6).
//
// A quick liveness check of FMHY sites, never a playback attempt: one GET
// of the site's address (headers only, body cancelled), in parallel, with a
// short timeout. Run only for the handful of sites about to be offered
// (Tier 5), and cached, so nothing is contacted in the background.
//   ok          answered < 2.5 s
//   slow        answered, but slowly
//   cf_blocked  Cloudflare challenge (usually passes in the player)
//   http_error  HTTP error, or no answer within the timeout
//   dns_fail    the name doesn't resolve (domain gone)
//   unsafe      on FMHY's unsafe list

"use strict";

const SLOW_MS = 2500;
const TIMEOUT_MS = 5000;
const CONCURRENCY = 12;
const FRESH_S = 6 * 3600;

function classify({ status, headers, error, ms }) {
  if (error) {
    const m = String(error);
    if (/NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN|NAME_RESOLUTION/i.test(m))
      return "dns_fail";
    return "http_error";
  }
  const h = (k) => (headers?.get ? headers.get(k) : headers?.[k]) || "";
  if (
    (status === 403 || status === 503) &&
    (h("cf-mitigated") || /cloudflare/i.test(h("server")))
  )
    return "cf_blocked";
  if (status >= 400) return "http_error";
  return ms > SLOW_MS ? "slow" : "ok";
}

async function probeOne(
  fetchImpl,
  url,
  { timeoutMs = TIMEOUT_MS, now = Date.now } = {},
) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const t0 = now();
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      redirect: "follow",
      signal: ctl.signal,
    });
    const ms = now() - t0;
    try {
      res.body?.cancel?.();
    } catch {}
    return {
      status: classify({ status: res.status, headers: res.headers, ms }),
      ms,
    };
  } catch (err) {
    return {
      status: classify({ error: err?.message || err, ms: now() - t0 }),
      ms: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Health for entry ids: cached rows when fresh, else probed now (in
 * parallel). @returns { [entryId]: status }
 */
async function healthFor(
  db,
  ids,
  fetchImpl,
  {
    unsafeFor = () => null,
    nowS = () => Math.floor(Date.now() / 1000),
    ...opts
  } = {},
) {
  const out = {};
  const get = db.prepare(
    "SELECT status, last_probe FROM source_health WHERE entry_id = ?",
  );
  const entry = db.prepare("SELECT id, url FROM entries WHERE id = ?");
  const todo = [];
  for (const id of ids.slice(0, 40)) {
    const e = entry.get(id);
    if (!e) continue;
    if (unsafeFor(e.url)) {
      out[id] = "unsafe";
      continue;
    }
    const row = get.get(id);
    if (row && nowS() - row.last_probe < FRESH_S) out[id] = row.status;
    else todo.push(e);
  }
  const put = db.prepare(
    `INSERT INTO source_health(entry_id, last_probe, status, latency_ms, fail_streak)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(entry_id) DO UPDATE SET last_probe = excluded.last_probe, status = excluded.status,
       latency_ms = excluded.latency_ms,
       fail_streak = CASE WHEN excluded.status IN ('ok','slow','cf_blocked') THEN 0 ELSE source_health.fail_streak + 1 END`,
  );
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const e = todo[next++];
      const r = await probeOne(fetchImpl, e.url, opts);
      out[e.id] = r.status;
      const bad = !["ok", "slow", "cf_blocked"].includes(r.status);
      try {
        put.run(e.id, nowS(), r.status, r.ms, bad ? 1 : 0);
      } catch {}
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker),
  );
  return out;
}

module.exports = { classify, probeOne, healthFor, FRESH_S };
