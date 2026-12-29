/**
 * Zero-dependency reader for the bundled Agsoft cover archive (public/img/ag-covers.zip).
 *
 * The archive is read once at startup and kept in memory. Individual WebP entries are
 * returned straight from that buffer (stored entries are zero-copy slices; deflated
 * entries are inflated on demand with node:zlib as a fallback).
 *
 * A missing or corrupt archive never crashes the app: a warning is logged, the store is
 * empty, and callers keep using the existing fallback artwork.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const MAX_CODE_LEN = 64;
const CODE_RE = /^[A-Za-z0-9_-]{1,64}$/;

const DEFAULT_ZIP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'img', 'ag-covers.zip');

/** Parse a ZIP buffer's central directory into Map<lowercase name, entry>. Supports methods 0 and 8. */
export function parseZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('file too small to be a zip archive');

  // Locate the End Of Central Directory record (it sits in the last 22 + 65535 bytes).
  let eocd = -1;
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd === -1) throw new Error('end of central directory not found');

  const totalEntries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported');
  }
  if (cdOffset + cdSize > buf.length) throw new Error('central directory is out of bounds');

  const entries = new Map();
  let p = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CENTRAL_SIG) throw new Error('corrupt central directory entry');
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const uncompressedSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    if (p + 46 + nameLen + extraLen + commentLen > buf.length) throw new Error('truncated central directory entry');
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    if (!name || name.endsWith('/')) continue;
    if (method !== 0 && method !== 8) continue;

    // Resolve the data offset from the local file header (its name/extra lengths can differ).
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOCAL_SIG) {
      throw new Error('corrupt local file header for ' + name);
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataOffset = localOffset + 30 + localNameLen + localExtraLen;
    if (dataOffset + compressedSize > buf.length) throw new Error('entry data out of bounds for ' + name);

    entries.set(name.toLowerCase(), {
      name,
      dataOffset,
      compressedSize,
      size: uncompressedSize,
      method,
    });
  }
  return entries;
}

/** Read pixel dimensions from a WebP buffer (VP8X / VP8 / VP8L headers, zero-dependency). */
export function webpDimensions(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 30) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const fourcc = buf.toString('ascii', 12, 16);
  if (fourcc === 'VP8X') {
    return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
  }
  if (fourcc === 'VP8 ') {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
  }
  if (fourcc === 'VP8L') {
    if (buf[20] !== 0x2f) return null;
    const b1 = buf[21], b2 = buf[22], b3 = buf[23], b4 = buf[24];
    return { w: 1 + (((b2 & 0x3f) << 8) | b1), h: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)) };
  }
  return null;
}

const normName = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function normalizeCode(code) {
  if (typeof code !== 'string' && typeof code !== 'number') return null;
  let c = String(code).trim();
  if (c.toLowerCase().endsWith('.webp')) c = c.slice(0, -5);
  if (!c || c.length > MAX_CODE_LEN || !CODE_RE.test(c)) return null;
  return c.toLowerCase();
}

export function createCoverStore(zipPath = DEFAULT_ZIP) {
  let buffer = null;
  let entries = new Map();
  let count = 0;
  let providerCount = 0;
  let loaded = false;

  try {
    if (!fs.existsSync(zipPath)) throw new Error('archive not found');
    const data = fs.readFileSync(zipPath);
    const parsed = parseZip(data);
    for (const key of parsed.keys()) {
      if (key.startsWith('providers/')) providerCount += 1;
      else if (key.endsWith('.webp')) count += 1;
    }
    buffer = data;
    entries = parsed;
    loaded = true;
    console.log(`[covers] loaded ${count} game covers + ${providerCount} provider logos from ${path.basename(zipPath)} (${(data.length / 1048576).toFixed(1)} MB)`);
  } catch (err) {
    buffer = null;
    entries = new Map();
    count = 0;
    providerCount = 0;
    loaded = false;
    console.warn(`[covers] warning: could not load ${path.basename(String(zipPath))}: ${err.message} — using fallback game art`);
  }

  /* Small covers (<240px wide) look blurry when scaled up. If another catalog entry
     shares the same game name and ships a larger cover, alias to that larger artwork. */
  const aliases = new Map();
  const dimCache = new Map();
  function sizeOf(key) {
    if (dimCache.has(key)) return dimCache.get(key);
    const raw = readEntry(key);
    const dim = raw ? webpDimensions(raw) : null;
    dimCache.set(key, dim);
    return dim;
  }
  function buildAliases() {
    try {
      const catalogPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ag-catalog.json');
      if (!fs.existsSync(catalogPath)) return;
      const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      const byName = new Map();
      for (const g of Array.isArray(catalog) ? catalog : []) {
        const c = normalizeCode(g && g.code);
        if (!c || !entries.has(c + '.webp')) continue;
        const key = normName(g.name);
        if (!key) continue;
        if (!byName.has(key)) byName.set(key, []);
        byName.get(key).push(c);
      }
      for (const [name, codes] of byName) {
        let best = null, bestW = 0;
        for (const c of codes) {
          const d = sizeOf(c + '.webp');
          if (d && d.w > bestW) { bestW = d.w; best = c; }
        }
        if (!best || bestW < 260) continue;
        for (const c of codes) {
          const d = sizeOf(c + '.webp');
          if (d && d.w < 240 && c !== best) aliases.set(c, best);
        }
      }
      if (aliases.size) console.log(`[covers] ${aliases.size} low-res covers aliased to larger same-title artwork`);
    } catch (err) {
      console.warn(`[covers] alias scan skipped: ${err.message}`);
    }
  }

  function readEntry(key) {
    if (!buffer) return null;
    const entry = entries.get(key);
    if (!entry) return null;
    const raw = buffer.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
    try {
      if (entry.method === 0) return raw;
      if (entry.method === 8) return zlib.inflateRawSync(raw);
    } catch (err) {
      console.warn(`[covers] failed to read ${entry.name}: ${err.message}`);
    }
    return null;
  }

  if (loaded) buildAliases();

  return {
    has(code) {
      const c = normalizeCode(code);
      if (!c) return false;
      if (entries.has(c + '.webp')) return true;
      const a = aliases.get(c);
      return Boolean(a && entries.has(a + '.webp'));
    },
    get(code) {
      const c = normalizeCode(code);
      if (!c) return null;
      const a = aliases.get(c);
      return readEntry((a || c) + '.webp');
    },
    bestCode(code) {
      const c = normalizeCode(code);
      if (!c) return null;
      const a = aliases.get(c);
      if (a && entries.has(a + '.webp')) return a;
      return entries.has(c + '.webp') ? c : null;
    },
    size(code) {
      const c = normalizeCode(code);
      if (!c) return null;
      return sizeOf((aliases.get(c) || c) + '.webp');
    },
    hasProvider(code) {
      const c = normalizeCode(code);
      return Boolean(c && entries.has('providers/' + c + '.webp'));
    },
    provider(code) {
      const c = normalizeCode(code);
      return c ? readEntry('providers/' + c + '.webp') : null;
    },
    get count() { return count; },
    get providerCount() { return providerCount; },
    get loaded() { return loaded; },
  };
}

export const covers = createCoverStore();
export default covers;
