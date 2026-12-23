'use strict';

/**
 * Body handling that reproduces what the Lumen controllers could see:
 *
 *   req.rawBody  -> file_get_contents("php://input") / $request->getContent()
 *   req.rawJson  -> json_decode(file_get_contents("php://input"), true)  (any content type)
 *   req.input    -> $request->all()  (query string + JSON or form body, body wins)
 *
 * Multipart requests are left untouched for multer (route level).
 */
const express = require('express');
const config = require('../config/environment');

const rawParser = express.raw({ type: () => true, limit: config.uploads.maxBodySize });

function isMultipart(req) {
  return String(req.headers['content-type'] || '').toLowerCase().startsWith('multipart/');
}

function isJsonType(req) {
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  return ct.includes('/json') || ct.includes('+json');
}

function isFormType(req) {
  return String(req.headers['content-type'] || '').toLowerCase().startsWith('application/x-www-form-urlencoded');
}

function tryJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

function parseForm(text) {
  const out = {};
  for (const [k, v] of new URLSearchParams(text)) {
    const m = k.match(/^([^[\]]+)\[\]$/);
    if (m) (out[m[1]] = out[m[1]] || []).push(v);
    else out[k] = v;
  }
  return out;
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function requestBody(req, res, next) {
  const query = { ...(req.query || {}) };
  if (isMultipart(req)) {
    req.rawBody = '';
    req.rawJson = null;
    req.input = query;
    return next();
  }
  rawParser(req, res, (err) => {
    if (err) return next(err);
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    req.rawBody = buf.toString('utf8');
    req.rawJson = tryJson(req.rawBody);
    let body = {};
    if (isJsonType(req)) {
      const parsed = req.rawJson;
      if (isPlainObject(parsed)) body = parsed;
      else if (Array.isArray(parsed)) body = { ...parsed };
    } else if (isFormType(req)) {
      body = parseForm(req.rawBody);
    }
    req.body = body;
    req.input = { ...query, ...body };
    return next();
  });
}

module.exports = { requestBody, isPlainObject };
