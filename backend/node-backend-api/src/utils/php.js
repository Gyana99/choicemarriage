'use strict';

/**
 * Small, well-defined equivalents of the PHP behaviours the Lumen code relied on.
 * Keeping them in one place makes the ported business logic read like the original
 * while staying explicit about PHP's loose-comparison rules (PHP 8 semantics).
 */
const crypto = require('crypto');
const config = require('../config/environment');

const md5 = (s) => crypto.createHash('md5').update(String(s ?? ''), 'utf8').digest('hex');

/** PHP 8 `$a == null` */
function looseEqualsNull(v) {
  return v === null || v === undefined || v === false || v === 0 || v === '' || (Array.isArray(v) && v.length === 0);
}

/** PHP 8 `$v != ''` */
function looseNotEmptyString(v) {
  if (v === null || v === undefined || v === false || v === '') return false;
  return true; // numbers (incl. 0), true, arrays (incl. []), objects, non-empty strings
}

/** PHP `empty($v)` */
function phpEmpty(v) {
  return v === null || v === undefined || v === false || v === 0 || v === '' || v === '0' ||
    (Array.isArray(v) && v.length === 0) || (typeof v === 'number' && Number.isNaN(v) === false && v === 0);
}

/** PHP 8 loose `==` for scalars (used for in-memory collection filters). */
function looseEquals(a, b) {
  if (a === b) return true;
  if (a === null || a === undefined) return looseEqualsNull(b);
  if (b === null || b === undefined) return looseEqualsNull(a);
  if (typeof a === 'boolean' || typeof b === 'boolean') return Boolean(truthy(a)) === Boolean(truthy(b));
  const na = typeof a === 'number' || isNumericString(a);
  const nb = typeof b === 'number' || isNumericString(b);
  if (na && nb) return Number(a) === Number(b);
  return String(a) === String(b);
}

function truthy(v) {
  return !(v === null || v === undefined || v === false || v === 0 || v === '' || v === '0' || (Array.isArray(v) && v.length === 0));
}

function isNumericString(v) {
  return typeof v === 'string' && v.trim() !== '' && /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(v);
}

/** PHP `explode(',', $s)` (null behaves like '' → ['']). */
function explode(sep, s) {
  return String(s ?? '').split(sep);
}

/** PHP uniqid(): 8 hex chars of seconds + 5 hex chars of microseconds. */
let lastUniq = 0;
function uniqid() {
  // Microseconds since epoch, strictly increasing within this process (no duplicates).
  let micros = Date.now() * 1000 + crypto.randomInt(0, 1000);
  if (micros <= lastUniq) micros = lastUniq + 1;
  lastUniq = micros;
  const sec = Math.floor(micros / 1e6);
  const usec = micros % 1e6;
  return sec.toString(16).padStart(8, '0') + usec.toString(16).padStart(5, '0');
}

/** PHP rand($min, $max) inclusive. */
function rand(min, max) {
  return crypto.randomInt(min, max + 1);
}

function pad(n, w = 2) {
  return String(n).padStart(w, '0');
}

/** Wall-clock parts of `date` in `timeZone` (default: Lumen APP_TIMEZONE). */
function zonedParts(date = new Date(), timeZone = config.appTimezone) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    Y: Number(parts.year), m: Number(parts.month), d: Number(parts.day),
    H: Number(parts.hour), i: Number(parts.minute), s: Number(parts.second),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Subset of PHP date() formats used by the Lumen code:
 * Y m d H h i s M  (h = 12-hour clock, as in the original 'Y-m-d h:i:s' calls).
 */
function phpDate(format, date = new Date(), timeZone = config.appTimezone) {
  const p = zonedParts(date, timeZone);
  const map = {
    Y: String(p.Y), m: pad(p.m), d: pad(p.d), H: pad(p.H), i: pad(p.i), s: pad(p.s),
    h: pad(p.H % 12 === 0 ? 12 : p.H % 12), M: MONTHS[p.m - 1],
  };
  return format.replace(/[YmdHhisM]/g, (c) => map[c]);
}

/**
 * Parse "Y-m-d[ H:i:s]" (wall clock in `timeZone`) into a Date. Returns null when unparsable.
 * Mirrors strtotime() for the formats stored in this database.
 */
function parseDateTime(value, timeZone = config.appTimezone) {
  if (value === null || value === undefined || value === '') return null;
  const m = String(value).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const [, Y, mo, d, H = '0', i = '0', s = '0'] = m;
  const asUtc = Date.UTC(+Y, +mo - 1, +d, +H, +i, +s);
  // Correct for the zone offset at that wall-clock time.
  const offsetMs = tzOffsetMs(new Date(asUtc), timeZone);
  return new Date(asUtc - offsetMs);
}

function tzOffsetMs(date, timeZone) {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.Y, p.m - 1, p.d, p.H, p.i, p.s);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** PHP: date($fmt, strtotime("$date +N days")) */
function addDays(date, days) {
  return new Date(date.getTime() + Number(days || 0) * 86400 * 1000);
}

/** PHP DateTime::diff()->y between a "Y-m-d" date of birth and now. */
function ageInYears(dob, now = new Date()) {
  const d = parseDateTime(dob, 'UTC');
  if (!d) return 0;
  const n = zonedParts(now);
  let age = n.Y - d.getUTCFullYear();
  if (n.m < d.getUTCMonth() + 1 || (n.m === d.getUTCMonth() + 1 && n.d < d.getUTCDate())) age -= 1;
  return Math.abs(age);
}

/** htmlspecialchars() with PHP 8.1 defaults (ENT_QUOTES | ENT_SUBSTITUTE). */
function htmlspecialchars(v) {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/** number_format($n, 0) */
function numberFormat0(n) {
  return Math.round(Number(n)).toLocaleString('en-US');
}

module.exports = {
  md5,
  looseEqualsNull,
  looseNotEmptyString,
  looseEquals,
  phpEmpty,
  truthy,
  isNumericString,
  explode,
  uniqid,
  rand,
  phpDate,
  parseDateTime,
  addDays,
  ageInYears,
  htmlspecialchars,
  numberFormat0,
  zonedParts,
};
