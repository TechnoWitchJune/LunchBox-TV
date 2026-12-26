// Reader for per-device append-only sync logs (design §16.1.1–16.1.2).
//
// One JSON object per line, UTF-8, "\n"-terminated. A line is only valid if
// it parses AND ends in "\n". A trailing partial line is what file sync
// produces when it copies a log mid-write: stop there and resume from that
// byte offset next pass — never treat it as corrupt.
//
// Offsets are byte offsets into the file (they are persisted as
// sync_checkpoint.byte_offset), so this works on Buffers, not strings.

"use strict";

const NEWLINE = 0x0a;

/**
 * Parse complete records from `buf`, which holds the file's bytes starting at
 * absolute offset `baseOffset` (i.e. what was read from the checkpoint on).
 *
 * @returns {{
 *   records: Array<{ record: object, offset: number }>,
 *   errors:  Array<{ offset: number, reason: string, text: string }>,
 *   nextOffset: number,   // absolute offset to resume from
 *   partial: boolean,     // true if a torn final line was left unread
 * }}
 *
 * A complete line that fails to parse is reported in `errors` and skipped:
 * it can never become valid, and stopping on it would wedge replay of that
 * device forever. Callers quarantine it to sync_rejects.
 */
function parseLogChunk(buf, baseOffset = 0) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf, "utf8");
  const records = [];
  const errors = [];
  let pos = 0;

  while (pos < buf.length) {
    const nl = buf.indexOf(NEWLINE, pos);
    if (nl === -1) break; // torn final line — leave it for next pass

    const offset = baseOffset + pos;
    let text = buf.toString("utf8", pos, nl);
    pos = nl + 1;

    if (text.endsWith("\r")) text = text.slice(0, -1);
    if (offset === 0 && text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    if (text.trim() === "") continue;

    let record;
    try {
      record = JSON.parse(text);
    } catch {
      errors.push({ offset, reason: "invalid-json", text });
      continue;
    }
    if (
      record === null ||
      typeof record !== "object" ||
      Array.isArray(record)
    ) {
      errors.push({ offset, reason: "not-an-object", text });
      continue;
    }
    records.push({ record, offset });
  }

  return {
    records,
    errors,
    nextOffset: baseOffset + pos,
    partial: pos < buf.length,
  };
}

/**
 * Serialise one record as a single log line. Callers must write the returned
 * Buffer with one write() on an O_APPEND descriptor so a line is never
 * interleaved or split by our own process.
 */
function formatLogLine(record) {
  const json = JSON.stringify(record);
  if (json.includes("\n")) {
    // JSON.stringify escapes newlines inside strings, so this is unreachable
    // for plain data — guard anyway, a raw newline would split the record.
    throw new Error("sync log record serialised with a raw newline");
  }
  return Buffer.from(json + "\n", "utf8");
}

module.exports = { parseLogChunk, formatLogLine };
