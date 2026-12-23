'use strict';

/**
 * Port of App\Http\Middleware\JwtMiddleware.
 *
 * Token source: "Authorization: Bearer <jwt>" header, otherwise the `authToken` cookie.
 * HS256 + JWT_SECRET, so tokens issued by the Lumen backend stay valid (same secret).
 * Error bodies and 401 status codes are identical to the PHP middleware.
 * The decoded payload is exposed as req.auth (Lumen: $request->attributes['decoded_token']).
 */
const jwt = require('jsonwebtoken');
const config = require('../config/environment');
const { send } = require('../utils/response');

/** Illuminate\Http\Request::bearerToken() */
function bearerToken(req) {
  const header = String(req.headers.authorization || '');
  const pos = header.lastIndexOf('Bearer ');
  if (pos === -1) return null;
  let token = header.slice(pos + 7);
  if (token.includes(',')) token = token.slice(0, token.indexOf(','));
  return token;
}

function verify(token) {
  return jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'], clockTolerance: 0 });
}

function describeError(err) {
  if (err && err.name === 'TokenExpiredError') return { error: 'Token has expired' };
  if (err && err.name === 'JsonWebTokenError' && /signature/i.test(err.message)) return { error: 'Invalid token signature' };
  return { error: 'Invalid token', msg: {} };
}

function jwtAuth(req, res, next) {
  const header = req.headers.authorization;
  const cookieToken = req.cookies ? req.cookies.authToken : undefined;
  if (!header && !cookieToken) return send(res, { error: 'Token not provided' }, 401);

  const token = header ? bearerToken(req) : cookieToken;
  if (!token) return send(res, { error: 'Token not provided' }, 401);

  try {
    const decoded = verify(token);
    if (typeof decoded.exp === 'number' && Math.floor(Date.now() / 1000) > decoded.exp) {
      return send(res, { error: 'Token has expired' }, 401);
    }
    req.auth = decoded;
    req.authToken = token;
    return next();
  } catch (err) {
    return send(res, describeError(err), 401);
  }
}

/** Decode an optional token without rejecting the request (used by public endpoints for hardening). */
function optionalAuth(req, res, next) {
  const token = req.headers.authorization ? bearerToken(req) : req.cookies && req.cookies.authToken;
  if (token) {
    try {
      req.auth = verify(token);
      req.authToken = token;
    } catch (e) {
      req.auth = undefined;
    }
  }
  next();
}

function isAdmin(req) {
  return Boolean(req.auth && req.auth.loginFrom === 'ADMIN');
}

/** SUPER_ADMIN is the only role allowed to manage other admin accounts. */
function isSuperAdmin(req) {
  return isAdmin(req) && req.auth.role === 'SUPER_ADMIN';
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return send(res, { status: false, success: false, message: 'Unauthorized Access' }, 403);
  return next();
}

module.exports = { jwtAuth, optionalAuth, requireAdmin, isAdmin, isSuperAdmin, bearerToken, verify, describeError };
