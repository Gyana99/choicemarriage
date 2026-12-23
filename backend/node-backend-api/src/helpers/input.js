'use strict';

/**
 * Request-input accessors with PHP semantics.
 *
 *   need(obj, 'k')  -> $arr['k']   (missing key = "Undefined array key" = HTTP 500 under Lumen)
 *   opt(obj, 'k')   -> $arr['k'] ?? null / isset() ? ... : default
 *   rawObj(req)     -> json_decode(file_get_contents("php://input"))  (object form, null when invalid)
 */
const { HttpError } = require('../utils/httpError');
const cryptoJsAes = require('../utils/cryptoJsAes');

function need(obj, key) {
  if (obj === null || obj === undefined || typeof obj !== 'object') {
    throw new HttpError(500, `Attempt to read "${key}" on ${obj === null ? 'null' : typeof obj}`, { expose: false });
  }
  if (!Object.prototype.hasOwnProperty.call(obj, key)) {
    throw new HttpError(500, `Undefined array key "${key}"`, { expose: false });
  }
  return obj[key];
}

function opt(obj, key, fallback = null) {
  if (obj === null || obj === undefined || typeof obj !== 'object') return fallback;
  const v = obj[key];
  return v === undefined || v === null ? fallback : v;
}

/** isset($a['k']) && $a['k'] != '' style helper used by many controllers. */
function filled(obj, key) {
  const v = opt(obj, key);
  return v !== null && v !== '' && v !== false;
}

function rawObj(req) {
  return req.rawJson === undefined ? null : req.rawJson;
}

/** cryptoJsAesDecrypt(file_get_contents("php://input")) — null on any failure. */
function decryptedBody(req) {
  const env = req.rawJson;
  if (!env || typeof env !== 'object') return null;
  return cryptoJsAes.decrypt(env);
}

module.exports = { need, opt, filled, rawObj, decryptedBody };
