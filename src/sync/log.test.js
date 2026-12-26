import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseLogChunk, formatLogLine } from "./log.js";
import { createMemoryState } from "./merge.js";

const FIXTURE = fileURLToPath(
  new URL(
    "../../test/fixtures/sync/device-P56IOI7-torn.jsonl",
    import.meta.url,
  ),
);

describe("parseLogChunk", () => {
  it("reads complete lines and stops before a torn final line", () => {
    const buf = readFileSync(FIXTURE);
    const r = parseLogChunk(buf, 0);

    expect(r.records.map((x) => x.record.seq)).toEqual([4182, 4183, 4184]);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].reason).toBe("invalid-json");
    expect(r.partial).toBe(true);

    // nextOffset is the start of the torn line, so it is re-read next pass.
    const tornStart = buf.lastIndexOf(0x0a) + 1;
    expect(r.nextOffset).toBe(tornStart);
    expect(buf.toString("utf8", r.nextOffset)).toMatch(/^\{"v":1/);
  });

  it("resumes from a checkpoint once the torn line is completed", () => {
    const buf = readFileSync(FIXTURE);
    const first = parseLogChunk(buf, 0);

    const completed = Buffer.concat([
      buf.subarray(first.nextOffset),
      Buffer.from('745700,"dev":"P56IOI7","seq":4185}\n'),
    ]);
    const second = parseLogChunk(completed, first.nextOffset);

    expect(second.records).toHaveLength(1);
    expect(second.records[0]).toMatchObject({
      offset: first.nextOffset,
      record: { op: "upsert", entity: "playlists", seq: 4185 },
    });
    expect(second.partial).toBe(false);
    expect(second.nextOffset).toBe(first.nextOffset + completed.length);
  });

  it("uses byte offsets, not string indices, for multi-byte text", () => {
    const line1 = formatLogLine({ name: "Amélie 🎬" });
    const line2 = formatLogLine({ n: 2 });
    const r = parseLogChunk(Buffer.concat([line1, line2]), 100);
    expect(r.records[1].offset).toBe(100 + line1.length);
    expect(r.nextOffset).toBe(100 + line1.length + line2.length);
  });

  it.each([
    ["empty buffer", "", 0, false],
    ["only a partial line", '{"v":1', 0, true],
    ["blank lines are skipped", "\n\n", 0, false],
    ["CRLF endings are tolerated", '{"a":1}\r\n', 1, false],
    ["leading BOM is tolerated", '\uFEFF{"a":1}\n', 1, false],
  ])("%s", (_, text, count, partial) => {
    const r = parseLogChunk(text, 0);
    expect(r.records).toHaveLength(count);
    expect(r.errors).toHaveLength(0);
    expect(r.partial).toBe(partial);
  });

  it("reports non-object JSON lines as errors", () => {
    const r = parseLogChunk('[1,2]\n"str"\nnull\n', 0);
    expect(r.records).toHaveLength(0);
    expect(r.errors.map((e) => e.reason)).toEqual([
      "not-an-object",
      "not-an-object",
      "not-an-object",
    ]);
  });
});

describe("formatLogLine", () => {
  it("emits exactly one newline-terminated line, even for strings with newlines", () => {
    const out = formatLogLine({ name: "a\nb" }).toString("utf8");
    expect(out.endsWith("\n")).toBe(true);
    expect(out.split("\n")).toHaveLength(2);
    expect(parseLogChunk(out).records[0].record.name).toBe("a\nb");
  });
});

describe("fixture end-to-end", () => {
  it("applies the valid records and skips the newer-format one", () => {
    const { records } = parseLogChunk(readFileSync(FIXTURE));
    const s = createMemoryState();
    const results = records.map(({ record }) =>
      s.apply(record, { now: 1_766_745_700_000 }),
    );

    expect(results.map((r) => r.action)).toEqual(["upsert", "delete", "skip"]);
    expect(results[2].reason).toBe("newer-format");
    expect(s.get("watch_state", "p_7a1c|tv:1396:s2e5").data.position_s).toBe(
      1442.5,
    );
    expect(s.tombstone("playlists", "pl_9f32")).toMatchObject({
      ts: 1766745611001,
    });
  });
});
