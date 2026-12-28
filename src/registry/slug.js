// VitePress-compatible heading anchors, as fmhy.net makes them.
// Port of fmhy-android pipeline/src/fmhy_pipeline/slug.py (GPL-3.0).

"use strict";

const isPrefixEmoji = (cp) =>
  (cp >= 0x1f300 && cp <= 0x1faff) ||
  (cp >= 0x2600 && cp <= 0x27bf) ||
  (cp >= 0xfe00 && cp <= 0xfe0f) ||
  (cp >= 0x2190 && cp <= 0x21ff) ||
  (cp >= 0x2300 && cp <= 0x23ff) ||
  (cp >= 0x2b00 && cp <= 0x2bff) ||
  (cp >= 0x3000 && cp <= 0x303f);

/** Drop ► / ▷ markers and leading emoji. */
function stripTitlePrefix(title) {
  const chars = [...title.replace(/[►▷]/g, "")];
  let i = 0;
  while (i < chars.length && isPrefixEmoji(chars[i].codePointAt(0))) i++;
  return chars.slice(i).join("").trimStart();
}

// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u001f\u007f-\u009f]/g;
const SEP = /[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'‘’“”<>,.?/]+/g;

function slugify(title) {
  let s = stripTitlePrefix(title)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(CTRL, "")
    .replace(SEP, "-")
    .replace(/^-+|-+$/g, "");
  if (/^\d/.test(s)) s = "_" + s;
  return s.toLowerCase();
}

/** Duplicate anchors within a page get -1, -2, … */
function anchorTracker() {
  const seen = new Map();
  return (anchor) => {
    if (!seen.has(anchor)) {
      seen.set(anchor, 0);
      return anchor;
    }
    const n = seen.get(anchor) + 1;
    seen.set(anchor, n);
    return `${anchor}-${n}`;
  };
}

module.exports = { slugify, stripTitlePrefix, anchorTracker };
