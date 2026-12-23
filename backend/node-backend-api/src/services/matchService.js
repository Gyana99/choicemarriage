'use strict';

/**
 * Match / search engine — port of filterController (≈5,000 lines of PHP) and of
 * planCalculationController::byCastmatchesforindivisual.
 *
 * The PHP file contained ~20 copy-pasted functions that differ only in joins, which partner
 * preferences they filter on, a few extra WHERE clauses and post-processing. Here every variant
 * is a declarative spec executed by one builder, with ALL values bound as SQL parameters
 * (the PHP interpolated request data and preference values straight into SQL).
 *
 * Fidelity notes (kept on purpose so responses match the Lumen API):
 *  - Preference guards reproduce PHP 8 loose comparisons (`$v != ''`, `count($v) > 0`).
 *    Where PHP raised a TypeError / warning (e.g. count("") or a missing JSON key) the request
 *    fails with HTTP 500 exactly like Lumen did. See docs/API_MAPPING.md "legacy behaviours".
 *  - Laravel `whereIn(col, [])` compiles to `0 = 1`; `whereNotIn(col, [])` to `1 = 1`.
 *  - Duplicate column names in `SELECT *` joins resolve "last column wins", as with PDO.
 */
const crypto = require('crypto');
const db = require('../config/database');
const { HttpError } = require('../utils/httpError');
const php = require('../utils/php');

// ---------------------------------------------------------------- PHP-fatal helpers

function phpFatal(message) {
  return new HttpError(500, message, { expose: false });
}

/** `$obj->key` where a missing key raised "Undefined property" (fatal under Lumen). */
function prop(obj, key) {
  if (obj === null || obj === undefined || typeof obj !== 'object' || Array.isArray(obj)) {
    throw phpFatal(`Attempt to read property "${key}" on ${obj === null ? 'null' : typeof obj}`);
  }
  if (!Object.prototype.hasOwnProperty.call(obj, key)) throw phpFatal(`Undefined property: stdClass::$${key}`);
  return obj[key];
}

/** PHP 8 count(): TypeError for anything that is not an array (or a decoded JSON object). */
function phpCount(v) {
  if (Array.isArray(v)) return v.length;
  if (v !== null && typeof v === 'object') throw phpFatal('count(): Argument #1 must be of type Countable|array, stdClass given');
  throw phpFatal(`count(): Argument #1 ($value) must be of type Countable|array, ${v === null ? 'null' : typeof v} given`);
}

/** Laravel whereIn() with a non-array value failed inside the grammar (TypeError). */
function asInList(v) {
  if (Array.isArray(v)) return v;
  throw phpFatal('Illuminate\\Database\\Query\\Grammars\\Grammar::parameterize(): Argument #1 ($values) must be of type array');
}

/** "$var" string interpolation. */
function interp(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v === true) return '1';
  if (Array.isArray(v) || typeof v === 'object') throw phpFatal('Array to string conversion');
  return String(v);
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------------------------------------------------------- shared context

const JOINS_FULL = [
  ['user_religion', 'user_info.user_id', 'user_religion.user_ID'],
  ['user_locations', 'user_info.user_id', 'user_locations.user_ID'],
  ['user_family', 'user_info.user_id', 'user_family.user_ID'],
  ['user_physical_details', 'user_info.user_id', 'user_physical_details.user_ID'],
  ['user_about', 'user_info.user_id', 'user_about.user_ID'],
  ['user_diet_hobbies', 'user_info.user_id', 'user_diet_hobbies.user_ID'],
  ['user_education_occupations', 'user_info.user_id', 'user_education_occupations.user_ID'],
  ['auth_user', 'user_info.user_id', 'auth_user.auth_ID'],
  ['user_horoscope', 'user_info.user_id', 'user_horoscope.user_id'],
];
const JOINS_NO_ABOUT = JOINS_FULL.filter(([t]) => t !== 'user_about' && t !== 'user_diet_hobbies');

function joinSql(joins, type) {
  return joins.map(([t, a, b]) => ` ${type} JOIN ${t} ON ${a} = ${b}`).join('');
}

const FULL_LEFT_JOIN_SQL = joinSql(JOINS_FULL, 'LEFT');

/** Preference key -> column (order follows the PHP source). */
const FILTERS_BASIC = [
  ['user_marital_status', 'user_info.user_marital_status'],
  ['user_religion', 'user_religion.user_religion'],
  ['user_employed_In', 'user_education_occupations.user_employed_In'],
  ['user_occupation', 'user_education_occupations.user_occupation'],
  ['user_mother_toungh', 'user_info.user_mother_toungh'],
  ['user_country', 'user_locations.user_country'],
  ['user_city', 'user_locations.user_city'],
  ['user_state', 'user_locations.user_state'],
  ['user_zodiacs', 'user_horoscope.user_zodiacs'],
  ['user_nakshatra', 'user_horoscope.user_nakhyatra'],
  ['user_gotra', 'user_horoscope.user_gotra'],
];
const FILTERS_EXTENDED = [
  ...FILTERS_BASIC,
  ['user_complextion', 'user_physical_details.user_complextion'],
  ['user_body_type', 'user_physical_details.user_body_type'],
  ['user_highest_education', 'user_education_occupations.user_highest_education'],
  ['user_deg', 'user_education_occupations.user_deg'],
  ['user_family_value', 'user_family.user_family_value'],
  ['user_family_status', 'user_family.user_family_status'],
];

async function loadPreferences(userId) {
  const rows = await db.query('SELECT * FROM user_partnerpreference WHERE user_ID = ?', [userId]);
  if (!rows.length) throw phpFatal('Undefined array key 0');
  let prefs = null;
  try {
    prefs = JSON.parse(rows[0].json_data);
  } catch (e) {
    prefs = null;
  }
  if (prefs === null || typeof prefs !== 'object' || Array.isArray(prefs)) {
    throw phpFatal('Attempt to read property on null');
  }
  return prefs;
}

async function oppositeGender(userId) {
  const rows = await db.query('SELECT user_gender FROM user_info WHERE user_ID = ?', [userId]);
  if (!rows.length) throw phpFatal('Undefined array key 0');
  return rows[0].user_gender === 'Male' ? 'Female' : 'Male';
}

/** user_activities.user_block_list; `null` when the user has no activity row. */
async function blockList(userId) {
  const rows = await db.query('SELECT user_block_list FROM user_activities WHERE user_id = ?', [userId]);
  if (!rows.length) return null;
  return php.explode(',', rows[0].user_block_list);
}

async function defaultPlanType() {
  const rows = await db.query('SELECT membership_plan_type FROM membership_plan WHERE membership_plan_default = 1');
  if (!rows.length) throw phpFatal('Undefined array key 0');
  return rows[0].membership_plan_type;
}

function inClause(column, values, params, not = false) {
  if (values.length === 0) return not ? '1 = 1' : '0 = 1';
  params.push(...values);
  return `${column} ${not ? 'NOT IN' : 'IN'} (${values.map(() => '?').join(', ')})`;
}

// ---------------------------------------------------------------- builder variants

/**
 * Guard styles found in the PHP:
 *   strict: if ($v != '' && count($v) > 0 && $v != null)
 *   loose : if ($v != '')            (then whereIn — [] matches nothing)
 */
function guardPasses(style, value) {
  if (!php.looseNotEmptyString(value)) return false;
  if (style === 'loose') return true;
  return phpCount(value) > 0 && !php.looseEqualsNull(value);
}

function firstFlat(arr) {
  for (const v of arr) {
    if (Array.isArray(v)) {
      const f = firstFlat(v);
      if (f !== undefined) return f;
    } else if (v !== null && typeof v === 'object') {
      const f = firstFlat(Object.values(v));
      if (f !== undefined) return f;
    } else {
      return v;
    }
  }
  return undefined;
}

function applyPreferenceFilters({ prefs, filters, style, casteMode, mangalik, where, params }) {
  for (const [key, column] of filters) {
    const v = prop(prefs, key);
    if (guardPasses(style, v)) where.push(inClause(column, asInList(v), params));
  }
  if (mangalik) {
    const m = prop(prefs, 'user_mangalik');
    if (php.looseNotEmptyString(m) && !php.looseEqualsNull(m)) {
      // Laravel where($col, $array) binds head(Arr::flatten($array)) — i.e. the first value.
      where.push('user_horoscope.user_mangalik = ?');
      params.push(Array.isArray(m) ? firstFlat(m) : m);
    }
  }
  if (casteMode) {
    const c = prop(prefs, 'user_cast');
    if (guardPasses(style, c)) where.push(inClause('user_religion.user_caste', asInList(c), params, casteMode === 'notIn'));
  }
}

function applyBetweens({ prefs, where, params }) {
  const minH = prop(prefs, 'user_min_height');
  const maxH = prop(prefs, 'user_max_height');
  if (php.looseNotEmptyString(minH) && php.looseNotEmptyString(maxH)) {
    where.push('user_physical_details.user_height BETWEEN ? AND ?');
    params.push(minH, maxH);
  }
  const maxI = prop(prefs, 'user_max_anual_income');
  const minI = prop(prefs, 'user_min_anual_income');
  if (php.looseNotEmptyString(maxI) && php.looseNotEmptyString(minI)) {
    where.push('user_education_occupations.user_anual_income BETWEEN ? AND ?');
    params.push(minI, maxI);
  }
  const toAge = prop(prefs, 'to_user_age');
  const fromAge = prop(prefs, 'from_user_age');
  if (php.looseNotEmptyString(toAge) && php.looseNotEmptyString(fromAge)) {
    where.push('user_info.user_age BETWEEN ? AND ?');
    params.push(fromAge, toAge);
  }
}

function baseFinal({ gender, userId, where, params, extra = [] }) {
  where.push('user_info.user_gender = ?', 'user_info.user_id != ?', "user_info.user_status = 'Approved'", 'user_info.deleted = 1');
  params.push(gender, userId);
  for (const [sql, ...vals] of extra) {
    where.push(sql);
    params.push(...vals);
  }
}

/**
 * Spec fields:
 *   joins: 'full' | 'noAbout'; joinType: 'LEFT' | 'INNER'
 *   style: 'strict' | 'loose'; filters: FILTERS_*; casteMode: 'in' | 'notIn'; mangalik: bool
 *   extra(ctx): [[sql, ...params]] appended after deleted=1
 *   shuffle: bool; select: extra select list
 *   online: 'byCast' | 'byOtherCast' (fallback when fewer than 5 rows)
 */
const BUILDER_SPECS = {
  matchesforindivisual: {
    joins: 'full', joinType: 'INNER', style: 'strict', filters: FILTERS_BASIC, casteMode: 'in',
    extra: () => [['user_info.status = 1'], ['user_info.marriage_status = 0']], shuffle: true,
  },
  premimusMatches: {
    joins: 'full', joinType: 'INNER', style: 'strict', filters: FILTERS_BASIC, casteMode: 'in', needsPlan: true,
    extra: (c) => [['user_info.user_membership_plan_type <> ?', c.planType], ['user_info.status = 1'], ['user_info.marriage_status = 0']],
  },
  byCastmatchesforindivisual: {
    joins: 'noAbout', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'in', mangalik: true,
    extra: () => [['user_info.status = 1']], shuffle: true,
  },
  byCastRecentlyJoinedMatches: {
    joins: 'full', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'in', mangalik: true,
    extra: (c) => [['user_info.status = 1'], ['user_info.marriage_status = 0'], ['user_info.user_creation_date_time >= ?', c.since30]],
  },
  byCastgetSpotlightdata: {
    joins: 'full', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'in', mangalik: true,
    extra: () => [['user_info.status = 1'], ['user_info.marriage_status = 0'], ['user_info.spotlight = 1']],
  },
  byCastpremimusMatches: {
    joins: 'full', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'in', mangalik: true, needsPlan: true,
    extra: (c) => [['user_info.user_membership_plan_type <> ?', c.planType], ['user_info.status = 1'], ['user_info.marriage_status = 0']],
  },
  byCastFreeMatches: {
    joins: 'full', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'in', mangalik: true, needsPlan: true,
    extra: (c) => [['user_info.user_membership_plan_type = ?', c.planType], ['user_info.status = 1'], ['user_info.marriage_status = 0']],
  },
  byCastgetOnlinedata: {
    joins: 'full', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'in', mangalik: true,
    extra: () => [['user_info.status = 1'], ['user_info.marriage_status = 0'], ['user_info.online_status = 1']],
    online: 'byCast', emptyUserIdReturnsNothing: true,
  },
  byOtherCastmatchesforindivisual: {
    joins: 'full', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'notIn', mangalik: true,
    extra: () => [['user_info.status = 1'], ['user_info.marriage_status = 0']], shuffle: true,
  },
  byOtherCastRecentlyJoinedMatches: {
    joins: 'full', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'notIn', mangalik: true,
    extra: (c) => [['user_info.status = 1'], ['user_info.marriage_status = 0'], ['user_info.user_creation_date_time >= ?', c.since30]],
  },
  byOtherCastgetSpotlightdata: {
    joins: 'full', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'notIn', mangalik: true,
    extra: () => [['user_info.status = 1'], ['user_info.marriage_status = 0'], ['user_info.spotlight = 1']],
  },
  byOtherCastpremimusMatches: {
    joins: 'full', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'notIn', mangalik: true, needsPlan: true,
    extra: (c) => [['user_info.user_membership_plan_type <> ?', c.planType], ['user_info.status = 1'], ['user_info.marriage_status = 0']],
  },
  byOtherCastFreeMatches: {
    joins: 'full', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'notIn', mangalik: true, needsPlan: true,
    extra: (c) => [['user_info.user_membership_plan_type = ?', c.planType], ['user_info.status = 1'], ['user_info.marriage_status = 0']],
  },
  byOtherCastgetOnlinedata: {
    joins: 'full', joinType: 'LEFT', style: 'strict', filters: FILTERS_EXTENDED, casteMode: 'notIn', mangalik: true,
    extra: () => [['user_info.status = 1'], ['user_info.marriage_status = 0'], ['user_info.online_status = 1']],
    online: 'byOtherCast', emptyUserIdReturnsNothing: true,
  },
};

function since30Days() {
  return php.phpDate('Y-m-d H:i:s', new Date(Date.now() - 30 * 86400 * 1000));
}

async function runBuilderQuery({ spec, prefs, gender, userId, blocked, ctx, selectExtra = '' }) {
  const params = [];
  const where = [];
  if (blocked) where.push(inClause('user_info.user_id', blocked, params, true));
  applyPreferenceFilters({ prefs, filters: spec.filters, style: spec.style, casteMode: spec.casteMode, mangalik: spec.mangalik, where, params });
  applyBetweens({ prefs, where, params });
  baseFinal({ gender, userId, where, params, extra: spec.extra(ctx) });
  const joins = joinSql(spec.joins === 'noAbout' ? JOINS_NO_ABOUT : JOINS_FULL, spec.joinType);
  const sql = `SELECT *${selectExtra} FROM user_info${joins} WHERE ${where.join(' AND ')}`;
  return db.query(sql, params);
}

/** Laravel Collection::whereIn / whereNotIn with a dotted key on flat rows (value resolves to null). */
function collectionFilterNullKey(rows, values, not) {
  const matchesNull = values.some((v) => php.looseEquals(null, v));
  return not ? (matchesNull ? [] : rows) : matchesNull ? rows : [];
}

async function onlineFallback({ spec, prefs, gender, userId, blocked, rows }) {
  const params = [];
  const where = [];
  let collection = rows;
  let joinType = 'LEFT';

  if (spec.online === 'byCast') {
    // PHP applied these filters to the already-fetched Collection, not to the new query.
    if (blocked) collection = collectionFilterNullKey(collection, blocked, true);
    const filters = [...FILTERS_BASIC];
    for (const [key] of filters) {
      const v = prop(prefs, key);
      if (guardPasses('strict', v)) collection = collectionFilterNullKey(collection, asInList(v), false);
    }
    const c = prop(prefs, 'user_cast');
    if (guardPasses('strict', c)) collection = collectionFilterNullKey(collection, asInList(c), false);
  } else {
    joinType = 'INNER';
    if (blocked) where.push(inClause('user_info.user_id', blocked, params, true));
    applyPreferenceFilters({ prefs, filters: FILTERS_BASIC, style: 'loose', casteMode: 'notIn', mangalik: false, where, params });
  }
  applyBetweens({ prefs, where, params });
  baseFinal({ gender, userId, where, params, extra: [['user_info.status = 1'], ['user_info.marriage_status = 0']] });
  const sql = `SELECT * FROM user_info${joinSql(JOINS_FULL, joinType)} WHERE ${where.join(' AND ')} ORDER BY RAND() LIMIT 10`;
  const extraRows = await db.query(sql, params);

  const merged = [...collection, ...extraRows];
  if (spec.online === 'byOtherCast') return merged;

  // array_unique(..., SORT_REGULAR) keeps the first occurrence and preserves keys.
  const seen = new Set();
  const kept = [];
  merged.forEach((row, idx) => {
    const key = JSON.stringify(row);
    if (!seen.has(key)) {
      seen.add(key);
      kept.push([idx, row]);
    }
  });
  const sequential = kept.every(([idx], i) => idx === i);
  if (sequential) return kept.map(([, row]) => row);
  return Object.fromEntries(kept.map(([idx, row]) => [String(idx), row]));
}

const NO_MATCH = { status: false, success: false, message: 'No Match Found' };

/**
 * Execute a builder-style variant for the posted `user_id`.
 * @returns {Promise<object|undefined>} response body; undefined = PHP returned nothing (empty 200).
 */
async function runBuilderVariant(name, rawUserId) {
  const spec = BUILDER_SPECS[name];
  const userId = rawUserId === undefined || rawUserId === null ? '' : rawUserId;
  if (php.looseEquals(userId, '')) {
    if (spec.emptyUserIdReturnsNothing) return undefined;
    return { status: false, success: false, message: 'Please enter required parametes' };
  }
  // No partner preferences saved yet: nothing to match on (this used to be a 500).
  const saved = await db.query('SELECT 1 FROM user_partnerpreference WHERE user_ID = ? LIMIT 1', [userId]);
  if (!saved.length) return { ...NO_MATCH };
  let prefs = await loadPreferences(userId);
  // No caste preference: "other castes" means other than the member's own (Lumen applied no caste filter at all).
  if (spec.casteMode === 'notIn' && !guardPasses('strict', prop(prefs, 'user_cast'))) {
    const own = await db.query("SELECT user_caste FROM user_religion WHERE user_ID = ? AND user_caste <> '' LIMIT 1", [userId]);
    if (own.length) prefs = { ...prefs, user_cast: [own[0].user_caste] };
  }
  const ctx = { since30: since30Days() };
  if (spec.needsPlan) ctx.planType = await defaultPlanType();
  const gender = await oppositeGender(userId);
  const blocked = await blockList(userId);

  let rows = await runBuilderQuery({ spec, prefs, gender, userId, blocked, ctx });

  if (spec.online) {
    if (rows.length < 5) {
      const data = await onlineFallback({ spec, prefs, gender, userId, blocked, rows });
      const count = Array.isArray(data) ? data.length : Object.keys(data).length;
      return { status: true, success: true, data, message: `${count} records Match` };
    }
    return { status: true, success: true, data: rows, message: `${rows.length} records Match` };
  }
  if (spec.shuffle) rows = shuffle(rows);
  if (rows.length > 0) return { status: true, success: true, data: rows, message: `${rows.length} records Match` };
  return { ...NO_MATCH };
}

/**
 * planCalculationController::byCastmatchesforindivisual($id) (used by the SendMatchaes job):
 * same as the byCast variant but selects `user_info.Id AS usedid`, has no marriage_status
 * filter and turns any exception into "No Match Found" with data [].
 */
async function byCastMatchesForJob(userId) {
  if (php.looseEquals(userId ?? '', '')) return { status: false, success: false, message: 'Please enter required parametes' };
  try {
    const spec = BUILDER_SPECS.byCastmatchesforindivisual;
    const prefs = await loadPreferences(userId);
    const gender = await oppositeGender(userId);
    const blocked = await blockList(userId);
    const rows = shuffle(await runBuilderQuery({ spec, prefs, gender, userId, blocked, ctx: {}, selectExtra: ', user_info.Id AS usedid' }));
    if (rows.length > 0) return { status: true, success: true, data: rows, message: `${rows.length} records Match` };
    return { status: false, success: false, data: [], message: 'No Match Found' };
  } catch (e) {
    return { status: false, success: false, data: [], message: 'No Match Found' };
  }
}

// ---------------------------------------------------------------- raw-SQL variants

function emptyUserId(userId) {
  return php.looseEquals(userId ?? '', '');
}

function blockNotIn(blocked, params) {
  const list = blocked || [''];
  params.push(...list);
  return `user_info.user_id NOT IN (${list.map(() => '?').join(',')})`;
}

/** count($pref) > 0 ? quoted list : '""'  (returns an array of values for IN (...)) */
function quotedList(prefs, key) {
  const v = prop(prefs, key);
  return phpCount(v) > 0 ? v.map((x) => interp(x)) : [''];
}

function inList(column, values, params) {
  params.push(...values);
  return `${column} IN (${values.map(() => '?').join(',')})`;
}

async function matches(userId) {
  if (emptyUserId(userId)) return { status: false, success: false, message: 'Please enter required parametes' };
  const gender = await oppositeGender(userId);
  const blocked = await blockList(userId);
  const params = [gender, userId];
  const notIn = blockNotIn(blocked, params);
  const rows = await db.query(
    `SELECT * FROM user_info${FULL_LEFT_JOIN_SQL} WHERE user_info.user_gender = ? AND user_info.user_id <> ? AND user_info.user_status = 'Approved' AND ${notIn} AND user_info.deleted = 1 AND user_info.status = 1 AND user_info.marriage_status = 0`,
    params
  );
  return rows.length ? { status: true, success: true, data: rows, message: `${rows.length} records Match` } : { ...NO_MATCH };
}

async function matchByCast(userId) {
  if (emptyUserId(userId)) return { status: false, success: false, message: 'Please enter required parametes' };
  const prefs = await loadPreferences(userId);
  const minH = prop(prefs, 'user_min_height');
  const maxH = prop(prefs, 'user_max_height');
  const maxI = prop(prefs, 'user_max_anual_income');
  const minI = prop(prefs, 'user_min_anual_income');
  const gender = await oppositeGender(userId);
  const own = await db.query('SELECT user_caste FROM user_religion WHERE user_ID = ? LIMIT 1', [userId]);
  if (!own.length) throw phpFatal('Attempt to read property "user_caste" on null');
  const blocked = await blockList(userId);

  const marital = quotedList(prefs, 'user_marital_status');
  const religion = quotedList(prefs, 'user_religion');
  const employed = quotedList(prefs, 'user_employed_In');
  const occupation = quotedList(prefs, 'user_occupation');
  const tongue = quotedList(prefs, 'user_mother_toungh');
  const country = quotedList(prefs, 'user_country');
  const city = quotedList(prefs, 'user_city');
  const state = quotedList(prefs, 'user_state');
  const zodiacs = quotedList(prefs, 'user_zodiacs');
  const nakshatra = quotedList(prefs, 'user_nakshatra');
  const gotra = quotedList(prefs, 'user_gotra');
  const employed2 = quotedList(prefs, 'user_employed_In');
  // PHP compared user_caste with the *imploded religion list string* ('"Hindu","Sikh"' or '""').
  const casteLiteral = religion.length === 1 && religion[0] === '' && phpCount(prop(prefs, 'user_religion')) === 0
    ? '""'
    : religion.map((r) => `"${r}"`).join(',');

  const params = [];
  const ors = [
    inList('user_religion.user_religion', religion, params),
    inList('user_info.user_marital_status', marital, params),
    inList('user_education_occupations.user_employed_In', employed, params),
    inList('user_locations.user_country', country, params),
    inList('user_locations.user_city', city, params),
    inList('user_locations.user_state', state, params),
    inList('user_education_occupations.user_occupation', occupation, params),
    inList('user_info.user_mother_toungh', tongue, params),
    inList('user_horoscope.user_zodiacs', zodiacs, params),
    inList('user_horoscope.user_nakhyatra', nakshatra, params),
    inList('user_horoscope.user_gotra', gotra, params),
    inList('user_education_occupations.user_employed_In', employed2, params),
  ];
  ors.push('user_education_occupations.user_anual_income BETWEEN ? AND ?');
  params.push(interp(minI), interp(maxI));
  ors.push('user_physical_details.user_height BETWEEN ? AND ?');
  params.push(interp(minH), interp(maxH));
  params.push(gender);
  const notIn = blockNotIn(blocked, params);
  params.push(casteLiteral);
  const rows = await db.query(
    `SELECT * FROM user_info${FULL_LEFT_JOIN_SQL} WHERE (${ors.join(' OR ')}) AND ( user_info.user_gender = ? AND user_info.user_status = 'Approved' AND user_info.deleted = 1 AND user_info.status = 1 AND ${notIn} AND user_info.marriage_status = 0 AND user_religion.user_caste = ?)`,
    params
  );
  return rows.length
    ? { status: true, success: true, data: rows, message: `${rows.length} records Match` }
    : { status: false, success: false, data: [], message: 'No Match Found' };
}

/**
 * filterController::filterData — the PHP built its SQL with a stray ";" inside the WHERE
 * parentheses, so MySQL always rejected it (HTTP 500) once the preference checks passed.
 * The checks are reproduced, then the same failure is returned.
 */
async function filterData(userId) {
  if (emptyUserId(userId)) return { status: false, success: false, message: 'Please enter required parametes' };
  const prefs = await loadPreferences(userId);
  await defaultPlanType();
  ['user_min_height', 'user_max_height', 'user_max_anual_income', 'user_min_anual_income', 'user_zodiacs'].forEach((k) => prop(prefs, k));
  await oppositeGender(userId);
  await blockList(userId);
  ['user_marital_status', 'user_religion', 'user_employed_In', 'user_occupation', 'user_mother_toungh', 'user_country', 'user_city',
    'user_state', 'user_zodiacs', 'user_nakshatra', 'user_gotra', 'user_employed_In'].forEach((k) => quotedList(prefs, k));
  throw phpFatal('SQLSTATE[42000]: Syntax error or access violation: 1064 (legacy filterData query)');
}

/** perfactMatch: `!empty($collection)` is always true for a Collection, so PHP always answered "No Match Found". */
async function perfactMatch(userId) {
  if (emptyUserId(userId)) return { status: false, success: false, message: 'Please enter required parametes' };
  await db.query('SELECT 1 FROM user_partnerpreference WHERE user_ID = ?', [userId]);
  return { ...NO_MATCH };
}

async function getSpotlightdata(userId) {
  if (emptyUserId(userId)) return { status: false, success: false, message: 'Please enter required parametes' };
  const gender = await oppositeGender(userId);
  const blocked = await blockList(userId);
  const params = [gender, userId];
  const notIn = blockNotIn(blocked, params);
  const rows = await db.query(
    `SELECT * FROM user_info${FULL_LEFT_JOIN_SQL} WHERE user_info.user_gender = ? AND user_info.user_id <> ? AND user_info.spotlight = 1 AND ${notIn} AND user_info.user_status = 'Approved' AND user_info.deleted = 1 AND user_info.status = 1`,
    params
  );
  return rows.length ? { status: true, success: true, data: rows, message: `${rows.length} records Match` } : { ...NO_MATCH };
}

async function getOnlinedata(userId) {
  if (emptyUserId(userId)) return undefined; // PHP returned nothing
  const gender = await oppositeGender(userId);
  const blocked = await blockList(userId);
  const p1 = [gender];
  const notIn1 = blockNotIn(blocked, p1);
  p1.push(userId);
  const online = await db.query(
    `SELECT * FROM user_info${FULL_LEFT_JOIN_SQL} WHERE user_info.user_gender = ? AND user_info.user_status = 'Approved' AND ${notIn1} AND user_info.user_id <> ? AND user_info.deleted = 1 AND user_info.status = 1 AND user_info.online_status = 1 AND user_info.marriage_status = 0`,
    p1
  );
  if (online.length < 5) {
    const p2 = [gender];
    const notIn2 = blockNotIn(blocked, p2);
    p2.push(userId);
    const others = await db.query(
      `SELECT * FROM user_info${FULL_LEFT_JOIN_SQL} WHERE user_info.user_gender = ? AND ${notIn2} AND user_info.user_id <> ? AND user_info.online_status = 0 AND user_info.user_status = 'Approved' AND user_info.deleted = 1 AND user_info.status = 1 AND user_info.user_all_table_complited = 1 ORDER BY RAND() LIMIT 10`,
      p2
    );
    return { status: true, success: true, data: [...others, ...online], message: `${online.length + others.length} records Match` };
  }
  return { status: true, success: true, data: online, message: `${online.length} records Match` };
}

async function recentlyJoinedMatches(userId) {
  if (emptyUserId(userId)) return { status: false, success: false, message: 'Please enter required parametes' };
  const gender = await oppositeGender(userId);
  const blocked = await blockList(userId);
  const params = [gender, userId];
  const notIn = blockNotIn(blocked, params);
  params.push(since30Days());
  const rows = await db.query(
    `SELECT * FROM user_info${FULL_LEFT_JOIN_SQL} WHERE user_info.user_gender = ? AND user_info.user_id <> ? AND user_info.user_status = 'Approved' AND ${notIn} AND user_info.deleted = 1 AND user_info.status = 1 AND user_info.marriage_status = 0 AND user_info.user_creation_date_time >= ?`,
    params
  );
  return rows.length ? { status: true, success: true, data: rows, message: `${rows.length} records Match` } : { ...NO_MATCH };
}

// ---------------------------------------------------------------- match percentage

const MATCH_WEIGHTS = {
  user_min_height: 1, user_max_height: 1, user_religion: 5, user_country: 2, user_marital_status: 4, user_state: 2,
  user_city: 2, user_employed_In: 2, user_occupation: 2, user_mother_toungh: 5, user_min_anual_income: 5,
  user_max_anual_income: 0, user_nakshatra: 5, user_zodiacs: 5, user_gotra: 5,
};

/** filterController::calculateMatchPercentage (array_intersect uses string comparison). */
function calculateMatchPercentage(a, b) {
  let total = 0;
  let max = 0;
  for (const [cat, weight] of Object.entries(MATCH_WEIGHTS)) {
    max += weight;
    const x = prop(a, cat);
    const y = prop(b, cat);
    if (Array.isArray(x) && Array.isArray(y)) {
      const ys = new Set(y.map((v) => String(v)));
      if (x.some((v) => ys.has(String(v)))) total += weight;
    } else if (x === y || (x !== null && y !== null && typeof x === typeof y && JSON.stringify(x) === JSON.stringify(y))) {
      total += weight;
    }
  }
  return (total / max) * 100;
}

/** PHP round() — half away from zero. */
function phpRound(n) {
  return Math.sign(n) * Math.round(Math.abs(n));
}

async function matchPercent(loginUserId, otherUserId) {
  try {
    const a = await db.query('SELECT json_data FROM user_partnerpreference WHERE user_ID = ?', [loginUserId ?? '']);
    const b = await db.query('SELECT json_data FROM user_partnerpreference WHERE user_ID = ?', [otherUserId ?? '']);
    if (!a.length || !b.length) throw new Error('Undefined array key 0');
    const pa = JSON.parse(a[0].json_data);
    const pb = JSON.parse(b[0].json_data);
    return { status: true, success: true, matches_Count: phpRound(calculateMatchPercentage(pa, pb)) };
  } catch (e) {
    return { status: false, success: false, matches_Count: 0, message: {} };
  }
}

module.exports = {
  BUILDER_SPECS,
  runBuilderVariant,
  byCastMatchesForJob,
  matches,
  matchByCast,
  filterData,
  perfactMatch,
  getSpotlightdata,
  getOnlinedata,
  recentlyJoinedMatches,
  matchPercent,
  calculateMatchPercentage,
  // exported for unit tests
  _internal: { guardPasses, phpCount, collectionFilterNullKey, prop, shuffle, phpRound },
};
