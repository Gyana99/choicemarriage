'use strict';

/**
 * File storage for uploads (Lumen: file_put_contents(env('FILE_UPLOAD_PATH') . '/<folder>/' ...)).
 *
 * Paths, folder names and generated file names are unchanged so existing references in the
 * database and existing image URLs keep working. Added safety:
 *  - every path is resolved inside UPLOAD_PATH (no directory traversal via user ids / names);
 *  - only image / PDF data URIs are accepted and the decoded bytes must match the declared type;
 *  - deletions only touch files inside the expected folder.
 */
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const config = require('../config/environment');
const logger = require('../utils/logger');

const ALLOWED_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'pdf']);

const SIGNATURES = {
  jpg: [[0xff, 0xd8, 0xff]],
  jpeg: [[0xff, 0xd8, 0xff]],
  png: [[0x89, 0x50, 0x4e, 0x47]],
  gif: [[0x47, 0x49, 0x46, 0x38]],
  webp: [[0x52, 0x49, 0x46, 0x46]],
  bmp: [[0x42, 0x4d]],
  pdf: [[0x25, 0x50, 0x44, 0x46]],
};

function root() {
  return config.uploads.path;
}

/** Resolve a path under the upload root, refusing anything that escapes it. */
function safePath(...segments) {
  const base = path.resolve(root());
  const full = path.resolve(base, ...segments.map((s) => String(s ?? '')));
  if (full !== base && !full.startsWith(base + path.sep)) {
    const err = new Error('Path escapes upload directory');
    err.code = 'EPATH';
    throw err;
  }
  return full;
}

/** Characters allowed in names Lumen concatenated into file names (profile ids, uniqid). */
function isSafeNamePart(v) {
  return typeof v === 'string' && /^[A-Za-z0-9_@-]{0,64}$/.test(v); // '@' occurs in real ids (chr(64))
}

function hasSignature(buf, ext) {
  const sigs = SIGNATURES[ext];
  if (!sigs) return false;
  return sigs.some((sig) => sig.every((b, i) => buf[i] === b));
}

/**
 * Parse "data:image/png;base64,AAAA" the way the PHP code did:
 *   explode(';base64,', $data) -> [meta, payload];  explode('/', meta)[1] -> extension
 * Returns null when the input is not an accepted file.
 */
function parseDataUri(dataUri) {
  if (typeof dataUri !== 'string') return null;
  const idx = dataUri.indexOf(';base64,');
  if (idx === -1) return null;
  const meta = dataUri.slice(0, idx);
  const ext = String(meta.split('/')[1] || '').toLowerCase();
  if (!ALLOWED_EXT.has(ext)) return null;
  const buffer = Buffer.from(dataUri.slice(idx + 8), 'base64');
  if (buffer.length === 0 || buffer.length > config.uploads.maxFileSizeBytes * 2) return null;
  if (!hasSignature(buffer, ext)) return null;
  return { ext: meta.split('/')[1], buffer };
}

async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
}

/** Write bytes to <root>/<folder>/<fileName>. Returns true on success (PHP file_put_contents truthiness). */
async function writeFile(folder, fileName, buffer) {
  try {
    const dir = safePath(folder);
    await ensureDir(dir);
    const full = safePath(folder, fileName);
    if (path.dirname(full) !== dir) throw new Error('Invalid file name');
    await fsp.writeFile(full, buffer);
    return buffer.length > 0;
  } catch (err) {
    logger.warn(`Upload write failed (${folder}): ${err.message}`);
    return false;
  }
}

/** Delete a previously stored file; missing files are ignored (PHP unlink warning was fatal; we are lenient). */
async function removeFile(folder, fileName) {
  if (!fileName) return;
  try {
    const dir = safePath(folder);
    const full = safePath(folder, fileName);
    if (path.dirname(full) !== dir) return;
    await fsp.unlink(full);
  } catch (err) {
    if (err.code !== 'ENOENT') logger.warn(`Could not delete ${folder}/${fileName}: ${err.message}`);
  }
}

function existsSync(...segments) {
  try {
    return fs.existsSync(safePath(...segments));
  } catch (e) {
    return false;
  }
}

module.exports = { root, safePath, isSafeNamePart, parseDataUri, writeFile, removeFile, existsSync, ALLOWED_EXT };
