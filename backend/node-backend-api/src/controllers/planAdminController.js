'use strict';

/**
 * Admin → Membership: plans (/viweplan-page, /addplan-page[/:id]) and plan types (/type-page).
 * Every route here is JWT + admin (routes/index.js ADMIN_ONLY).
 *
 *   POST /admin/plans                 { search?, type?, status?, minPrice?, maxPrice?, sort?, dir?, page?, pageSize? }
 *   POST /admin/plans/detail          { id }                       one plan + subscriber counts
 *   POST /admin/plans/save            { plan }                     create (no Id) or update (Id)
 *   POST /admin/plans/status          { id, active }               publish / unpublish
 *   POST /admin/plans/delete          { id }                       only a plan nobody ever bought
 *   POST /admin/planTypes             { search?, status?, page?, pageSize? }
 *   POST /admin/planTypes/save        { id?, type_name, active? }
 *   POST /admin/planTypes/status      { id, active }
 *   POST /admin/planTypes/delete      { id }                       only a type no plan uses
 *
 * Existing tables and meanings, nothing added:
 *   membership_plan   one row per plan; membership_plan_type is UNIQUE (one plan per type) and holds
 *                     type.name. Benefit columns: 0 = not included, -1 = unlimited, n > 0 = n uses
 *                     (services/membershipService.js). membership_plan_status 1 = shown on the website,
 *                     membership_plan_default 1 = the plan every newly approved member gets.
 *   type              plan types; name = type_name with "_" for spaces (what plans store),
 *                     used 1 = a plan has this type, deleted 1 = present / active (0 = hidden).
 *   user_plan_deatils every activation (subscriber history: never changed here).
 *
 * Subscribers keep what they bought: counters are copied into plan_details / edited_plan_details
 * when a plan is activated, so editing a plan changes only later activations.
 */
const db = require('../config/database');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');
const { audit, Refused, run } = require('../helpers/adminReview');

const ok = (res, extra = {}) => send(res, { status: true, success: true, ...extra });
const fail = (res, message, extra = {}) => send(res, { status: false, success: false, message, ...extra });
const PAGE_SIZES = [10, 25, 50, 100];

/** Benefit columns (same order as the website's plan card). */
const BENEFITS = [
  'membership_plan_visibility',
  'membership_plan_no_of_photo',
  'membership_plan_no_of_contact',
  'membership_plan_show_contact_number_other',
  'membership_plan_of_send_message',
  'membership_plan_chating',
  'membership_plan_no_of_horscope',
];
const MAX_COUNT = 1000000;
const MAX_AMOUNT = 10000000;
const MAX_DAYS = 3650;

const int = (v) => (v === null || v === undefined || String(v).trim() === '' ? NaN : Number(v));
const isInt = (n) => Number.isInteger(n);
const likeOf = (s) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Website price: amount × (100 − discount %) / 100, rounded up (Patarabibaha membership-theme.ts). */
function payable(amount, discount) {
  const a = Number(amount) || 0;
  const d = Number(discount) > 0 && Number(discount) < 100 ? Number(discount) : 0;
  return Math.ceil((a * (100 - d)) / 100);
}

/** Active subscribers (current, not expired) and all activations of every plan. */
const SUBSCRIBERS_SQL = `
  LEFT JOIN (
    SELECT user_plan_id,
           SUM(active_status = 1 AND plan_ending_date > NOW()) AS active_subscribers,
           COUNT(*) AS activations
      FROM user_plan_deatils GROUP BY user_plan_id
  ) s ON s.user_plan_id = m.membership_plan_id
  LEFT JOIN \`type\` t ON t.name = m.membership_plan_type`;

const PLAN_COLUMNS = `m.Id, m.membership_plan_id, m.membership_plan_type, m.membership_plan_name, m.membership_plan_amount,
  m.membership_plan_currency, m.membership_plan_dicount, m.membership_plan_validity_date, ${BENEFITS.map((b) => `m.${b}`).join(', ')},
  CAST(m.membership_plan_status AS UNSIGNED) AS membership_plan_status, CAST(m.membership_plan_default AS UNSIGNED) AS membership_plan_default,
  m.membership_plan_created_date_time, m.membership_plan_updated_date_time,
  t.id AS type_id, t.type_name, COALESCE(s.active_subscribers, 0) AS active_subscribers, COALESCE(s.activations, 0) AS activations`;

function shapePlan(r) {
  const out = { ...r };
  for (const k of ['membership_plan_amount', 'membership_plan_dicount', 'membership_plan_validity_date', ...BENEFITS]) {
    out[k] = r[k] === null || r[k] === undefined || r[k] === '' ? null : Number(r[k]);
  }
  out.membership_plan_status = Number(r.membership_plan_status) === 1 ? 1 : 0;
  out.membership_plan_default = Number(r.membership_plan_default) === 1 ? 1 : 0;
  out.active_subscribers = Number(r.active_subscribers) || 0;
  out.activations = Number(r.activations) || 0;
  out.payable = payable(out.membership_plan_amount, out.membership_plan_dicount);
  return out;
}

// ------------------------------------------------------------------ plans

/** The plans the website lists (/getAllData), so the admin preview picks the same colour themes. */
const SITE_PLANS_SQL = `SELECT membership_plan_id, membership_plan_type, membership_plan_name FROM membership_plan
  WHERE membership_plan_default = 0 AND membership_plan_status = 1 ORDER BY membership_plan_amount`;

async function listPlans(req, res) {
  const input = req.input || {};
  const where = [];
  const params = [];
  const search = String(opt(input, 'search', '') || '').trim().slice(0, 60);
  if (search) {
    const like = likeOf(search);
    where.push('(m.membership_plan_name LIKE ? OR m.membership_plan_type LIKE ? OR t.type_name LIKE ? OR m.membership_plan_id LIKE ?)');
    params.push(like, like, like, like);
  }
  const type = String(opt(input, 'type', '') || '').trim();
  if (type) {
    where.push('m.membership_plan_type = ?');
    params.push(type);
  }
  const status = String(opt(input, 'status', 'all'));
  if (status === 'active') where.push('CAST(m.membership_plan_status AS UNSIGNED) = 1');
  if (status === 'inactive') where.push('CAST(m.membership_plan_status AS UNSIGNED) = 0');
  const price = 'CEIL(m.membership_plan_amount * (100 - IF(m.membership_plan_dicount > 0 AND m.membership_plan_dicount < 100, m.membership_plan_dicount, 0)) / 100)';
  const min = int(opt(input, 'minPrice'));
  const max = int(opt(input, 'maxPrice'));
  if (isInt(min) && min >= 0) {
    where.push(`${price} >= ?`);
    params.push(min);
  }
  if (isInt(max) && max >= 0) {
    where.push(`${price} <= ?`);
    params.push(max);
  }
  const dir = String(opt(input, 'dir', 'asc')).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const sorts = {
    price: `${price} ${dir}, m.Id`,
    name: `m.membership_plan_name ${dir}, m.Id`,
    type: `m.membership_plan_type ${dir}, m.Id`,
    validity: `m.membership_plan_validity_date ${dir}, m.Id`,
    subscribers: `active_subscribers ${dir}, m.Id`,
    created: `m.membership_plan_created_date_time ${dir}, m.Id`,
    status: `membership_plan_status ${dir}, m.Id`,
  };
  const order = sorts[String(opt(input, 'sort', 'price'))] || sorts.price;
  const pageSize = PAGE_SIZES.includes(Number(opt(input, 'pageSize'))) ? Number(opt(input, 'pageSize')) : 10;
  const page = Math.max(1, Math.floor(Number(opt(input, 'page', 1)) || 1));
  const w = where.length ? ` WHERE ${where.join(' AND ')}` : '';

  const [rows, total, summary, types, sitePlans] = await Promise.all([
    db.query(`SELECT ${PLAN_COLUMNS} FROM membership_plan m ${SUBSCRIBERS_SQL}${w} ORDER BY ${order} LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]),
    db.query(`SELECT COUNT(*) AS n FROM membership_plan m ${SUBSCRIBERS_SQL}${w}`, params),
    db.query(
      `SELECT COUNT(*) AS total, SUM(CAST(membership_plan_status AS UNSIGNED) = 1) AS active,
              (SELECT COUNT(*) FROM \`type\`) AS types,
              (SELECT COUNT(DISTINCT user_id) FROM user_plan_deatils WHERE active_status = 1 AND plan_ending_date > NOW()) AS subscribers,
              (SELECT COUNT(DISTINCT p.user_id) FROM user_plan_deatils p JOIN membership_plan pm ON pm.membership_plan_id = p.user_plan_id
                WHERE p.active_status = 1 AND p.plan_ending_date > NOW() AND pm.membership_plan_amount > 0) AS paid_subscribers
         FROM membership_plan`
    ),
    db.query('SELECT id, type_name, name, CAST(deleted AS UNSIGNED) AS active FROM `type` ORDER BY type_name'),
    db.query(SITE_PLANS_SQL),
  ]);
  const s = summary[0] || {};
  return ok(res, {
    rows: rows.map(shapePlan),
    total: Number(total[0] && total[0].n) || 0,
    page,
    pageSize,
    summary: {
      total: Number(s.total) || 0,
      active: Number(s.active) || 0,
      inactive: (Number(s.total) || 0) - (Number(s.active) || 0),
      types: Number(s.types) || 0,
      subscribers: Number(s.subscribers) || 0,
      paidSubscribers: Number(s.paid_subscribers) || 0,
    },
    types: types.map((t) => ({ ...t, active: Number(t.active) === 1 })),
    sitePlans,
  });
}

async function planDetail(req, res) {
  const id = Number(opt(req.input, 'id'));
  if (!isInt(id) || id <= 0) return fail(res, 'Invalid plan.');
  const [rows, sitePlans] = await Promise.all([
    db.query(`SELECT ${PLAN_COLUMNS} FROM membership_plan m ${SUBSCRIBERS_SQL} WHERE m.Id = ? LIMIT 1`, [id]),
    db.query(SITE_PLANS_SQL),
  ]);
  if (!rows.length) return fail(res, 'This plan no longer exists.', { gone: true });
  return ok(res, { plan: shapePlan(rows[0]), sitePlans });
}

/**
 * Checks and normalises the editable fields. Creating: every field is required. Updating: only the
 * fields sent are checked and written (a field left out keeps its saved value); `saved` is the row
 * for the checks that need two fields (a free plan has no discount).
 * Returns { value } or { error, field }.
 */
function validatePlan(p, creating, saved = {}) {
  const has = (k) => creating || Object.prototype.hasOwnProperty.call(p, k);
  const v = {};
  if (has('membership_plan_name')) {
    const name = String(p.membership_plan_name ?? '').replace(/\s+/g, ' ').trim();
    if (!name) return { error: 'Please enter the plan name.', field: 'membership_plan_name' };
    if (name.length > 45) return { error: 'The plan name can have at most 45 characters.', field: 'membership_plan_name' };
    v.membership_plan_name = name;
  }
  if (has('membership_plan_currency')) {
    const currency = String(p.membership_plan_currency ?? '').trim() || 'INR';
    if (!/^[A-Za-z]{2,10}$/.test(currency)) return { error: 'The currency must be letters only, for example INR.', field: 'membership_plan_currency' };
    v.membership_plan_currency = currency.toUpperCase();
  }
  if (has('membership_plan_amount')) {
    const amount = int(p.membership_plan_amount);
    if (!isInt(amount) || amount < 0 || amount > MAX_AMOUNT) return { error: 'The price must be a whole number from 0 to 1,00,00,000.', field: 'membership_plan_amount' };
    v.membership_plan_amount = amount;
  }
  if (has('membership_plan_dicount')) {
    const discount = int(p.membership_plan_dicount ?? 0);
    if (!isInt(discount) || discount < 0 || discount > 99) return { error: 'The discount must be a whole percentage from 0 to 99.', field: 'membership_plan_dicount' };
    v.membership_plan_dicount = discount;
  }
  if (has('membership_plan_amount') || has('membership_plan_dicount')) {
    const amount = 'membership_plan_amount' in v ? v.membership_plan_amount : Number(saved.membership_plan_amount) || 0;
    const discount = 'membership_plan_dicount' in v ? v.membership_plan_dicount : Number(saved.membership_plan_dicount) || 0;
    if (amount === 0 && discount > 0) return { error: 'A free plan cannot have a discount.', field: 'membership_plan_dicount' };
  }
  if (has('membership_plan_validity_date')) {
    const days = int(p.membership_plan_validity_date);
    if (!isInt(days) || days < 1 || days > MAX_DAYS) return { error: 'The validity must be a whole number of days from 1 to 3650.', field: 'membership_plan_validity_date' };
    v.membership_plan_validity_date = days;
  }
  for (const b of BENEFITS) {
    if (!has(b)) continue;
    const n = int(p[b]);
    if (!isInt(n) || n < -1 || n > MAX_COUNT) return { error: 'Every benefit must be "Not included" (0), "Unlimited" or a whole number up to 10,00,000.', field: b };
    v[b] = b === 'membership_plan_visibility' ? String(n) : n; // visibility is a VARCHAR column
  }
  if (creating) {
    const type = String(p.membership_plan_type ?? '').trim();
    if (!type) return { error: 'Please choose the plan type.', field: 'membership_plan_type' };
    v.membership_plan_type = type;
  }
  return { value: v };
}

async function savePlan(req, res) {
  const p = opt(req.input, 'plan');
  if (!p || typeof p !== 'object' || Array.isArray(p)) return fail(res, 'Nothing to save.');
  const id = p.Id === undefined || p.Id === null || String(p.Id).trim() === '' ? null : Number(p.Id);
  if (id !== null && (!isInt(id) || id <= 0)) return fail(res, 'Invalid plan.');
  const creating = id === null;
  if (creating) {
    const checked = validatePlan(p, true);
    if (checked.error) return fail(res, checked.error, { field: checked.field });
  }

  const out = await run(res, async (tx) => {
    const sameName = async (name) => {
      const same = await tx.query('SELECT Id FROM membership_plan WHERE LOWER(TRIM(membership_plan_name)) = LOWER(?) AND Id <> ? LIMIT 1', [name, id || 0]);
      if (same.length) throw new Refused(`Another plan is already called "${name}". Please use a different name.`);
    };
    if (creating) {
      const v = validatePlan(p, true).value;
      await sameName(v.membership_plan_name);
      const types = await tx.query('SELECT id, name, CAST(deleted AS UNSIGNED) AS active FROM `type` WHERE name = ? LIMIT 1 FOR UPDATE', [v.membership_plan_type]);
      if (!types.length) throw new Refused('This plan type does not exist. Refresh the page and choose another one.');
      if (Number(types[0].active) !== 1) throw new Refused('This plan type is inactive. Activate it on the Plan Type page first.');
      const taken = await tx.query('SELECT membership_plan_name FROM membership_plan WHERE membership_plan_type = ? LIMIT 1', [v.membership_plan_type]);
      if (taken.length) throw new Refused(`The plan "${taken[0].membership_plan_name}" already uses this type. Each type can have one plan.`);
      const planId = `${Math.floor(Date.now() / 1000)}${Math.floor(100 + Math.random() * 900)}`;
      const cols = Object.keys(v);
      const r = await tx.query(
        `INSERT INTO membership_plan (membership_plan_id, ${cols.join(', ')}, membership_plan_status, membership_plan_default) VALUES (?, ${cols.map(() => '?').join(', ')}, 1, 0)`,
        [planId, ...cols.map((c) => v[c])]
      );
      await tx.query('UPDATE `type` SET used = 1 WHERE name = ?', [v.membership_plan_type]);
      return { id: r.insertId, planId, message: 'Plan created. It is shown on the website now.' };
    }
    const rows = await tx.query('SELECT * FROM membership_plan WHERE Id = ? FOR UPDATE', [id]);
    if (!rows.length) throw new Refused('This plan no longer exists.');
    const checked = validatePlan(p, false, rows[0]);
    if (checked.error) throw new Refused(checked.error);
    const v = checked.value;
    const cols = Object.keys(v);
    if (!cols.length) return { id, planId: rows[0].membership_plan_id, unchanged: true, message: 'Nothing was changed.' };
    if ('membership_plan_name' in v) await sameName(v.membership_plan_name);
    // the type is not changed on edit (subscriber history refers to it), as before
    await tx.query(
      `UPDATE membership_plan SET ${cols.map((c) => `${c} = ?`).join(', ')}, membership_plan_updated_date_time = NOW() WHERE Id = ?`,
      [...cols.map((c) => v[c]), id]
    );
    return {
      id,
      planId: rows[0].membership_plan_id,
      changed: cols,
      message: 'Plan updated. Members who already have it keep their current balances; the new values apply to later purchases.',
    };
  });
  if (!out) {
    // run() has answered with the refusal; nothing else to do
    return undefined;
  }
  if (!out.unchanged) await audit(req, '/admin/plans/save', creating ? 'Create plan' : 'Update plan', 'membership_plan', null);
  return ok(res, out);
}

async function planStatus(req, res) {
  const id = Number(opt(req.input, 'id'));
  const active = opt(req.input, 'active') === true || opt(req.input, 'active') === 1 || opt(req.input, 'active') === 'true';
  if (!isInt(id) || id <= 0) return fail(res, 'Invalid plan.');
  const out = await run(res, async (tx) => {
    const rows = await tx.query(
      'SELECT membership_plan_name, CAST(membership_plan_default AS UNSIGNED) AS def, CAST(membership_plan_status AS UNSIGNED) AS st FROM membership_plan WHERE Id = ? FOR UPDATE',
      [id]
    );
    if (!rows.length) throw new Refused('This plan no longer exists.');
    const r = rows[0];
    if (!active && Number(r.def) === 1) throw new Refused('This is the default plan every newly approved member gets. It cannot be deactivated.');
    if ((Number(r.st) === 1) === active) throw new Refused(active ? 'This plan is already active.' : 'This plan is already inactive.');
    await tx.query('UPDATE membership_plan SET membership_plan_status = ?, membership_plan_updated_date_time = NOW() WHERE Id = ?', [active ? 1 : 0, id]);
    return { name: r.membership_plan_name };
  });
  if (!out) return undefined;
  await audit(req, '/admin/plans/status', active ? 'Activate plan' : 'Deactivate plan', 'membership_plan', null);
  return ok(res, {
    message: active
      ? `"${out.name}" is active and shown on the website.`
      : `"${out.name}" is hidden from the website. Members who already have it keep it until it expires.`,
  });
}

async function deletePlan(req, res) {
  const id = Number(opt(req.input, 'id'));
  if (!isInt(id) || id <= 0) return fail(res, 'Invalid plan.');
  const out = await run(res, async (tx) => {
    const rows = await tx.query(
      'SELECT membership_plan_id, membership_plan_name, membership_plan_type, CAST(membership_plan_default AS UNSIGNED) AS def FROM membership_plan WHERE Id = ? FOR UPDATE',
      [id]
    );
    if (!rows.length) throw new Refused('This plan no longer exists.');
    const r = rows[0];
    if (Number(r.def) === 1) throw new Refused('This is the default plan every newly approved member gets. It cannot be deleted.');
    const used = await tx.query('SELECT COUNT(*) AS n FROM user_plan_deatils WHERE user_plan_id = ?', [r.membership_plan_id]);
    if (Number(used[0].n) > 0) {
      throw new Refused(`${used[0].n} member activation(s) refer to this plan, so it cannot be deleted. Deactivate it instead: it disappears from the website and current members keep it.`);
    }
    await tx.query('DELETE FROM membership_plan WHERE Id = ?', [id]);
    await tx.query('UPDATE `type` SET used = 0 WHERE name = ?', [r.membership_plan_type]);
    return { name: r.membership_plan_name };
  });
  if (!out) return undefined;
  await audit(req, '/admin/plans/delete', 'Delete plan', 'membership_plan', null);
  return ok(res, { message: `"${out.name}" was deleted. Its plan type can be used for a new plan.` });
}

// ------------------------------------------------------------------ plan types

const TYPE_COLUMNS = `t.id, t.type_name, t.name, CAST(t.deleted AS UNSIGNED) AS active, CAST(t.used AS UNSIGNED) AS used_flag,
  m.Id AS plan_id, m.membership_plan_name AS plan_name, CAST(m.membership_plan_status AS UNSIGNED) AS plan_status`;

function shapeType(r) {
  return {
    id: r.id,
    type_name: r.type_name,
    name: r.name,
    active: Number(r.active) === 1,
    plans: r.plan_id ? 1 : 0,
    plan: r.plan_id ? { id: r.plan_id, name: r.plan_name, active: Number(r.plan_status) === 1 } : null,
  };
}

async function listTypes(req, res) {
  const input = req.input || {};
  const where = [];
  const params = [];
  const search = String(opt(input, 'search', '') || '').trim().slice(0, 45);
  if (search) {
    where.push('(t.type_name LIKE ? OR t.name LIKE ?)');
    params.push(likeOf(search), likeOf(search));
  }
  const status = String(opt(input, 'status', 'all'));
  if (status === 'active') where.push('CAST(t.deleted AS UNSIGNED) = 1');
  if (status === 'inactive') where.push('CAST(t.deleted AS UNSIGNED) = 0');
  const w = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const pageSize = PAGE_SIZES.includes(Number(opt(input, 'pageSize'))) ? Number(opt(input, 'pageSize')) : 10;
  const page = Math.max(1, Math.floor(Number(opt(input, 'page', 1)) || 1));
  const dir = String(opt(input, 'dir', 'asc')).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const order = { name: `t.type_name ${dir}`, id: `t.id ${dir}`, status: `active ${dir}, t.type_name` }[String(opt(input, 'sort', 'id'))] || `t.id ${dir}`;
  const from = 'FROM `type` t LEFT JOIN membership_plan m ON m.membership_plan_type = t.name';
  const [rows, total, summary] = await Promise.all([
    db.query(`SELECT ${TYPE_COLUMNS} ${from}${w} ORDER BY ${order} LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]),
    db.query(`SELECT COUNT(*) AS n ${from}${w}`, params),
    db.query(`SELECT COUNT(*) AS total, SUM(CAST(t.deleted AS UNSIGNED) = 1) AS active, SUM(m.Id IS NOT NULL) AS with_plan ${from}`),
  ]);
  const s = summary[0] || {};
  return ok(res, {
    rows: rows.map(shapeType),
    total: Number(total[0] && total[0].n) || 0,
    page,
    pageSize,
    summary: {
      total: Number(s.total) || 0,
      active: Number(s.active) || 0,
      inactive: (Number(s.total) || 0) - (Number(s.active) || 0),
      withPlan: Number(s.with_plan) || 0,
    },
  });
}

async function saveType(req, res) {
  const id = opt(req.input, 'id') === null || opt(req.input, 'id') === undefined || opt(req.input, 'id') === '' ? null : Number(opt(req.input, 'id'));
  if (id !== null && (!isInt(id) || id <= 0)) return fail(res, 'Invalid plan type.');
  const typeName = String(opt(req.input, 'type_name', '') || '').replace(/\s+/g, ' ').trim();
  if (!typeName) return fail(res, 'Please enter the plan type name.', { field: 'type_name' });
  if (typeName.length > 45) return fail(res, 'The plan type name can have at most 45 characters.', { field: 'type_name' });
  if (!/^[\p{L}\p{N} &+\-()]+$/u.test(typeName)) return fail(res, 'Use letters, numbers, spaces and & + - ( ) only.', { field: 'type_name' });
  const name = typeName.replace(/ /g, '_');
  const activeIn = opt(req.input, 'active');
  const active = activeIn === undefined || activeIn === null ? null : activeIn === true || activeIn === 1 || activeIn === 'true';

  const out = await run(res, async (tx) => {
    const dup = await tx.query('SELECT id FROM `type` WHERE (LOWER(type_name) = LOWER(?) OR LOWER(name) = LOWER(?)) AND id <> ? LIMIT 1', [typeName, name, id || 0]);
    if (dup.length) throw new Refused(`A plan type called "${typeName}" already exists.`);
    if (id === null) {
      const r = await tx.query('INSERT INTO `type` (type_name, name, used, deleted) VALUES (?, ?, 0, ?)', [typeName, name, active === false ? 0 : 1]);
      return { id: r.insertId, message: `Plan type "${typeName}" added. It is now in the Add Plan list.` };
    }
    const rows = await tx.query('SELECT id, type_name, name FROM `type` WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) throw new Refused('This plan type no longer exists.');
    const old = rows[0];
    if (old.name !== name) {
      const plan = await tx.query('SELECT membership_plan_name FROM membership_plan WHERE membership_plan_type = ? LIMIT 1', [old.name]);
      const history = await tx.query('SELECT COUNT(*) AS n FROM user_plan_deatils WHERE user_plan_type = ?', [old.name]);
      if (plan.length || Number(history[0].n) > 0) {
        throw new Refused(
          `"${old.type_name}" is used by ${plan.length ? `the plan "${plan[0].membership_plan_name}"` : 'member subscriptions'}, which store this name. It cannot be renamed; rename the plan instead or add a new type.`
        );
      }
    }
    await tx.query(`UPDATE \`type\` SET type_name = ?, name = ?${active === null ? '' : ', deleted = ?'} WHERE id = ?`, active === null ? [typeName, name, id] : [typeName, name, active ? 1 : 0, id]);
    return { id, message: `Plan type "${typeName}" saved.` };
  });
  if (!out) return undefined;
  await audit(req, '/admin/planTypes/save', id === null ? 'Add plan type' : 'Update plan type', 'type', null);
  return ok(res, out);
}

async function typeStatus(req, res) {
  const id = Number(opt(req.input, 'id'));
  const active = opt(req.input, 'active') === true || opt(req.input, 'active') === 1 || opt(req.input, 'active') === 'true';
  if (!isInt(id) || id <= 0) return fail(res, 'Invalid plan type.');
  const out = await run(res, async (tx) => {
    const rows = await tx.query('SELECT type_name, CAST(deleted AS UNSIGNED) AS active FROM `type` WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) throw new Refused('This plan type no longer exists.');
    if ((Number(rows[0].active) === 1) === active) throw new Refused(active ? 'This plan type is already active.' : 'This plan type is already inactive.');
    await tx.query('UPDATE `type` SET deleted = ? WHERE id = ?', [active ? 1 : 0, id]);
    return { name: rows[0].type_name };
  });
  if (!out) return undefined;
  await audit(req, '/admin/planTypes/status', active ? 'Activate plan type' : 'Deactivate plan type', 'type', null);
  return ok(res, {
    message: active ? `"${out.name}" can be chosen for new plans again.` : `"${out.name}" is no longer offered for new plans. Existing plans are not changed.`,
  });
}

async function deleteType(req, res) {
  const id = Number(opt(req.input, 'id'));
  if (!isInt(id) || id <= 0) return fail(res, 'Invalid plan type.');
  const out = await run(res, async (tx) => {
    const rows = await tx.query('SELECT type_name, name FROM `type` WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) throw new Refused('This plan type no longer exists.');
    const t = rows[0];
    const plan = await tx.query('SELECT membership_plan_name FROM membership_plan WHERE membership_plan_type = ? LIMIT 1', [t.name]);
    if (plan.length) throw new Refused(`The plan "${plan[0].membership_plan_name}" uses "${t.type_name}", so it cannot be deleted. Deactivate it instead.`);
    const history = await tx.query('SELECT COUNT(*) AS n FROM user_plan_deatils WHERE user_plan_type = ?', [t.name]);
    if (Number(history[0].n) > 0) throw new Refused(`${history[0].n} member subscription(s) refer to "${t.type_name}", so it cannot be deleted. Deactivate it instead.`);
    await tx.query('DELETE FROM `type` WHERE id = ?', [id]);
    return { name: t.type_name };
  });
  if (!out) return undefined;
  await audit(req, '/admin/planTypes/delete', 'Delete plan type', 'type', null);
  return ok(res, { message: `Plan type "${out.name}" deleted.` });
}

module.exports = { listPlans, planDetail, savePlan, planStatus, deletePlan, listTypes, saveType, typeStatus, deleteType, _internal: { payable, validatePlan, BENEFITS } };
