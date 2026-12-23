'use strict';

/**
 * POST /dashboardStats — the admin landing page and the analytics dashboard, one call each.
 *
 * Body (all optional):
 *   view     : 'overview' (landing page: summary, alerts, recent lists, admin activity)
 *              or 'analytics' (dashboard: KPIs and every chart). Default 'analytics'.
 *   from, to : 'YYYY-MM-DD' (both or neither). Neither = lifetime.
 *   tz       : the admin's UTC offset, '+05:30'. Dates are grouped by the admin's calendar day.
 *
 * Two kinds of figures, labelled in the answer:
 *   lifetime  — counts over every member / plan / story, whatever the range.
 *   period    — what happened between from and to (registrations, purchases, activity), with
 *               growth against the period of the same length just before. With no range the
 *               period is the last 30 days.
 * Member distributions (gender, age, location, approval, membership) cover the members who
 * registered in the range, or every member without a range.
 *
 * Only aggregate counts and public profile fields (member id, name, photo, gender, dates and
 * statuses) are returned: never e-mail addresses, phone numbers, messages or documents.
 * Admin token only (see routes/index.js ADMIN_ONLY).
 */
const db = require('../config/database');
const config = require('../config/environment');
const logger = require('../utils/logger');
const { send } = require('../utils/response');
const { logTableExists } = require('../middleware/adminAudit');
const { pendingCondition: pendingDeleteCondition } = require('./deleteRequestController');
const { pendingCondition: pendingStoryCondition } = require('../services/successStoryService');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TZ_RE = /^[+-](0\d|1[0-4]):[0-5]\d$/;
const MAX_RANGE_DAYS = 3660;
const RECENT_LIMIT = 6;

// ------------------------------------------------------------------ date helpers (UTC arithmetic on calendar days)

const toDate = (s) => new Date(`${s}T00:00:00Z`);
const fmt = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => {
  const d = toDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
};
const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
const validDate = (s) => typeof s === 'string' && DATE_RE.test(s) && fmt(toDate(s)) === s;
const nextMonth = (m) => {
  let [y, mo] = m.split('-').map(Number);
  mo += 1;
  if (mo > 12) {
    mo = 1;
    y += 1;
  }
  return `${y}-${String(mo).padStart(2, '0')}`;
};

function offsetMinutes(tz) {
  const sign = tz[0] === '-' ? -1 : 1;
  return sign * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(4, 6)));
}

/** Monday of the week that holds `s`. */
function weekStart(s) {
  const d = toDate(s);
  return addDays(s, -((d.getUTCDay() + 6) % 7));
}

function growth(cur, prev) {
  cur = Number(cur) || 0;
  prev = Number(prev) || 0;
  if (prev === 0) return cur === 0 ? 0 : null; // null = new activity, no base to compare with
  return Math.round(((cur - prev) / prev) * 1000) / 10;
}

const num = (v) => Number(v) || 0;
const day = (v) => (v ? String(v).slice(0, 10) : null);

// ------------------------------------------------------------------ input

function readInput(body) {
  const b = body && typeof body === 'object' ? body : {};
  const tz = typeof b.tz === 'string' && TZ_RE.test(b.tz) ? b.tz : '+05:30';
  const view = b.view === 'overview' ? 'overview' : 'analytics';
  const today = fmt(new Date(Date.now() + offsetMinutes(tz) * 60000));

  let from = null;
  let to = null;
  if (b.from || b.to) {
    if (!validDate(b.from) || !validDate(b.to) || b.from > b.to) return { error: 'Invalid date range' };
    if (daysBetween(b.from, b.to) > MAX_RANGE_DAYS) return { error: 'Date range is too long' };
    from = b.from;
    to = b.to;
  }

  // the period that "growth" compares, and the one before it
  const curFrom = from || addDays(today, -29);
  const curTo = to || today;
  const len = daysBetween(curFrom, curTo) + 1;
  const prevTo = addDays(curFrom, -1);
  const prevFrom = addDays(prevTo, -(len - 1));

  // month axis of the monthly charts: the range, or the last 12 months
  const firstMonth = (from || addDays(today, -335)).slice(0, 7);
  const lastMonth = (to || today).slice(0, 7);

  return { view, tz, today, from, to, curFrom, curTo, prevFrom, prevTo, firstMonth, lastMonth };
}

// ------------------------------------------------------------------ SQL fragments

function sqlParts(inp) {
  const tz = db.escape(inp.tz);
  const dbTz = db.escape(config.db.timezone || '+00:00');
  /** a TIMESTAMP / DATETIME column, read in the session zone, as the admin's local date */
  const localDay = (col) => `DATE(CONVERT_TZ(${col}, ${dbTz}, ${tz}))`;
  /** the varchar ISO-8601 UTC columns ('2026-12-19T05:26:54.190Z') of the activity tables */
  const isoDay = (col) => `DATE(CONVERT_TZ(STR_TO_DATE(LEFT(${col}, 19), '%Y-%m-%dT%H:%i:%s'), '+00:00', ${tz}))`;
  /** members who registered in the range */
  const cohort = inp.from
    ? { sql: ` AND ${localDay('u.user_creation_date_time')} BETWEEN ? AND ?`, params: [inp.from, inp.to] }
    : { sql: '', params: [] };
  /** rows of a dated table inside the range */
  const inRange = (dayExpr) => (inp.from ? { sql: ` AND ${dayExpr} BETWEEN ? AND ?`, params: [inp.from, inp.to] } : { sql: '', params: [] });
  return { localDay, isoDay, cohort, inRange };
}

const NOW_STR = "DATE_FORMAT(NOW(), '%Y-%m-%d %H:%i:%s')";
const PLAN_JOIN = 'user_plan_deatils p JOIN membership_plan m ON p.user_plan_id = m.membership_plan_id';

// ------------------------------------------------------------------ queries

function queries(inp) {
  const { localDay, isoDay, cohort, inRange } = sqlParts(inp);
  const reg = localDay('u.user_creation_date_time');
  const { curFrom, curTo, prevFrom, prevTo } = inp;
  const span = [curFrom, curTo, prevFrom, prevTo];
  const q = {};

  /** a current and a previous period count, plus the lifetime total, for one date expression */
  const periodCount = (table, dayExpr, where = '1=1') =>
    db.query(
      `SELECT SUM(${dayExpr} BETWEEN ? AND ?) AS cur, SUM(${dayExpr} BETWEEN ? AND ?) AS prev, COUNT(*) AS total FROM ${table} WHERE ${where}`,
      span
    );

  // ---------------------------------------------------------------- both views
  q.freePlan = db.query('SELECT membership_plan_type FROM membership_plan WHERE membership_plan_default = 1 ORDER BY Id LIMIT 1');

  q.members = db.query(
    `SELECT COUNT(*) AS total,
            SUM(u.user_gender = 'Male') AS male,
            SUM(u.user_gender = 'Female') AS female,
            SUM(u.status = 1 AND u.deleted = 1) AS active,
            SUM(u.status = 0 OR u.deleted = 0) AS inactive,
            SUM(u.user_status = 'Pending') AS pending,
            SUM(u.user_status = 'Approved') AS approved,
            SUM(u.user_status = 'Rejected') AS rejected,
            SUM(u.online_status = 1) AS online
       FROM user_info u WHERE 1=1${cohort.sql}`,
    cohort.params
  );

  q.planTypes = db.query(
    `SELECT u.user_membership_plan_type AS type, COUNT(*) AS n FROM user_info u WHERE 1=1${cohort.sql} GROUP BY u.user_membership_plan_type`,
    cohort.params
  );

  q.registrations = db.query(
    `SELECT SUM(${reg} BETWEEN ? AND ?) AS cur, SUM(${reg} BETWEEN ? AND ?) AS prev,
            SUM(${reg} BETWEEN ? AND ? AND u.user_gender = 'Male') AS male_cur, SUM(${reg} BETWEEN ? AND ? AND u.user_gender = 'Male') AS male_prev,
            SUM(${reg} BETWEEN ? AND ? AND u.user_gender = 'Female') AS female_cur, SUM(${reg} BETWEEN ? AND ? AND u.user_gender = 'Female') AS female_prev,
            SUM(${reg} BETWEEN ? AND ? AND u.user_status = 'Approved') AS approved_cur, SUM(${reg} BETWEEN ? AND ? AND u.user_status = 'Approved') AS approved_prev,
            SUM(${reg} = ?) AS today, SUM(${reg} = ?) AS yesterday
       FROM user_info u`,
    [...span, ...span, ...span, ...span, inp.today, addDays(inp.today, -1)]
  );

  // every paid plan activation, by local day and package (the Sales Report sums the same join)
  q.revenue = db.query(
    `SELECT ${localDay('p.plan_stating_date')} AS d, m.membership_plan_name AS plan, COUNT(*) AS n, SUM(m.membership_plan_amount) AS amount
       FROM ${PLAN_JOIN}
      WHERE m.membership_plan_amount > 0 AND p.plan_stating_date IS NOT NULL
      GROUP BY d, plan ORDER BY d`
  );

  q.planStatus = db.query(
    `SELECT SUM(p.plan_ending_date >= ${NOW_STR} AND p.plan_ending_date < DATE_FORMAT(NOW() + INTERVAL 7 DAY, '%Y-%m-%d %H:%i:%s')) AS expiring,
            SUM(p.plan_ending_date < ${NOW_STR}) AS expired
       FROM user_plan_deatils p WHERE p.active_status = 1`
  );

  q.marriages = periodCount('success_story_by_user', 'marriage_date', 'status = 1');

  // a rejected delete request (states stays 0) is not waiting any more
  q.pending = Promise.all([pendingDeleteCondition(), pendingStoryCondition()]).then(([deleteWhere, storyWhere]) => db.query(
    `SELECT (SELECT COUNT(*) FROM user_profile_images WHERE status = 'pending') AS photos,
            (SELECT COUNT(*) FROM use_id_upload WHERE status = 0 AND \`delete\` = 1) AS idProofs,
            (SELECT COUNT(*) FROM use_horoscope_upload WHERE status = 0 AND \`delete\` = 1) AS horoscopes,
            (SELECT COUNT(*) FROM use_payment_slip_upload WHERE status = 0 AND \`delete\` = 1) AS paymentSlips,
            (SELECT COUNT(*) FROM success_story_by_user WHERE ${storyWhere}) AS stories,
            (SELECT COUNT(*) FROM gender_update WHERE change_states = 0) AS genderChanges,
            (SELECT COUNT(*) FROM mobile_no_update WHERE change_states = 0) AS mobileChanges,
            (SELECT COUNT(*) FROM email_id_update WHERE change_states = 0) AS emailChanges,
            (SELECT COUNT(*) FROM whatsapp_no_update WHERE change_states = 0) AS whatsappChanges,
            (SELECT COUNT(*) FROM user_delete_request WHERE ${deleteWhere}) AS deleteRequests,
            (SELECT COUNT(*) FROM contact_admin WHERE new = 1) AS supportTickets`
  ));

  if (inp.view === 'overview') {
    // ---------------------------------------------------------------- landing page only
    q.recentMembers = db.query(
      `SELECT u.user_id AS id, u.user_full_name AS name, u.user_gender AS gender, u.user_profile_image AS photo,
              u.user_creation_date_time AS date, u.user_status AS status
         FROM user_info u ORDER BY u.user_creation_date_time DESC LIMIT ${RECENT_LIMIT}`
    );
    q.recentPurchases = db.query(
      `SELECT p.user_id AS id, u.user_full_name AS name, u.user_profile_image AS photo, m.membership_plan_name AS plan,
              m.membership_plan_amount AS amount, p.plan_stating_date AS date, p.planactiveted_mode AS mode
         FROM ${PLAN_JOIN} LEFT JOIN user_info u ON u.user_id = p.user_id
        WHERE m.membership_plan_amount > 0 ORDER BY p.plan_stating_date DESC LIMIT ${RECENT_LIMIT}`
    );
    q.recentPending = db.query(
      `SELECT u.user_id AS id, u.user_full_name AS name, u.user_gender AS gender, u.user_profile_image AS photo,
              u.user_creation_date_time AS date, u.user_status AS status
         FROM user_info u WHERE u.user_status = 'Pending' ORDER BY u.user_creation_date_time DESC LIMIT ${RECENT_LIMIT}`
    );
    q.recentPayments = db.query(
      `SELECT s.user_ID AS id, u.user_full_name AS name, u.user_profile_image AS photo, s.status AS approved
         FROM use_payment_slip_upload s LEFT JOIN user_info u ON u.user_id = s.user_ID
        WHERE s.\`delete\` = 1 ORDER BY s.status ASC, s.id DESC LIMIT ${RECENT_LIMIT}`
    );
    q.recentDocs = db.query(
      `SELECT * FROM (
         (SELECT 'ID Proof' AS kind, d.id AS rid, d.user_ID AS id, u.user_full_name AS name, u.user_profile_image AS photo, d.status AS approved
            FROM use_id_upload d LEFT JOIN user_info u ON u.user_id = d.user_ID WHERE d.\`delete\` = 1 ORDER BY d.status ASC, d.id DESC LIMIT ${RECENT_LIMIT})
         UNION ALL
         (SELECT 'Horoscope' AS kind, h.id AS rid, h.user_ID AS id, u.user_full_name AS name, u.user_profile_image AS photo, h.status AS approved
            FROM use_horoscope_upload h LEFT JOIN user_info u ON u.user_id = h.user_ID WHERE h.\`delete\` = 1 ORDER BY h.status ASC, h.id DESC LIMIT ${RECENT_LIMIT})
       ) t ORDER BY approved ASC, rid DESC LIMIT ${RECENT_LIMIT}`
    );
    q.recentStories = db.query(
      `SELECT s.login_id AS id, s.login_name AS name, s.partner_name AS partner, s.marriage_date AS date,
              s.wedding_photo AS photo, s.status AS approved
         FROM success_story_by_user s ORDER BY s.id DESC LIMIT ${RECENT_LIMIT}`
    );
    q.expiringList = db.query(
      `SELECT p.user_id AS id, u.user_full_name AS name, u.user_profile_image AS photo, p.user_plan_type AS plan, p.plan_ending_date AS date
         FROM user_plan_deatils p LEFT JOIN user_info u ON u.user_id = p.user_id
        WHERE p.active_status = 1 AND p.plan_ending_date >= ${NOW_STR}
        ORDER BY p.plan_ending_date ASC LIMIT ${RECENT_LIMIT}`
    );
    // what members did most recently (likes, views, messages, ...): who and what only, never the text
    q.memberActivity = db.query(
      `SELECT n.notify_type AS type, n.notify_created_date_time AS date,
              n.notify_by_id AS byId, a.user_full_name AS byName, a.user_profile_image AS photo,
              n.notify_to_id AS toId, b.user_full_name AS toName
         FROM (SELECT * FROM notification ORDER BY id DESC LIMIT 8) n
         LEFT JOIN user_info a ON a.user_id = n.notify_by_id
         LEFT JOIN user_info b ON b.user_id = n.notify_to_id
        ORDER BY n.id DESC`
    );
    q.adminActivity = logTableExists().then((ok) =>
      ok
        ? db.query(
            `SELECT l.action, l.action_type AS type, l.table_name AS tableName, l.target_user_id AS target, l.created_at AS date,
                    COALESCE(a.name, l.admin_user_id) AS adminName
               FROM admin_activity_log l LEFT JOIN admin a ON a.UserId = l.admin_user_id
              ORDER BY l.id DESC LIMIT 8`
          )
        : null
    );
    return q;
  }

  // ---------------------------------------------------------------- dashboard (analytics) only
  // the counts of the member browser on /dashboard: every member, same definitions as before
  q.memberBrowser = db.query(
    `SELECT COUNT(*) AS \`all\`, SUM(user_membership_plan_active = 1) AS approved, SUM(user_membership_plan_active = 0) AS inactive,
            SUM(user_membership_plan_active = 1 AND user_membership_plan_type <> 'Free') AS paid
       FROM user_info`
  );
  q.trend = db.query(
    `SELECT ${reg} AS d, u.user_gender AS g, COUNT(*) AS n FROM user_info u
      WHERE u.user_creation_date_time IS NOT NULL${cohort.sql} GROUP BY d, g ORDER BY d`,
    cohort.params
  );

  // each member's current plan row (cohort), to tell free / paid / expired apart
  q.membership = db.query(
    `SELECT p.user_plan_type AS type, (p.plan_ending_date < ${NOW_STR}) AS expired, COUNT(*) AS n
       FROM user_info u JOIN user_plan_deatils p ON p.id = (SELECT MAX(x.id) FROM user_plan_deatils x WHERE x.user_id = u.user_id AND x.active_status = 1)
      WHERE 1=1${cohort.sql} GROUP BY type, expired`,
    cohort.params
  );

  q.age = db.query(
    `SELECT CASE WHEN a.age IS NULL OR a.age < 18 THEN 'Unknown' WHEN a.age <= 25 THEN '18-25' WHEN a.age <= 30 THEN '26-30'
                 WHEN a.age <= 35 THEN '31-35' WHEN a.age <= 40 THEN '36-40' ELSE '40+' END AS bucket, COUNT(*) AS n
       FROM (SELECT COALESCE(TIMESTAMPDIFF(YEAR, STR_TO_DATE(u.user_dob, '%Y-%m-%d'), CURDATE()), NULLIF(u.user_age, 0)) AS age
               FROM user_info u WHERE 1=1${cohort.sql}) a
      GROUP BY bucket`,
    cohort.params
  );

  // COUNT(DISTINCT): a member with two location rows is still one member
  const location = (col) =>
    db.query(
      `SELECT TRIM(l.${col}) AS name, COUNT(DISTINCT u.user_id) AS n FROM user_info u JOIN user_locations l ON l.user_ID = u.user_id
        WHERE l.${col} IS NOT NULL AND TRIM(l.${col}) <> ''${cohort.sql}
        GROUP BY name ORDER BY n DESC LIMIT 10`,
      cohort.params
    );
  q.states = location('user_state');
  q.cities = location('user_city');

  // engagement: period counts and a daily series for each kind of activity
  const ENGAGEMENT = {
    profileViews: ['user_activities_for_view_profile', isoDay('created_At'), '1=1'],
    profileLikes: ['user_like', isoDay('created_At'), 'isLiked = 1'],
    shortlisted: ['user_activities_for_shortlisted_profile', isoDay('created_At'), '1=1'],
    contactViews: ['user_activities_for_contact_details', isoDay('created_At'), '1=1'],
    kundaliRequests: ['kundali_request', localDay('created_at'), '1=1'],
    messages: ['chat_messages', isoDay('created_At'), '1=1'],
  };
  for (const [key, [table, dayExpr, where]] of Object.entries(ENGAGEMENT)) {
    q[`count_${key}`] = periodCount(table, dayExpr, where);
    const r = inRange(dayExpr);
    q[`series_${key}`] = db.query(`SELECT ${dayExpr} AS d, COUNT(*) AS n FROM ${table} WHERE ${where}${r.sql} GROUP BY d`, r.params);
  }

  // package performance in the range (by activation date)
  const startDay = localDay('p.plan_stating_date');
  const pr = inRange(startDay);
  q.packages = db.query(
    `SELECT m.membership_plan_name AS plan, m.membership_plan_amount AS price, COUNT(*) AS purchases,
            SUM(m.membership_plan_amount) AS revenue,
            SUM(p.active_status = 1 AND p.plan_ending_date >= ${NOW_STR}) AS active,
            SUM(p.plan_ending_date < ${NOW_STR}) AS expired,
            SUM(EXISTS (SELECT 1 FROM user_plan_deatils x WHERE x.user_id = p.user_id AND x.id < p.id)) AS renewals
       FROM ${PLAN_JOIN} WHERE p.plan_stating_date IS NOT NULL${pr.sql}
      GROUP BY plan, price ORDER BY purchases DESC`,
    pr.params
  );
  // renewals (a member's second or later plan) by activation month, expirations by end month
  q.renewalsMonthly = db.query(
    `SELECT DATE_FORMAT(${startDay}, '%Y-%m') AS m, COUNT(*) AS n FROM user_plan_deatils p
      WHERE EXISTS (SELECT 1 FROM user_plan_deatils x WHERE x.user_id = p.user_id AND x.id < p.id)
        AND DATE_FORMAT(${startDay}, '%Y-%m') BETWEEN ? AND ? GROUP BY m`,
    [inp.firstMonth, inp.lastMonth]
  );
  q.expirationsMonthly = db.query(
    `SELECT LEFT(p.plan_ending_date, 7) AS m, COUNT(*) AS n FROM user_plan_deatils p
      WHERE p.plan_ending_date IS NOT NULL AND LEFT(p.plan_ending_date, 7) BETWEEN ? AND ? GROUP BY m`,
    [inp.firstMonth, inp.lastMonth]
  );

  // success stories by marriage month (the only date a story carries)
  const sr = inRange('s.marriage_date');
  q.storiesMonthly = db.query(
    `SELECT DATE_FORMAT(s.marriage_date, '%Y-%m') AS m, SUM(s.status = 1) AS published, SUM(s.status = 0) AS pending
       FROM success_story_by_user s WHERE s.marriage_date IS NOT NULL${sr.sql} GROUP BY m ORDER BY m`,
    sr.params
  );
  return q;
}

async function loadAll(inp) {
  const q = queries(inp);
  const keys = Object.keys(q);
  const results = await Promise.all(keys.map((k) => q[k]));
  return Object.fromEntries(keys.map((k, i) => [k, results[i]]));
}

// ------------------------------------------------------------------ shaping

/**
 * Day / week / month / year series from daily counts, zero-filled.
 * dailyByKey: { seriesName: Map(day -> count) }
 */
function buildSeries(dailyByKey, inp) {
  const names = Object.keys(dailyByKey);
  const lastDay = inp.to || inp.today;
  let firstData = lastDay;
  for (const m of Object.values(dailyByKey)) for (const d of m.keys()) if (d < firstData) firstData = d;
  const firstDay = inp.from || firstData;

  const series = (startDay, bucketOf, next) => {
    const out = new Map();
    for (let b = bucketOf(startDay); b <= bucketOf(lastDay); b = next(b)) out.set(b, Object.fromEntries(names.map((n) => [n, 0])));
    for (const name of names) {
      for (const [d, v] of dailyByKey[name]) {
        if (d < startDay || d > lastDay) continue;
        const e = out.get(bucketOf(d));
        if (e) e[name] += v;
      }
    }
    const res = { labels: [...out.keys()] };
    for (const name of names) res[name] = [...out.values()].map((v) => v[name]);
    return res;
  };

  // without a range, the day and week views would span years: keep them to a readable window
  const dayStart = inp.from ? firstDay : addDays(lastDay, -29);
  const weekStartDay = inp.from ? firstDay : addDays(lastDay, -7 * 25);
  const monthStart = inp.from ? firstDay : `${inp.firstMonth}-01`;

  return {
    day: series(dayStart, (s) => s, (s) => addDays(s, 1)),
    week: series(weekStartDay, weekStart, (s) => addDays(s, 7)),
    month: series(monthStart, (s) => s.slice(0, 7), nextMonth),
    year: series(firstDay < lastDay ? firstDay : lastDay, (s) => s.slice(0, 4), (y) => String(Number(y) + 1)),
  };
}

function monthAxis(first, last) {
  const out = [];
  for (let m = first; m <= last; m = nextMonth(m)) out.push(m);
  return out;
}

function buildRevenue(rows, inp) {
  let total = 0;
  let cur = 0;
  let prev = 0;
  let curCount = 0;
  let periodTotal = 0;
  const monthly = new Map();
  const yearly = new Map();
  const byPlan = new Map();

  for (const r of rows) {
    const d = day(r.d);
    const amount = num(r.amount);
    total += amount;
    if (!d) continue;
    if (d >= inp.curFrom && d <= inp.curTo) {
      cur += amount;
      curCount += num(r.n);
    }
    if (d >= inp.prevFrom && d <= inp.prevTo) prev += amount;
    yearly.set(d.slice(0, 4), (yearly.get(d.slice(0, 4)) || 0) + amount);
    const mo = d.slice(0, 7);
    if (mo >= inp.firstMonth && mo <= inp.lastMonth) monthly.set(mo, (monthly.get(mo) || 0) + amount);
    if (!inp.from || (d >= inp.from && d <= inp.to)) {
      periodTotal += amount;
      const key = r.plan || 'Other';
      const p = byPlan.get(key) || { amount: 0, count: 0 };
      p.amount += amount;
      p.count += num(r.n);
      byPlan.set(key, p);
    }
  }

  const months = monthAxis(inp.firstMonth, inp.lastMonth);
  const years = [...yearly.keys()].sort();
  return {
    total,
    periodTotal,
    current: cur,
    previous: prev,
    growth: growth(cur, prev),
    purchases: curCount,
    monthly: { labels: months, values: months.map((m) => monthly.get(m) || 0) },
    yearly: { labels: years, values: years.map((y) => yearly.get(y)) },
    byPlan: [...byPlan.entries()].map(([plan, v]) => ({ plan, amount: v.amount, count: v.count })).sort((a, b) => b.amount - a.amount),
  };
}

const periodOf = (rows) => {
  const r = (rows && rows[0]) || {};
  return { current: num(r.cur), previous: num(r.prev), total: num(r.total), growth: growth(r.cur, r.prev) };
};
const status01 = (v) => (num(v) === 1 ? 'Approved' : 'Pending');
const counts = (row) => Object.fromEntries(Object.entries(row || {}).map(([k, v]) => [k, num(v)]));

const ACTIVITY_LABELS = {
  PROFILE_VIEW_NOTIFICATION_OPERATION: 'viewed the profile of',
  PROFILE_VIEW_FOR_PRIVATE_ACCOUNT_NOTIFICATION_OPERATION: 'asked to view the private profile of',
  LIKE_NOTIFICATION_OPERATION: 'liked',
  CONTACT_VIEW_NOTIFICATION_OPERATION: 'viewed the contact details of',
  KUNDALI_REQUEST_NOTIFICATION_OPERATION: 'requested the Kundali of',
  SEND_MESSAGE_NOTIFICATION_OPERATION: 'sent a message to',
  PROFILE_INTEREST_ACCEPT_NOTIFICATION_OPERATION: 'accepted the interest of',
  PROFILE_PRIVATE_ACCOUNT_ACCEPT_NOTIFICATION_OPERATION: 'shared a private profile with',
};

const ADMIN_ACTIONS = {
  '/save': 'Added a record',
  '/insertData': 'Added a record',
  '/update': 'Updated a record',
  '/delete': 'Deleted a record',
  '/makeActinForMultipulData': 'Updated several records',
  '/makeActinForMultipuldeleteData': 'Deleted several records',
  '/userActivation': 'Activated a membership',
  '/profileValidation': 'Validated a profile',
  '/updateEditedPlanDetails': 'Edited plan limits',
  '/uplodeimageadmin': 'Uploaded a member photo',
  '/logoUplode': 'Changed the logo',
  '/homeLogoUplode': 'Changed the home logo',
  '/bannerUplode': 'Uploaded a banner',
  '/bannerAdv': 'Added an advertisement',
  '/bannerAdvUpdate': 'Updated an advertisement',
  '/bannerAdvDelete': 'Deleted an advertisement',
  '/waterMark': 'Changed the watermark',
  '/barCode': 'Changed the barcode',
  '/socialMediaLink': 'Updated social media links',
  '/sendCustmMail': 'Sent a custom e-mail',
  '/sendMailForChange': 'Sent a change e-mail',
  '/expiredMail': 'Sent expiry e-mails',
  '/freeMail': 'Sent free-member e-mails',
  '/feedbackAdminEntry': 'Answered feedback',
  '/eventImageUplode': 'Uploaded an event image',
  '/sendData': 'Sent data',
};

function alertsOf(p, planStatus) {
  const list = [
    ['pendingProfiles', 'profiles waiting for approval', p.profiles, '/approve/userapprove-page', 'warn'],
    ['paymentSlips', 'payment slips to verify', p.paymentSlips, '/approve/salapprovel-page', 'warn'],
    ['idProofs', 'ID proofs to verify', p.idProofs, '/approve/idapprovel-page', 'warn'],
    ['horoscopes', 'horoscopes to verify', p.horoscopes, '/approve/Horoscopeapprovel-page', 'warn'],
    ['photos', 'profile photos to approve', p.photos, '/approve/profileimagepprove-page', 'warn'],
    ['stories', 'success stories to publish', p.stories, '/approve/successstotyapprovel-page', 'info'],
    ['deleteRequests', 'account deletion requests', p.deleteRequests, '/approve/deleterequest-page', 'danger'],
    ['genderChanges', 'gender change requests', p.genderChanges, '/approve/genderchange-page', 'info'],
    ['mobileChanges', 'mobile number change requests', p.mobileChanges, '/approve/mobilechange-page', 'info'],
    ['emailChanges', 'e-mail change requests', p.emailChanges, '/approve/emailidchange-page', 'info'],
    ['whatsappChanges', 'WhatsApp number change requests', p.whatsappChanges, '/approve/whatsappchange-page', 'info'],
    ['expiring', 'memberships expire in the next 7 days', planStatus.expiring, '/expire-member', 'danger'],
    ['supportTickets', 'new support tickets', p.supportTickets, '/support-ticket', 'info'],
  ];
  return list.filter((a) => a[2] > 0).map(([key, label, count, route, level]) => ({ key, label, count, route, level }));
}

function shape(raw, inp) {
  const m = raw.members[0] || {};
  const r = raw.registrations[0] || {};
  const freeType = (raw.freePlan[0] && raw.freePlan[0].membership_plan_type) || 'Free';
  const planStatus = counts(raw.planStatus[0]);
  const pending = { ...counts(raw.pending[0]), profiles: num(m.pending) };
  const revenue = buildRevenue(raw.revenue, inp);
  const marriages = periodOf(raw.marriages);
  const filtered = !!inp.from;

  let free = 0;
  let premium = 0;
  for (const p of raw.planTypes) {
    if (!p.type) continue;
    if (p.type === freeType) free += num(p.n);
    else premium += num(p.n);
  }

  const out = {
    success: true,
    view: inp.view,
    range: {
      from: inp.from,
      to: inp.to,
      today: inp.today,
      filtered,
      period: { from: inp.curFrom, to: inp.curTo },
      previous: { from: inp.prevFrom, to: inp.prevTo },
    },
    // scope: 'cohort' = members who registered in the range (all members without one),
    //        'lifetime' = never filtered, 'period' = counted inside the range
    summary: {
      totalMembers: { value: num(m.total), scope: 'cohort', period: num(r.cur), growth: growth(r.cur, r.prev) },
      maleMembers: { value: num(m.male), scope: 'cohort', period: num(r.male_cur), growth: growth(r.male_cur, r.male_prev) },
      femaleMembers: { value: num(m.female), scope: 'cohort', period: num(r.female_cur), growth: growth(r.female_cur, r.female_prev) },
      activeMembers: { value: num(m.active), scope: 'cohort', online: num(m.online) },
      inactiveMembers: { value: num(m.inactive), scope: 'cohort' },
      pendingApprovals: { value: num(m.pending), scope: 'cohort' },
      approvedProfiles: { value: num(m.approved), scope: 'cohort', period: num(r.approved_cur), growth: growth(r.approved_cur, r.approved_prev) },
      rejectedProfiles: { value: num(m.rejected), scope: 'cohort' },
      freeMembers: { value: free, scope: 'cohort' },
      premiumMembers: { value: premium, scope: 'cohort', period: revenue.purchases },
      todayRegistrations: { value: num(r.today), scope: 'lifetime', growth: growth(r.today, r.yesterday) },
      totalRevenue: { value: filtered ? revenue.periodTotal : revenue.total, scope: filtered ? 'period' : 'lifetime', allTime: revenue.total, period: revenue.current, growth: revenue.growth },
      expiringMemberships: { value: planStatus.expiring, scope: 'lifetime' },
      expiredMemberships: { value: planStatus.expired, scope: 'lifetime' },
      pendingPayments: { value: pending.paymentSlips, scope: 'lifetime' },
      successfulMarriages: { value: filtered ? marriages.current : marriages.total, scope: filtered ? 'period' : 'lifetime', period: marriages.current, growth: marriages.growth },
    },
    pending,
    alerts: alertsOf(pending, planStatus),
  };

  if (inp.view === 'overview') {
    out.recent = {
      members: raw.recentMembers,
      purchases: raw.recentPurchases.map((p) => ({ ...p, amount: num(p.amount) })),
      pendingApprovals: raw.recentPending,
      paymentRequests: raw.recentPayments.map((p) => ({ id: p.id, name: p.name, photo: p.photo, status: status01(p.approved) })),
      documents: raw.recentDocs.map((d) => ({ id: d.id, name: d.name, photo: d.photo, kind: d.kind, status: status01(d.approved) })),
      expiring: raw.expiringList.map((e) => ({ ...e, status: 'Expiring' })),
      successStories: raw.recentStories.map((s) => ({ id: s.id, name: s.name, partner: s.partner, date: s.date, photo: s.photo, status: status01(s.approved) })),
      memberActivity: raw.memberActivity.map((a) => ({
        id: a.byId,
        name: a.byName || a.byId,
        photo: a.photo,
        text: `${ACTIVITY_LABELS[a.type] || 'interacted with'} ${a.toName || a.toId || 'a member'}`,
        date: a.date,
      })),
    };
    out.adminActivity = raw.adminActivity
      ? {
          available: true,
          items: raw.adminActivity.map((a) => ({
            admin: a.adminName,
            text: `${ADMIN_ACTIONS[a.action] || a.action}${a.type ? ` (${a.type})` : ''}${a.tableName ? ` in ${a.tableName}` : ''}`,
            target: a.target,
            date: a.date,
          })),
        }
      : { available: false, items: [] };
    return out;
  }

  // ---------------------------------------------------------------- analytics
  const membership = { free: 0, paid: 0, expired: 0 };
  for (const p of raw.membership) {
    if (num(p.expired) === 1) membership.expired += num(p.n);
    else if (p.type === freeType) membership.free += num(p.n);
    else membership.paid += num(p.n);
  }
  membership.noPlan = Math.max(0, num(m.total) - membership.free - membership.paid - membership.expired);

  const ageOrder = ['18-25', '26-30', '31-35', '36-40', '40+', 'Unknown'];
  const ageMap = Object.fromEntries(raw.age.map((a) => [a.bucket, num(a.n)]));

  const trendDaily = { male: new Map(), female: new Map() };
  for (const row of raw.trend) {
    const d = day(row.d);
    const key = row.g === 'Male' ? 'male' : row.g === 'Female' ? 'female' : null;
    if (d && key) trendDaily[key].set(d, (trendDaily[key].get(d) || 0) + num(row.n));
  }

  const engagementKeys = ['profileViews', 'profileLikes', 'shortlisted', 'contactViews', 'kundaliRequests', 'messages'];
  const engagementDaily = {};
  const engagement = {};
  for (const k of engagementKeys) {
    engagementDaily[k] = new Map(raw[`series_${k}`].filter((x) => x.d).map((x) => [day(x.d), num(x.n)]));
    engagement[k] = periodOf(raw[`count_${k}`]);
  }
  engagement.successfulMatches = marriages;

  const months = monthAxis(inp.firstMonth, inp.lastMonth);
  const renewals = new Map(raw.renewalsMonthly.map((x) => [x.m, num(x.n)]));
  const expirations = new Map(raw.expirationsMonthly.map((x) => [x.m, num(x.n)]));

  const storyMonths = raw.storiesMonthly.length ? monthAxis(raw.storiesMonthly[0].m, raw.storiesMonthly[raw.storiesMonthly.length - 1].m) : [];
  const stories = new Map(raw.storiesMonthly.map((x) => [x.m, x]));

  out.charts = {
    registrationTrend: buildSeries(trendDaily, inp),
    gender: { male: num(m.male), female: num(m.female) },
    membership,
    approval: { approved: num(m.approved), pending: num(m.pending), rejected: num(m.rejected) },
    activeStatus: { active: num(m.active), inactive: num(m.inactive) },
    revenue,
    age: { labels: ageOrder, values: ageOrder.map((k) => ageMap[k] || 0) },
    states: raw.states.map((s) => ({ name: s.name, count: num(s.n) })),
    cities: raw.cities.map((s) => ({ name: s.name, count: num(s.n) })),
    engagement: buildSeries(engagementDaily, inp),
    packages: {
      list: raw.packages.map((p) => ({
        plan: p.plan, price: num(p.price), purchases: num(p.purchases), revenue: num(p.revenue),
        active: num(p.active), expired: num(p.expired), renewals: num(p.renewals),
      })),
      monthly: { labels: months, renewals: months.map((x) => renewals.get(x) || 0), expirations: months.map((x) => expirations.get(x) || 0) },
    },
    stories: {
      labels: storyMonths,
      published: storyMonths.map((x) => num(stories.get(x) && stories.get(x).published)),
      pending: storyMonths.map((x) => num(stories.get(x) && stories.get(x).pending)),
    },
  };
  out.engagement = engagement;
  out.memberBrowser = counts(raw.memberBrowser[0]);
  return out;
}

// ------------------------------------------------------------------ handler

async function dashboardStats(req, res) {
  const inp = readInput(req.body);
  if (inp.error) return send(res, { success: false, message: inp.error }, 422);
  try {
    const raw = await loadAll(inp);
    return send(res, shape(raw, inp));
  } catch (e) {
    logger.error(`dashboardStats failed: ${e.message}`, { code: e.code });
    return send(res, { success: false, message: 'Could not load the dashboard statistics' }, 500);
  }
}

module.exports = { dashboardStats, _internal: { readInput, buildSeries, buildRevenue, growth, weekStart, alertsOf } };
