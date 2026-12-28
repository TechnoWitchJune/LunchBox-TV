// FMHY wiki page parser (design §6): docs/*.md → headings, entries, notes.
//
// Port of fmhy-android pipeline/src/fmhy_pipeline/parse.py (GPL-3.0, same as
// ours; see THIRD_PARTY.md). The rules are theirs; the differences:
// - no markdown-it: a small inline scanner (links, ** markers, escapes,
//   `code`) is all FMHY's bullet lines use;
// - rentry.co/FMHYB64 links are kept as they are (not decoded);
// - entry ids are assigned here (ids.js) rather than by a history database.
//
// Line grammar (fmhy.net):
//   * 🌟 **[Name](url)**, [2](mirror) or [Other](url) - Tag / Tag / [Discord](url)
//   tier marks 🌟 (2) ⭐ (1), kind marks 🌐 (index) ↪ (section link);
//   "[2]" style links are mirrors, " / [Label](url)" are extra links,
//   ", " / " or " start another entry on the same line, " - " starts the
//   description. "* **Note** - …" and "> …" are notes.

"use strict";

const { slugify, anchorTracker } = require("./slug");
const { normalizeUrl, idAssigner } = require("./ids");

const INVISIBLE = /[\u2060\u200b\u200c\ufeff]/g;
const stripInvisible = (s) => s.replace(INVISIBLE, "");

// ── Tier / kind marks ────────────────────────────────────────────────────────

function detectTierAndKind(line) {
  let tier = 0;
  let kind = 0;
  let s = line.trimStart();
  for (let round = 0; round < 2; round++) {
    s = s.trimStart();
    if (tier === 0) {
      if (s.startsWith("🌟")) {
        tier = 2;
        s = s.slice("🌟".length);
        continue;
      }
      if (s.startsWith("⭐")) {
        tier = 1;
        s = s.slice("⭐".length);
        continue;
      }
    }
    if (kind === 0) {
      if (s.startsWith("🌐")) {
        kind = 1;
        s = s.slice("🌐".length).replace(/^\ufe0f/, "");
        continue;
      }
      if (s.startsWith("↪")) {
        kind = 2;
        s = s.slice("↪".length).replace(/^\ufe0f/, "");
        continue;
      }
    }
  }
  return { tier, kind, rest: s.trimStart() };
}

// Leading emoji (and joiners / variation selectors) on an entry name.
const LEADING_EMOJI =
  /^(?:[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{2B00}-\u{2BFF}\u{3030}\u{303D}\u{3297}\u{3299}\u{24C2}\u{25AA}-\u{25FE}\u{2934}\u{2935}]|\u{FE0F}|\u{200D})+/u;
const stripLeadingEmoji = (s) => s.replace(LEADING_EMOJI, "").trimStart();

// ── Inline scanner ───────────────────────────────────────────────────────────

const isEscaped = (text, i) => {
  let n = 0;
  for (let b = i - 1; b >= 0 && text[b] === "\\"; b--) n++;
  return n % 2 === 1;
};

/** A [label](url) starting at i → { label, url, start, end } or null. */
function scanLinkAt(text, i) {
  if (text[i] !== "[" || isEscaped(text, i)) return null;
  if (i > 0 && text[i - 1] === "!" && !isEscaped(text, i - 1)) return null; // image
  let depth = 1;
  let j = i + 1;
  let label = "";
  while (j < text.length && depth > 0) {
    const c = text[j];
    if (c === "\\" && j + 1 < text.length) {
      label += text[j + 1];
      j += 2;
      continue;
    }
    if (c === "[") depth++;
    else if (c === "]" && --depth === 0) {
      j++;
      break;
    }
    label += c;
    j++;
  }
  if (depth !== 0 || text[j] !== "(") return null;
  j++;
  while (j < text.length && /\s/.test(text[j])) j++;
  let parens = 1;
  let url = "";
  let titleQuote = null;
  while (j < text.length) {
    const c = text[j];
    if (c === "\\" && j + 1 < text.length) {
      if (!titleQuote) url += text[j + 1];
      j += 2;
      continue;
    }
    if (titleQuote) {
      if (c === titleQuote) titleQuote = null;
      j++;
      continue;
    }
    if (c === "(") {
      parens++;
      url += c;
    } else if (c === ")") {
      if (--parens === 0) {
        j++;
        break;
      }
      url += c;
    } else if (/\s/.test(c) && parens === 1) {
      while (j + 1 < text.length && /\s/.test(text[j + 1])) j++;
      const q = text[j + 1];
      if (q === '"' || q === "'" || q === "(") {
        titleQuote = q === "(" ? ")" : q;
        j++;
      }
    } else url += c;
    j++;
  }
  if (parens !== 0) return null;
  return { label: plainLabel(label), url: url.trim(), start: i, end: j };
}

// A link label as plain text: no ** / __ / `…`, images → their alt text.
const plainLabel = (s) =>
  s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ");

// HTML tags out (FMHY uses a few, e.g. <br>). A scan, not a regex pass:
// everything from a "<" to the next ">" goes, and so does a stray ">", so
// the result never holds a "<" at all (a single /<[^>]+>/ pass can leave
// one: "<scr<b>ipt>" → "<script>"). FMHY's descriptions are plain text.
function stripTags(s) {
  let out = "";
  let inTag = false;
  for (const c of s) {
    if (c === "<") inTag = true;
    else if (c === ">") inTag = false;
    else if (!inTag) out += c;
  }
  return out;
}

const plainText = (s) =>
  stripTags(s.replace(/\\(.)/g, "$1").replace(/\*\*|__|`/g, ""));

/** Tokens: { type: "text", text } | { type: "link", label, url }. */
function tokenize(text) {
  const out = [];
  let buf = "";
  for (let i = 0; i < text.length;) {
    const link = text[i] === "[" ? scanLinkAt(text, i) : null;
    if (link) {
      if (buf) out.push({ type: "text", text: plainText(buf) });
      buf = "";
      out.push({ type: "link", label: link.label, url: link.url });
      i = link.end;
    } else {
      buf += text[i++];
    }
  }
  if (buf) out.push({ type: "text", text: plainText(buf) });
  return out;
}

const linksOf = (text) => tokenize(text).filter((t) => t.type === "link");
const toPlain = (text) =>
  tokenize(text)
    .map((t) => (t.type === "link" ? t.label : t.text))
    .join("");

// ── Splitting ────────────────────────────────────────────────────────────────

/** Split at `sep` outside [...] and the (...) right after it. */
function splitOutsideLinks(text, sep, { first = false } = {}) {
  const parts = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < text.length;) {
    const ch = text[i];
    if (ch === "[") {
      depth++;
      cur += ch;
      i++;
    } else if (ch === "]") {
      depth = Math.max(0, depth - 1);
      cur += ch;
      i++;
      if (text[i] === "(") {
        const close = text.indexOf(")", i);
        const end = close === -1 ? text.length : close + 1;
        cur += text.slice(i, end);
        i = end;
      }
    } else if (depth === 0 && text.startsWith(sep, i)) {
      parts.push(cur);
      cur = "";
      i += sep.length;
      if (first) {
        parts.push(text.slice(i));
        return parts;
      }
    } else {
      cur += ch;
      i++;
    }
  }
  parts.push(cur);
  return parts;
}

/** HEAD (the links) and DESC (after the first " - " outside links). */
function splitHeadDesc(line) {
  const parts = splitOutsideLinks(line, " - ", { first: true });
  return parts.length === 2 ? parts : [line, ""];
}

// ── HEAD: links → entries ────────────────────────────────────────────────────

const isMirrorLabel = (l) => /^\d+$/.test(l) && Number(l) >= 2;

function headEntries(head, tier, lineKind) {
  const entries = [];
  let cur = null;
  let between = "";
  for (const t of tokenize(head)) {
    if (t.type === "text") {
      between += t.text;
      continue;
    }
    const sep = between;
    between = "";
    if (cur && isMirrorLabel(t.label)) {
      cur.mirrors.push({ label: t.label, url: t.url });
    } else if (cur && (sep.includes(" / ") || sep.trim() === "/")) {
      cur.extra_links.push({ label: t.label, url: t.url });
    } else {
      let kind = 0;
      const lead = t.label.trimStart().slice(0, 2);
      if (lead.includes("🌐") || sep.includes("🌐")) kind = 1;
      else if (lead.includes("↪") || sep.includes("↪")) kind = 2;
      else if (!entries.length && !cur) kind = lineKind;
      if (cur) entries.push(cur);
      cur = {
        name: stripLeadingEmoji(t.label).trim(),
        url: t.url,
        tier,
        kind,
        mirrors: [],
        extra_links: [],
      };
    }
  }
  if (cur) entries.push(cur);
  return entries.filter((e) => e.name && e.url);
}

// ── DESC: tags + extra links ─────────────────────────────────────────────────

const SOCIAL = new Set([
  "discord",
  "github",
  "gitlab",
  "source code",
  "telegram",
  "subreddit",
  "x",
  "mastodon",
  "bluesky",
  ".onion",
  "status",
]);

const cleanSeparators = (s) => {
  let t = s.trim();
  for (;;) {
    const n = t.replace(/^[,/]\s*/, "").replace(/\s*[,/]$/, "");
    if (n === t) break;
    t = n.trim();
  }
  return t.replace(/\s+/g, " ");
};

function parseDesc(desc) {
  if (!desc.trim()) return { description: "", tags: "", extra: [] };
  const tags = [];
  const extra = [];
  for (const raw of splitOutsideLinks(desc, " / ")) {
    const part = raw.trim();
    if (!part) continue;
    if (!part.includes("[")) {
      tags.push(plainText(part));
      continue;
    }
    const toks = tokenize(part);
    const links = toks.filter((t) => t.type === "link");
    const textLeft = toks
      .filter((t) => t.type === "text")
      .map((t) => t.text)
      .join("")
      .trim();
    if (links.length === 1 && !textLeft) {
      extra.push({ label: links[0].label, url: links[0].url });
      continue;
    }
    const social = links.filter((l) =>
      SOCIAL.has(l.label.trim().toLowerCase()),
    );
    if (social.length) {
      for (const l of social) extra.push({ label: l.label, url: l.url });
      const rest = cleanSeparators(
        toks
          .filter(
            (t) =>
              t.type === "text" || !SOCIAL.has(t.label.trim().toLowerCase()),
          )
          .map((t) => (t.type === "link" ? t.label : t.text))
          .join(""),
      );
      if (rest) tags.push(rest);
    } else {
      tags.push(toPlain(part));
    }
  }
  return { description: tags.join(" / "), tags: tags.join("|"), extra };
}

// ── Lines ────────────────────────────────────────────────────────────────────

function parseEntryLine(content, isInlineMore) {
  const { tier, kind, rest } = detectTierAndKind(stripInvisible(content));
  const [head, desc] = splitHeadDesc(rest);
  if (!linksOf(head).length) {
    if (isInlineMore) return null;
    // "Name - [Site](url) / [Other](url)": the name has no link of its own.
    const descLinks = linksOf(desc);
    const name = stripLeadingEmoji(plainText(head)).trim();
    if (!descLinks.length || !name) return null;
    const [, after] = splitHeadDesc(desc);
    const description = after ? toPlain(after).trim() : "";
    return [
      {
        name,
        url: descLinks[0].url,
        tier,
        kind,
        mirrors: [],
        extra_links: descLinks.map((l) => ({ label: l.label, url: l.url })),
        description,
        tags: description,
      },
    ];
  }
  const found = headEntries(head, tier, isInlineMore ? 0 : kind);
  if (!found.length) return null;
  const { description, tags, extra } = parseDesc(desc);
  found[0].extra_links.push(...extra);
  return found.map((e) => ({ ...e, description, tags }));
}

const RULE = /^\s*(\*\*\*|---)\s*$/;
const HEADING = /^(#{1,4})\s+(.*)/;
const BULLET = /^(\s*)([*-])\s+(.*)/s;
const NOTE = /^\*\*Note\*\*\s*-\s*(.*)/s;
const QUOTE = /^>\s*(.*)/s;
const BACK_TO_TOP = /^\[.*\]\(#\S*\)\s*$/;

/**
 * Parse one wiki page.
 * @returns {{ headings, entries, notes, unparsed }}
 *   entries carry id, section_id, heading_id, heading_path, ord, line,
 *   is_inline_more, mirrors and extra_links (arrays).
 */
function parseSection(sectionId, sectionTitle, content) {
  const lines = content.split(/\r?\n/).map(stripInvisible);
  const headings = [];
  const entries = [];
  const notes = [];
  const unparsed = [];
  const uniqueAnchor = anchorTracker();
  const assignId = idAssigner();
  const stack = [];
  let ord = 0;
  let headingOrd = 0;
  let inFence = false;
  let i = 0;

  if (lines[0] !== undefined && /^---\s*$/.test(lines[0])) {
    i = 1;
    while (i < lines.length && !/^---\s*$/.test(lines[i])) i++;
    i++;
  }

  const current = () => stack[stack.length - 1] || null;
  const path = () => [sectionTitle, ...stack.map((h) => h.title)].join(" › ");
  const noteFor = (text) => {
    const h = current();
    notes.push({
      id: `${h ? h.id : sectionId}#n${notes.length}`,
      section_id: sectionId,
      heading_id: h ? h.id : null,
      ord: ord++,
      text_md: text.trim(),
    });
  };
  const addEntries = (found, lineNo, isInlineMore) => {
    const h = current();
    for (const e of found) {
      entries.push({
        id: assignId(normalizeUrl(e.url), sectionId),
        section_id: sectionId,
        heading_id: h ? h.id : null,
        heading_path: path(),
        ord: ord++,
        line: lineNo,
        is_inline_more: isInlineMore ? 1 : 0,
        ...e,
      });
    }
  };

  for (; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    if (/^:::/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || /^\s*</.test(line) || RULE.test(line)) continue;
    if (/back to wiki index/i.test(line) || BACK_TO_TOP.test(line.trim()))
      continue;

    const hm = HEADING.exec(line);
    if (hm) {
      const level = hm[1].length;
      const raw = hm[2].trim();
      // "## ▷ [Educational Downloading](https://…)": the title is the label
      const title = toPlain(raw).replace(/[►▷]/g, "").trim();
      const anchor = uniqueAnchor(slugify(toPlain(raw)));
      while (stack.length && stack[stack.length - 1].level >= level)
        stack.pop();
      const parent = current();
      const h = {
        id: `${sectionId}/${anchor}`,
        section_id: sectionId,
        parent_id: parent ? parent.id : null,
        level,
        title,
        anchor,
        ord: headingOrd++,
      };
      stack.push(h);
      headings.push(h);
      continue;
    }

    const qm = QUOTE.exec(line);
    if (qm) {
      noteFor(qm[1]);
      continue;
    }

    const bm = BULLET.exec(line);
    if (bm) {
      const nm = NOTE.exec(bm[3]);
      if (nm) {
        noteFor(nm[1]);
        continue;
      }
      const found = parseEntryLine(bm[3], false);
      if (found) addEntries(found, lineNo, false);
      else unparsed.push(line.trimEnd());
      continue;
    }

    // A paragraph line with links: comma-separated "more" entries.
    const stripped = line.trim();
    if (stripped && linksOf(stripped).length) {
      const found = parseEntryLine(stripped, true);
      if (found) addEntries(found, lineNo, true);
      else unparsed.push(line.trimEnd());
    }
  }
  return { headings, entries, notes, unparsed };
}

module.exports = {
  parseSection,
  // for tests
  detectTierAndKind,
  splitHeadDesc,
  tokenize,
  parseEntryLine,
};
