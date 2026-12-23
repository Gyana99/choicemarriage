'use strict';

/**
 * Membership packages: one place that decides whether a member may do a package-limited activity,
 * deducts the balance once, and describes the plan for the My Plan page.
 *
 * Data (existing tables, existing meaning; nothing is hardcoded here except which counter column
 * belongs to which activity):
 *   membership_plan        package limits. 0 / NULL = not included, -1 = unlimited, n > 0 = n uses.
 *   user_plan_deatils      activations; active_status = 1 is the current one, plan_ending_date its expiry.
 *   plan_details           allocated counters of the current plan (set on activation and upgrade).
 *   edited_plan_details    remaining counters (one row per member, UNIQUE user_id). Only this file
 *                          and memberAccessController decrement it, always "WHERE col > 0".
 *
 * Rules for every restricted activity, in this order:
 *   1. already done against the same member      -> allowed again, nothing deducted
 *      (a member keeps what they paid for, also after the plan expired, as with contacts before);
 *   2. no active plan row                         -> NO_ACTIVE_PLAN;
 *   3. plan_ending_date passed                    -> PLAN_EXPIRED;
 *   4. package value 0/NULL and no balance left   -> NOT_INCLUDED;
 *   5. balance 0 (and not unlimited)              -> LIMIT_EXHAUSTED;
 *   6. otherwise allowed; consume() deducts 1 in the same transaction that writes the activity row.
 *
 * Activities without a package column (like, shortlist, interest, search, premium / recommended
 * matches) are not limited by any package: evaluate() answers UNRESTRICTED and nothing is counted.
 */
const db = require('../config/database');

const UNLIMITED = -1;

/** Per-member repeat checks: true when this activity was already done (and paid) for the pair. */
const repeatChecks = {
  async profile_view(q, by, to, lock) {
    const rows = await q(
      `SELECT 1 FROM user_activities_for_view_profile WHERE profile_view_by_profile_id = ? AND viewed_profile_id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
      [by, to]
    );
    return rows.length > 0;
  },
  async photo_view(q, by, to, lock) {
    const rows = await q(
      `SELECT 1 FROM user_activities_for_view_profile WHERE profile_view_by_profile_id = ? AND viewed_profile_id = ? AND photo_viewed = 1 LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
      [by, to]
    );
    return rows.length > 0;
  },
  async contact_view(q, by, to, lock) {
    const rows = await q(
      `SELECT 1 FROM user_activities_for_contact_details WHERE profile_view_by_profile_id = ? AND viewed_profile_id = ? AND viewed_contact = 1 LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
      [by, to]
    );
    return rows.length > 0;
  },
  async horoscope_view(q, by, to, lock) {
    const rows = await q(
      `SELECT 1 FROM user_activities_for_horoscope_details WHERE profile_view_by_profile_id = ? AND viewed_profile_id = ? AND viewed_horoscope = '1' LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
      [by, to]
    );
    return rows.length > 0;
  },
  async kundali_request(q, by, to, lock) {
    const rows = await q(`SELECT 1 FROM kundali_request WHERE requested_by = ? AND requested_to = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [by, to]);
    return rows.length > 0;
  },
  async chat(q, by, to, lock) {
    return Boolean(await chatConnection(q, by, to, lock));
  },
};

/**
 * Package-limited activities. `counter` is the edited_plan_details / plan_details column, `packageColumn`
 * the membership_plan column it is filled from (memberController.planCounters / userActivation).
 *   deducts: false  -> needs the balance but does not use it (Kundali request; viewing it deducts)
 *   passive: true   -> used by other members' actions (your number shown to them), never by you
 */
const ACTIVITIES = {
  profile_view: { label: 'Profile View', plural: 'profile views', counter: 'profile_viwe', packageColumn: 'membership_plan_visibility', icon: 'fa-regular fa-eye' },
  photo_view: { label: 'Photo View', plural: 'photo views', counter: 'photoviwe', packageColumn: 'membership_plan_no_of_photo', icon: 'fa-regular fa-image' },
  contact_view: { label: 'Contact View', plural: 'contact views', counter: 'contact_view', packageColumn: 'membership_plan_no_of_contact', icon: 'fa-solid fa-address-book' },
  horoscope_view: { label: 'Horoscope View', plural: 'horoscope views', counter: 'horscope', packageColumn: 'membership_plan_no_of_horscope', icon: 'fa-solid fa-moon' },
  kundali_request: { label: 'Kundali Request', plural: 'Kundali requests', counter: 'horscope', packageColumn: 'membership_plan_no_of_horscope', icon: 'fa-solid fa-scroll', deducts: false },
  chat: { label: 'Chat', plural: 'new chats', counter: 'chating', packageColumn: 'membership_plan_chating', icon: 'fa-regular fa-comments' },
  send_message: { label: 'Message', plural: 'messages', counter: 'sendmessage', packageColumn: 'membership_plan_of_send_message', icon: 'fa-regular fa-paper-plane', perMember: false },
  contact_view_other: {
    label: 'Your Contact Shown', plural: 'times your contact can be shown', counter: 'contact_view_other',
    packageColumn: 'membership_plan_show_contact_number_other', icon: 'fa-solid fa-phone', passive: true,
  },
};

/** Activities the packages do not limit (no package column). Listed so the API can say so. */
const UNRESTRICTED = {
  like: 'Like / Interest', // on this site "sending interest" is the Like (user_like)
  shortlist: 'Shortlist',
  search: 'Search',
  premium_matches: 'Premium Matches',
  recommended_matches: 'Recommended Matches',
};

/** Order of the usage cards on My Plan (Kundali request shares the horoscope balance, so it is not a card). */
const SUMMARY_ORDER = ['profile_view', 'photo_view', 'contact_view', 'horoscope_view', 'chat', 'send_message', 'contact_view_other'];

const toInt = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};

function isKnown(activity) {
  return Object.prototype.hasOwnProperty.call(ACTIVITIES, activity) || Object.prototype.hasOwnProperty.call(UNRESTRICTED, activity);
}

/** Existing chat room between two members, either direction. */
async function chatConnection(q, a, b, lock = false) {
  const rows = await q(
    `SELECT connection_id, requested_by, requested_to, block_status FROM chat_connection_details
      WHERE (requested_by = ? AND requested_to = ?) OR (requested_by = ? AND requested_to = ?)
      ORDER BY id LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [a, b, b, a]
  );
  return rows[0] || null;
}

/**
 * Current plan and counters of a member. With lock = true the edited_plan_details row is locked
 * (FOR UPDATE) so parallel requests of the same member run one after the other.
 */
async function loadState(q, userId, { lock = false } = {}) {
  const remaining = await q(`SELECT * FROM edited_plan_details WHERE user_id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [userId]);
  const plans = await q(
    `SELECT p.id, p.user_plan_type, p.user_plan_id, p.plan_stating_date, p.plan_ending_date, p.planactiveted_mode,
        (p.plan_ending_date > NOW()) AS live, TIMESTAMPDIFF(SECOND, NOW(), p.plan_ending_date) AS seconds_left,
        m.membership_plan_id, m.membership_plan_name, m.membership_plan_type, m.membership_plan_amount, m.membership_plan_currency,
        m.membership_plan_validity_date, m.membership_plan_default, m.membership_plan_visibility, m.membership_plan_no_of_photo,
        m.membership_plan_of_send_message, m.membership_plan_no_of_horscope, m.membership_plan_no_of_contact,
        m.membership_plan_show_contact_number_other, m.membership_plan_chating
      FROM user_plan_deatils p
      LEFT JOIN membership_plan m ON m.membership_plan_id = p.user_plan_id
      WHERE p.user_id = ? AND p.active_status = 1
      ORDER BY p.id DESC LIMIT 1`,
    [userId]
  );
  const allocated = await q('SELECT * FROM plan_details WHERE user_id = ? ORDER BY id DESC LIMIT 1', [userId]);
  return { userId, plan: plans[0] || null, remaining: remaining[0] || null, allocated: allocated[0] || null };
}

/** Plan facts for the page and the upgrade prompt. */
function membershipOf(state) {
  const p = state.plan;
  if (!p) return { status: 'none', name: null, type: null, free: false };
  const live = Number(p.live) === 1;
  const seconds = p.seconds_left === null || p.seconds_left === undefined ? null : Number(p.seconds_left);
  const type = p.user_plan_type || p.membership_plan_type || null;
  return {
    status: live ? 'active' : 'expired',
    planId: p.user_plan_id,
    name: p.membership_plan_name || type,
    type,
    free: Number(p.membership_plan_default) === 1 || String(type || '').toLowerCase() === 'free',
    amount: p.membership_plan_amount === null || p.membership_plan_amount === undefined ? null : Number(p.membership_plan_amount),
    currency: p.membership_plan_currency || null,
    validityDays: p.membership_plan_validity_date === null || p.membership_plan_validity_date === undefined ? null : Number(p.membership_plan_validity_date),
    activatedAt: p.plan_stating_date || null,
    expiresAt: p.plan_ending_date || null,
    daysLeft: live && seconds !== null ? Math.max(0, Math.ceil(seconds / 86400)) : 0,
    activationMode: p.planactiveted_mode || null,
  };
}

/** Allocated / used / remaining of one activity. */
function usageFor(activity, state) {
  const def = ACTIVITIES[activity];
  const pkg = state.plan ? state.plan[def.packageColumn] : null;
  const pkgN = toInt(pkg);
  const rem = state.remaining ? toInt(state.remaining[def.counter]) : 0;
  const alloc = state.allocated ? toInt(state.allocated[def.counter]) : 0;
  if (pkgN === UNLIMITED || rem === UNLIMITED) {
    return { included: true, unlimited: true, allocated: null, used: null, remaining: null };
  }
  const remaining = Math.max(0, rem);
  // An admin can top up edited_plan_details without plan_details: never show "more left than allocated".
  const allocated = Math.max(0, alloc, remaining);
  const included = pkgN > 0 || allocated > 0;
  return { included, unlimited: false, allocated, used: allocated - remaining, remaining };
}

/** available | low | exhausted | unlimited | not_included (colours on My Plan). */
function usageState(u) {
  if (!u.included) return 'not_included';
  if (u.unlimited) return 'unlimited';
  if (u.remaining <= 0) return 'exhausted';
  // "nearly used up": the last 20 % of the allocation, and always the last one
  if (u.remaining <= Math.max(1, Math.ceil(u.allocated * 0.2))) return 'low';
  return 'available';
}

/** Title and text the upgrade prompt shows. */
function promptFor(code, activity, membership) {
  const def = ACTIVITIES[activity] || { label: 'Membership', plural: 'this feature' };
  const plan = membership && membership.name ? membership.name : 'your current';
  switch (code) {
    case 'PLAN_EXPIRED':
      return { title: 'Membership Expired', message: `Your ${plan} membership has expired. Renew or upgrade your plan to continue.` };
    case 'NO_ACTIVE_PLAN':
      return { title: 'No Active Membership', message: 'You do not have an active membership plan. Choose a plan to continue.' };
    case 'NOT_INCLUDED':
      return { title: `${def.label} Not Included`, message: `The ${plan} plan does not include ${def.plural}. Upgrade your plan to unlock them.` };
    case 'LIMIT_EXHAUSTED':
      return { title: `${def.label} Limit Reached`, message: `You have used all the ${def.plural} in your ${plan} plan. Upgrade your plan to get more.` };
    default:
      return null;
  }
}

const DENIALS = new Set(['NO_ACTIVE_PLAN', 'PLAN_EXPIRED', 'NOT_INCLUDED', 'LIMIT_EXHAUSTED']);

/**
 * May `userId` do `activity` (against `targetId`) right now? Does not change anything.
 * @param {object} [o]
 * @param {string} [o.targetId]  the other member, for the repeat check
 * @param {boolean} [o.repeated] skip the repeat query (caller already knows)
 * @param {object} [o.state]     from loadState (inside a transaction)
 * @param {boolean} [o.lock]     lock the repeat row (inside consume)
 * @returns {Promise<{allowed:boolean, code:string, charge:boolean, activity:string, label:string, membership?:object, usage?:object, prompt?:object|null}>}
 */
async function evaluate(q, userId, activity, { targetId, repeated, state, lock = false } = {}) {
  if (Object.prototype.hasOwnProperty.call(UNRESTRICTED, activity)) {
    return { allowed: true, code: 'UNRESTRICTED', charge: false, activity, label: UNRESTRICTED[activity] };
  }
  const def = ACTIVITIES[activity];
  if (!def || def.passive) throw new Error(`unknown activity ${activity}`);
  const st = state || (await loadState(q, userId));
  const membership = membershipOf(st);
  const usage = usageFor(activity, st);
  const base = { activity, label: def.label, membership, usage: { ...usage, state: usageState(usage) } };
  const done = repeated !== undefined ? repeated : Boolean(targetId && repeatChecks[activity] && (await repeatChecks[activity](q, userId, targetId, lock)));
  if (done) return { ...base, allowed: true, code: 'ALREADY_DONE', charge: false, prompt: null };

  let code = 'OK';
  if (membership.status === 'none') code = 'NO_ACTIVE_PLAN';
  else if (membership.status === 'expired') code = 'PLAN_EXPIRED';
  else if (!usage.included) code = 'NOT_INCLUDED';
  else if (!usage.unlimited && usage.remaining <= 0) code = 'LIMIT_EXHAUSTED';
  if (code !== 'OK') return { ...base, allowed: false, code, charge: false, prompt: promptFor(code, activity, membership) };
  return { ...base, allowed: true, code, charge: def.deducts !== false, prompt: null };
}

/** Take one unit of `activity` from the member's balance (inside the caller's transaction). */
async function deduct(q, userId, activity, ev) {
  const def = ACTIVITIES[activity];
  if (!ev.charge || ev.usage.unlimited) return ev;
  const col = db.escapeId(def.counter);
  const r = await q(`UPDATE edited_plan_details SET ${col} = ${col} - 1 WHERE user_id = ? AND ${col} > 0`, [userId]);
  if (r.affectedRows !== 1) {
    // Only possible when the row vanished or changed outside the lock: treat as used up, roll back.
    const err = new Error(`balance of ${activity} changed while locked`);
    err.code = 'MEMBERSHIP_RACE';
    throw err;
  }
  const remaining = ev.usage.remaining - 1;
  const usage = { ...ev.usage, remaining, used: ev.usage.allocated - remaining };
  usage.state = usageState(usage);
  return { ...ev, usage, charged: true };
}

/**
 * Check, deduct once and record in one transaction. `record(tx, ev)` writes the activity row; if
 * it throws, nothing is deducted. Denied requests write nothing.
 * @returns {Promise<object>} the evaluation (+ `result`: what record returned)
 */
async function consume(userId, activity, { targetId, record } = {}) {
  return db.transaction(async (tx) => {
    const state = await loadState(tx.query, userId, { lock: true });
    let ev = await evaluate(tx.query, userId, activity, { targetId, state, lock: true });
    if (!ev.allowed) return ev;
    ev = await deduct(tx.query, userId, activity, ev);
    const result = record ? await record(tx, ev) : undefined;
    return { ...ev, result };
  });
}

/** Everything the My Plan page shows. */
async function summary(userId) {
  const state = await loadState(db.query, userId);
  const membership = membershipOf(state);
  const activities = SUMMARY_ORDER.map((key) => {
    const def = ACTIVITIES[key];
    const u = usageFor(key, state);
    return {
      key,
      label: def.label,
      description: def.plural,
      icon: def.icon,
      passive: Boolean(def.passive),
      ...u,
      state: usageState(u),
    };
  });
  const history = await db.query(
    `SELECT p.id, p.user_plan_type, p.user_plan_id, p.plan_stating_date, p.plan_ending_date, CAST(p.active_status AS UNSIGNED) AS active,
        m.membership_plan_name
      FROM user_plan_deatils p LEFT JOIN membership_plan m ON m.membership_plan_id = p.user_plan_id
      WHERE p.user_id = ? ORDER BY p.id DESC LIMIT 20`,
    [userId]
  );
  return {
    membership,
    activities,
    unrestricted: Object.entries(UNRESTRICTED).map(([key, label]) => ({ key, label })),
    history: history.map((h) => ({
      id: h.id,
      name: h.membership_plan_name || h.user_plan_type,
      type: h.user_plan_type,
      activatedAt: h.plan_stating_date,
      expiresAt: h.plan_ending_date,
      current: Number(h.active) === 1,
    })),
  };
}

module.exports = {
  UNLIMITED,
  ACTIVITIES,
  UNRESTRICTED,
  DENIALS,
  isKnown,
  loadState,
  membershipOf,
  usageFor,
  usageState,
  promptFor,
  evaluate,
  deduct,
  consume,
  summary,
  chatConnection,
  toInt,
};
