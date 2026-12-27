// Pure text editing for the on-screen keyboard (Phase 2 WP5). The OSK keeps
// its own caret, so this works for any field, typed blind from the couch.

/**
 * @param state { value: string, caret: number }
 * @param key   a character, or "backspace" | "space" | "left" | "right" |
 *              "clear" | "home" | "end"
 * @param opts  { maxLength?: number, filter?: (ch) => string | null }
 *              filter maps a typed char to what's inserted (or null to drop
 *              it): e.g. base32 pairing codes upper-case and drop the rest.
 * @returns     the new { value, caret }
 */
export function applyKey(state, key, opts = {}) {
  const value = state.value ?? "";
  const caret = Math.max(
    0,
    Math.min(state.caret ?? value.length, value.length),
  );
  switch (key) {
    case "backspace":
      if (caret === 0) return { value, caret };
      return {
        value: value.slice(0, caret - 1) + value.slice(caret),
        caret: caret - 1,
      };
    case "left":
      return { value, caret: Math.max(0, caret - 1) };
    case "right":
      return { value, caret: Math.min(value.length, caret + 1) };
    case "home":
      return { value, caret: 0 };
    case "end":
      return { value, caret: value.length };
    case "clear":
      return { value: "", caret: 0 };
    case "space":
      return insert(value, caret, " ", opts);
    default:
      return insert(value, caret, key, opts);
  }
}

function insert(value, caret, text, { maxLength, filter } = {}) {
  let ch = text;
  if (filter)
    ch = [...text]
      .map(filter)
      .filter((c) => c != null)
      .join("");
  if (!ch) return { value, caret };
  if (maxLength != null && value.length + ch.length > maxLength)
    return { value, caret };
  return {
    value: value.slice(0, caret) + ch + value.slice(caret),
    caret: caret + ch.length,
  };
}

/** Pairing codes (§16.1): RFC 4648 base32, with Syncthing's typo fixes. */
export function base32Filter(ch) {
  const c = ch.toUpperCase();
  const fixed = { 0: "O", 1: "I", 8: "B" }[c] || c;
  return /^[A-Z2-7]$/.test(fixed) ? fixed : null;
}
