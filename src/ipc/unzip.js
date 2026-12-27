// ── Minimal zip extractor ─────────────────────────────────────────────────────
// Enough for the downloader's release zips (design §17.5 / phase-1.5 notes):
// stored + deflate entries, Unix permissions (executables) and symlinks
// (PyInstaller's macOS build links _internal/Python into its framework).
// Node has no unzip, and Linux machines often lack the `unzip` command.
//
// Refuses: zip64, encryption, entries escaping the destination (zip-slip),
// and symlinks pointing outside it.

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;
const S_IFDIR = 0o040000;

function findEocd(buf) {
  // The end-of-central-directory record sits in the last 22 + 65535 bytes.
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  throw new Error("Not a zip file");
}

/** Parse the central directory: [{ name, method, size, csize, offset, mode, flags }]. */
function listEntries(buf) {
  const e = findEocd(buf);
  const count = buf.readUInt16LE(e + 10);
  const cdOffset = buf.readUInt32LE(e + 16);
  if (count === 0xffff || cdOffset === 0xffffffff)
    throw new Error("zip64 is not supported");
  const out = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== CEN_SIG) throw new Error("Corrupt zip");
    const madeBy = buf.readUInt16LE(p + 4) >> 8; // 3 = Unix
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const external = buf.readUInt32LE(p + 38);
    const offset = buf.readUInt32LE(p + 42);
    if (csize === 0xffffffff || size === 0xffffffff || offset === 0xffffffff)
      throw new Error("zip64 is not supported");
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    out.push({
      name,
      method,
      size,
      csize,
      offset,
      flags,
      mode: madeBy === 3 ? external >>> 16 : 0,
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function entryData(buf, ent) {
  if (ent.flags & 0x1) throw new Error("Encrypted zips are not supported");
  const p = ent.offset;
  if (buf.readUInt32LE(p) !== LOC_SIG) throw new Error("Corrupt zip");
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const raw = buf.subarray(start, start + ent.csize);
  if (ent.method === 0) return raw;
  if (ent.method === 8) return zlib.inflateRawSync(raw);
  throw new Error(`Unsupported zip compression (${ent.method})`);
}

/** Resolve an entry name inside `dest`, or throw (zip-slip). */
function safeJoin(dest, name) {
  const norm = name.replace(/\\/g, "/");
  if (norm.startsWith("/") || /^[a-zA-Z]:/.test(norm))
    throw new Error(`Unsafe path in zip: ${name}`);
  const full = path.resolve(dest, norm);
  const root = path.resolve(dest) + path.sep;
  if (full !== path.resolve(dest) && !full.startsWith(root))
    throw new Error(`Unsafe path in zip: ${name}`);
  return full;
}

/** Extract `buf` (a zip) into `dest`, which is created if needed. */
function extractZip(buf, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const root = path.resolve(dest) + path.sep;
  const links = [];
  for (const ent of listEntries(buf)) {
    const full = safeJoin(dest, ent.name);
    const type = ent.mode & S_IFMT;
    if (ent.name.endsWith("/") || type === S_IFDIR) {
      fs.mkdirSync(full, { recursive: true });
      continue;
    }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const data = entryData(buf, ent);
    if (data.length !== ent.size) throw new Error("Corrupt zip entry");
    if (type === S_IFLNK) {
      // Create links last, after their targets exist.
      links.push({ full, target: data.toString("utf8") });
      continue;
    }
    fs.writeFileSync(full, data);
    const perm = ent.mode & 0o777;
    if (perm && process.platform !== "win32") fs.chmodSync(full, perm);
  }
  for (const { full, target } of links) {
    const resolved = path.resolve(path.dirname(full), target);
    if (path.isAbsolute(target) || !resolved.startsWith(root))
      throw new Error(`Unsafe symlink in zip: ${target}`);
    if (process.platform === "win32") {
      // Windows builds don't use links; copy the target if one shows up.
      if (fs.existsSync(resolved))
        fs.cpSync(resolved, full, { recursive: true });
    } else {
      fs.rmSync(full, { force: true });
      fs.symlinkSync(target, full);
    }
  }
}

module.exports = { extractZip, listEntries, safeJoin };
