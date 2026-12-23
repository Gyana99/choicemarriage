'use strict';

/**
 * Response helpers.
 *
 * Lumen controllers mostly did `return json_encode($arr)` (HTTP 200) or
 * `response()->json($arr, $status)`. Both arrive at Angular as JSON, so both map to `send`.
 */
const cryptoJsAes = require('./cryptoJsAes');

function send(res, body, status = 200) {
  res.status(status);
  res.set('Content-Type', 'application/json');
  return res.send(JSON.stringify(body === undefined ? null : body));
}

/** CryptoHelper::cryptoJsAesEncrypt($arr) returned as the body. */
function sendEncrypted(res, body, status = 200) {
  return send(res, cryptoJsAes.encrypt(body), status);
}

/** PHP methods that returned nothing produced an empty 200 response. */
function sendEmpty(res, status = 200) {
  res.status(status);
  res.set('Content-Type', 'text/html; charset=UTF-8');
  return res.send('');
}

/** Express 5 forwards rejected promises, but keep an explicit wrapper for clarity in routes. */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { send, sendEncrypted, sendEmpty, asyncHandler };
