'use strict';

/**
 * CryptoJS / OpenSSL compatible AES-256-CBC envelope used by the Angular apps for the
 * generic CRUD endpoints (`/fetch`, `/save`, `/update`, `/delete`, `/getDataFormQuery`).
 *
 * Wire format (identical to the PHP CryptoHelper):  {"ct":"<base64>","iv":"<hex>","s":"<hex>"}
 * Key derivation: OpenSSL EVP_BytesToKey with MD5, 1 iteration, passphrase + 8 byte salt.
 */
const crypto = require('crypto');
const config = require('../config/environment');

function evpBytesToKey(passphrase, salt, keyLen = 32, ivLen = 16) {
  const pass = Buffer.from(passphrase, 'utf8');
  let derived = Buffer.alloc(0);
  let block = Buffer.alloc(0);
  while (derived.length < keyLen + ivLen) {
    block = crypto.createHash('md5').update(Buffer.concat([block, pass, salt])).digest();
    derived = Buffer.concat([derived, block]);
  }
  return { key: derived.subarray(0, keyLen), iv: derived.subarray(keyLen, keyLen + ivLen) };
}

/**
 * Decrypt an envelope. Accepts the raw JSON text or an already-parsed object.
 * Returns the decoded JSON value, or null when anything is invalid (PHP returned null too).
 */
function decrypt(envelope, passphrase = config.cryptoPassphrase) {
  try {
    const data = typeof envelope === 'string' ? JSON.parse(envelope) : envelope;
    if (!data || typeof data !== 'object' || !data.ct || !data.s || !data.iv) return null;
    if (!/^[0-9a-fA-F]+$/.test(data.s) || !/^[0-9a-fA-F]+$/.test(data.iv)) return null;
    const salt = Buffer.from(data.s, 'hex');
    const iv = Buffer.from(data.iv, 'hex');
    const { key } = evpBytesToKey(passphrase, salt);
    const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
    const plain = Buffer.concat([decipher.update(Buffer.from(data.ct, 'base64')), decipher.final()]).toString('utf8');
    return JSON.parse(plain);
  } catch (e) {
    return null;
  }
}

/** Encrypt any JSON-serialisable value into the envelope object. */
function encrypt(value, passphrase = config.cryptoPassphrase) {
  const salt = crypto.randomBytes(8);
  const { key, iv } = evpBytesToKey(passphrase, salt);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  const json = JSON.stringify(value === undefined ? null : value);
  const ct = Buffer.concat([cipher.update(Buffer.from(json, 'utf8')), cipher.final()]);
  return { ct: ct.toString('base64'), iv: iv.toString('hex'), s: salt.toString('hex') };
}

module.exports = { encrypt, decrypt, evpBytesToKey };
