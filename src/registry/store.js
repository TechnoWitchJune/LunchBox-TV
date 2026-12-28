// Applying a parsed FMHY page to registry.db, and reading it back.
//
// Entries are keyed by their URL-derived id, never by position, so FMHY's
// daily rotation bot (it FIFO-rotates the starred Stream Aggregators) only
// updates `ord` / `line` and logs nothing. The `changes` feed is derived by
// comparing successive syncs (fmhy-android derives it from git history on a
// server; we have no server):
//   added / removed; url_changed (same name + heading, new URL: keeps its id
//   through `aliases`); moved (heading); renamed; starred / unstarred;
//   edited (description, tags, mirrors, extra links).
//
// Guards (§6.4): an update that would keep < 70% of the current entries,
// or has < 200 entries or < 6 headings, is rejected and nothing is written.

"use strict";

const GUARDS = { minKept: 0.7, minEntries: 200, minHeadings: 6 };

const json = (v) => JSON.stringify(v || []);
const lower = (s) => (s || "").toLowerCase();

function tx(db, fn) {
  db.exec("BEGIN");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Why `parsed` may not replace what we have, or null. */
function guardFailure(parsed, previousIds) {
  const n = parsed.entries.length;
  if (n < GUARDS.minEntries) return `only ${n} entries`;
  if (parsed.headings.length < GUARDS.minHeadings)
    return `only ${parsed.headings.length} headings`;
  if (previousIds.size) {
    const ids = new Set(parsed.entries.map((e) => e.id));
    let kept = 0;
    for (const id of previousIds) if (ids.has(id)) kept++;
    const ratio = kept / previousIds.size;
    if (ratio < GUARDS.minKept)
      return `would keep only ${Math.round(ratio * 100)}% of entries`;
  }
  return null;
}

/**
 * Replace one section with a parsed page.
 * @param parsed  parse.parseSection() output
 * @param opts    { section: {id,title,file,ord}, rev, now (unix s) }
 * @returns { ok: true, changes: [...], counts } | { ok: false, reason }
 */
function applySection(db, parsed, { section, rev, now }) {
  const prevRows = db
    .prepare("SELECT * FROM entries WHERE section_id = ?")
    .all(section.id);
  const prev = new Map(prevRows.map((r) => [r.id, r]));
  const aliases = new Map(
    db
      .prepare("SELECT id, to_id FROM aliases")
      .all()
      .map((r) => [r.id, r.to_id]),
  );

  // Ids we've seen before under another URL keep their old id.
  const entries = parsed.entries.map((e) =>
    aliases.has(e.id) ? { ...e, id: aliases.get(e.id) } : e,
  );
  const failure = guardFailure({ ...parsed, entries }, new Set(prev.keys()));
  if (failure) return { ok: false, reason: failure };

  const headingTitle = new Map(parsed.headings.map((h) => [h.id, h.title]));
  const cur = new Map(entries.map((e) => [e.id, e]));
  const changes = [];
  const log = (kind, e, detail = "") =>
    changes.push({
      ts: now,
      kind,
      entry_id: e.id,
      section_id: section.id,
      name: e.name,
      url: e.url,
      detail,
      rev,
    });

  // URL changes: a removed and an added entry with the same name under the
  // same heading are one entry whose URL moved.
  const newAliases = [];
  if (prev.size) {
    const removed = [...prev.values()].filter((r) => !cur.has(r.id));
    const added = entries.filter((e) => !prev.has(e.id));
    const byKey = new Map();
    for (const r of removed) byKey.set(`${lower(r.name)}|${r.heading_id}`, r);
    for (const e of added) {
      const old = byKey.get(`${lower(e.name)}|${e.heading_id}`);
      if (!old) continue;
      byKey.delete(`${lower(e.name)}|${e.heading_id}`);
      newAliases.push([e.id, old.id]);
      cur.delete(e.id);
      const moved = { ...e, id: old.id };
      cur.set(old.id, moved);
      log("url_changed", moved, old.url);
    }
  }

  return tx(db, () => {
    db.prepare(
      "INSERT INTO sections(id, title, file, ord) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(id) DO UPDATE SET title = excluded.title, file = excluded.file, ord = excluded.ord",
    ).run(section.id, section.title, section.file, section.ord ?? 0);

    db.prepare("DELETE FROM headings WHERE section_id = ?").run(section.id);
    const insH = db.prepare(
      "INSERT INTO headings(id, section_id, parent_id, level, title, anchor, ord) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    for (const h of parsed.headings)
      insH.run(
        h.id,
        section.id,
        h.parent_id,
        h.level,
        h.title,
        h.anchor,
        h.ord,
      );

    db.prepare("DELETE FROM notes WHERE section_id = ?").run(section.id);
    const insN = db.prepare(
      "INSERT OR REPLACE INTO notes(id, section_id, heading_id, ord, text_md) VALUES (?, ?, ?, ?, ?)",
    );
    for (const n of parsed.notes)
      insN.run(n.id, section.id, n.heading_id, n.ord, n.text_md);

    const insE = db.prepare(
      `INSERT INTO entries(id, section_id, heading_id, ord, name, url, description, tags, heading_path,
         tier, kind, line, is_inline_more, mirrors, extra_links, first_seen, last_changed, starred_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const updE = db.prepare(
      `UPDATE entries SET heading_id = ?, ord = ?, name = ?, url = ?, description = ?, tags = ?,
         heading_path = ?, tier = ?, kind = ?, line = ?, is_inline_more = ?, mirrors = ?,
         extra_links = ?, last_changed = ?, starred_at = ? WHERE id = ?`,
    );
    const delE = db.prepare("DELETE FROM entries WHERE id = ?");

    for (const e of cur.values()) {
      const old = prev.get(e.id);
      const mirrors = json(e.mirrors);
      const extra = json(e.extra_links);
      if (!old) {
        insE.run(
          e.id,
          section.id,
          e.heading_id,
          e.ord,
          e.name,
          e.url,
          e.description || "",
          e.tags || "",
          e.heading_path || "",
          e.tier,
          e.kind,
          e.line || 0,
          e.is_inline_more || 0,
          mirrors,
          extra,
          now,
          now,
          e.tier >= 1 ? now : null,
        );
        if (prev.size) log("added", e);
        continue;
      }
      let changed = false;
      let starredAt = old.starred_at;
      if (old.heading_id !== e.heading_id) {
        log("moved", e, headingTitle.get(old.heading_id) || old.heading_path);
        changed = true;
      }
      if (lower(old.name) !== lower(e.name)) {
        log("renamed", e, old.name);
        changed = true;
      }
      if (e.tier >= 1 && old.tier === 0) {
        log("starred", e);
        starredAt = now;
        changed = true;
      } else if (e.tier === 0 && old.tier >= 1) {
        log("unstarred", e);
        changed = true;
      }
      if (
        old.description !== (e.description || "") ||
        old.tags !== (e.tags || "") ||
        old.mirrors !== mirrors ||
        old.extra_links !== extra
      ) {
        // Not for url_changed, which already logged.
        if (old.url === e.url) log("edited", e);
        changed = true;
      }
      if (old.url !== e.url) changed = true;
      updE.run(
        e.heading_id,
        e.ord,
        e.name,
        e.url,
        e.description || "",
        e.tags || "",
        e.heading_path || "",
        e.tier,
        e.kind,
        e.line || 0,
        e.is_inline_more || 0,
        mirrors,
        extra,
        changed ? now : old.last_changed,
        starredAt,
        e.id,
      );
    }
    for (const old of prev.values()) {
      if (cur.has(old.id)) continue;
      delE.run(old.id);
      log("removed", old);
    }

    const insA = db.prepare(
      "INSERT OR REPLACE INTO aliases(id, to_id) VALUES (?, ?)",
    );
    for (const [from, to] of newAliases) insA.run(from, to);

    const insC = db.prepare(
      `INSERT OR IGNORE INTO changes(ts, kind, entry_id, section_id, name, url, detail, rev)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const c of changes)
      insC.run(
        c.ts,
        c.kind,
        c.entry_id,
        c.section_id,
        c.name,
        c.url,
        c.detail,
        c.rev,
      );

    return {
      ok: true,
      changes,
      counts: { entries: cur.size, headings: parsed.headings.length },
    };
  });
}

/** Replace the unsafe-domain list; refuses an empty or tiny one. */
function applyUnsafe(db, pairs) {
  if (pairs.length < 50)
    return { ok: false, reason: `only ${pairs.length} unsafe domains` };
  return tx(db, () => {
    db.exec("DELETE FROM unsafe_domains");
    const ins = db.prepare(
      "INSERT OR REPLACE INTO unsafe_domains(domain, reason) VALUES (?, ?)",
    );
    for (const [d, r] of pairs) ins.run(d, r || "");
    return { ok: true, count: pairs.length };
  });
}

function getMeta(db, key) {
  return (
    db.prepare("SELECT value FROM meta WHERE key = ?").get(key)?.value ?? null
  );
}
function setMeta(db, key, value) {
  db.prepare(
    "INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, String(value));
}

const rowOut = (r) => ({
  ...r,
  mirrors: JSON.parse(r.mirrors || "[]"),
  extra_links: JSON.parse(r.extra_links || "[]"),
});

/** Headings of a section as a tree-ready flat list. */
function listHeadings(db, sectionId) {
  return db
    .prepare(
      `SELECT h.*, (SELECT COUNT(*) FROM entries e WHERE e.heading_id = h.id) AS entry_count
       FROM headings h WHERE section_id = ? ORDER BY ord`,
    )
    .all(sectionId);
}

/** Entries under a heading, best first (🌟, ⭐, plain), then page order. */
function listEntries(db, headingId, { limit = 500 } = {}) {
  return db
    .prepare(
      `SELECT * FROM entries WHERE heading_id = ? ORDER BY tier DESC, ord LIMIT ?`,
    )
    .all(headingId, limit)
    .map(rowOut);
}

/**
 * Search: the words as a phrase first ("p-stream" → "p stream"), then all
 * the words anywhere; the last word matches as a prefix, one-letter words
 * only whole. Substring (trigram) fallback when neither finds anything.
 */
function search(db, q, { limit = 50 } = {}) {
  const terms = String(q || "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  if (!terms) return [];
  const words = db.prepare(
    `SELECT e.* FROM fts_words f JOIN entries e ON e.num = f.rowid
     WHERE fts_words MATCH ? ORDER BY bm25(fts_words, 10, 3, 1, 2, 1), e.tier DESC LIMIT ?`,
  );
  const tok = (t, last) => (last && t.length > 1 ? `"${t}"*` : `"${t}"`);
  const queries = [];
  if (terms.length > 1) queries.push(`"${terms.join(" ")}"*`);
  queries.push(terms.map((t, i) => tok(t, i === terms.length - 1)).join(" "));
  const seen = new Set();
  const out = [];
  for (const m of queries) {
    for (const r of words.all(m, limit)) {
      if (seen.has(r.num) || out.length >= limit) continue;
      seen.add(r.num);
      out.push(r);
    }
  }
  if (!out.length && terms.join("").length >= 3) {
    out.push(
      ...db
        .prepare(
          `SELECT e.* FROM fts_tri f JOIN entries e ON e.num = f.rowid
           WHERE fts_tri MATCH ? ORDER BY e.tier DESC LIMIT ?`,
        )
        .all(`"${terms.join(" ")}"`, limit),
    );
  }
  return out.map(rowOut);
}

function recentChanges(db, { limit = 100 } = {}) {
  return db
    .prepare("SELECT * FROM changes ORDER BY ts DESC, id DESC LIMIT ?")
    .all(limit);
}

/** The unsafe-list domain that covers `host` (itself or a parent), or null. */
function unsafeFor(db, host) {
  const labels = String(host || "")
    .toLowerCase()
    .split(".");
  const stmt = db.prepare(
    "SELECT domain, reason FROM unsafe_domains WHERE domain = ?",
  );
  for (let i = 0; i < labels.length - 1; i++) {
    const hit = stmt.get(labels.slice(i).join("."));
    if (hit) return hit;
  }
  return null;
}

module.exports = {
  GUARDS,
  applySection,
  applyUnsafe,
  getMeta,
  setMeta,
  listHeadings,
  listEntries,
  search,
  recentChanges,
  unsafeFor,
};
