'use strict';

/**
 * Membership endpoints: the My Plan data, a read-only "may I?" check for the upgrade prompt, and the
 * package-limited activities that used to be counted from the browser (profile + photo view,
 * horoscope view, starting a chat, sending a message). Every check, the deduction and the activity
 * row run in one transaction (services/membershipService.consume), so a bypassed page, a repeated
 * click or parallel requests cannot spend a balance twice or go below zero.
 *
 * Every answer: { status, success, code, message, activity, usage, membership, upgrade, title?, prompt? }
 *   code  OK | ALREADY_DONE | UNRESTRICTED              -> status true
 *         NO_ACTIVE_PLAN | PLAN_EXPIRED | NOT_INCLUDED | LIMIT_EXHAUSTED -> status false, upgrade true
 *         NOT_FOUND | PRIVATE_PROFILE | INVALID | BLOCKED | KUNDALI_NOT_AVAILABLE | ERROR -> status false
 */
const crypto = require('crypto');
const db = require('../config/database');
const logger = require('../utils/logger');
const { send } = require('../utils/response');
const { opt } = require('../helpers/input');
const membership = require('../services/membershipService');
const notifications = require('../services/emailNotificationService');
const access = require('./memberAccessController');

const TEXT = {
  OK: 'Done.',
  ALREADY_DONE: 'Already unlocked: nothing was deducted from your plan.',
  UNRESTRICTED: 'This feature is not limited by your plan.',
  NOT_FOUND: 'This profile is not available.',
  PRIVATE_PROFILE: 'This profile is private. Your request to view it must be accepted first.',
  INVALID: 'Invalid request.',
  UNAUTHORIZED: 'Unauthorized Access',
  BLOCKED: 'You cannot message this member.',
  KUNDALI_NOT_AVAILABLE: 'This member has not added a Kundali yet. Nothing was deducted from your plan.',
  ERROR: 'Something went wrong. Please try again. Nothing was deducted from your plan.',
};

/** One answer shape for all membership results. */
function answer(res, ev, extra = {}, http = 200) {
  const ok = Boolean(ev.allowed);
  const denied = membership.DENIALS.has(ev.code);
  const body = {
    status: ok,
    success: ok,
    code: ev.code,
    message: denied && ev.prompt ? ev.prompt.message : TEXT[ev.code] || TEXT.OK,
    activity: ev.activity,
    usage: ev.usage || null,
    membership: ev.membership || null,
    upgrade: denied,
    ...(denied && ev.prompt ? { title: ev.prompt.title, prompt: ev.prompt } : {}),
    ...extra,
  };
  return send(res, body, http);
}

const fail = (res, code, http = 200, extra = {}) => send(res, { status: false, success: false, code, message: TEXT[code], upgrade: false, ...extra }, http);

function serverError(res, where, e) {
  logger.error(`[membership] ${where} failed: ${e.code || ''} ${e.message}`);
  if (e.code === 'ER_BAD_FIELD_ERROR') logger.error('[membership] run database/migrations/20261219_membership_activity.sql');
  return fail(res, 'ERROR', 500);
}

// ------------------------------------------------------------------ POST /membership/status

async function status(req, res) {
  try {
    const me = await access.callerId(req);
    if (!me) return fail(res, 'UNAUTHORIZED', 403);
    const data = await membership.summary(me);
    return send(res, { status: true, success: true, profile_id: me, upgradeUrl: '/subscription/plan', ...data });
  } catch (e) {
    return serverError(res, 'status', e);
  }
}

// ------------------------------------------------------------------ POST /membership/check

/** Read-only: may the member do `activity` (against `viewid`)? Nothing is deducted or written. */
async function check(req, res) {
  try {
    const me = await access.callerId(req);
    if (!me) return fail(res, 'UNAUTHORIZED', 403);
    const activity = opt(req.input, 'activity', '');
    if (typeof activity !== 'string' || !membership.isKnown(activity) || (membership.ACTIVITIES[activity] || {}).passive) return fail(res, 'INVALID');
    const viewid = opt(req.input, 'viewid', '');
    const targetId = typeof viewid === 'string' && /^[A-Za-z0-9@._-]{1,60}$/.test(viewid) ? viewid : undefined;
    const ev = await membership.evaluate(db.query, me, activity, { targetId });
    return answer(res, ev);
  } catch (e) {
    return serverError(res, 'check', e);
  }
}

// ------------------------------------------------------------------ POST /membership/profileView

/** True when the member has a photo to show (approved gallery image or a profile picture). */
async function memberHasPhotos(member) {
  if (access.clean(member.user_profile_image)) return true;
  const rows = await db.query("SELECT 1 FROM user_profile_images WHERE user_ID = ? AND status = 'approved' LIMIT 1", [member.user_id]);
  return rows.length > 0;
}

/**
 * Opening a member's profile: one profile view (once per member) and, when the member has photos,
 * one photo view (once per member). The activity row is user_activities_for_view_profile, as before.
 * Answer: profile result as the top level, `photos: { allowed, code, usage, ... }`.
 */
async function profileView(req, res) {
  try {
    const pair = await access.resolvePair(req);
    if (pair.code) return fail(res, pair.code, pair.http || 200);
    const { viewer, member } = pair;
    const hasPhotos = await memberHasPhotos(member);
    const me = await access.viewerProfile(db.query, viewer);
    const viewedName = [access.clean(member.user_fname), access.clean(member.user_lname)].filter(Boolean).join(' ') || access.clean(member.user_full_name);

    const out = await db.transaction(async (tx) => {
      const state = await membership.loadState(tx.query, viewer, { lock: true });
      const rows = await tx.query(
        `SELECT id, photo_viewed FROM user_activities_for_view_profile
          WHERE profile_view_by_profile_id = ? AND viewed_profile_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE`,
        [viewer, member.user_id]
      );
      const prev = rows[0] || null;
      let profile = await membership.evaluate(tx.query, viewer, 'profile_view', { state, repeated: Boolean(prev) });
      if (!profile.allowed) return { profile };
      profile = await membership.deduct(tx.query, viewer, 'profile_view', profile);

      let photos;
      if (prev && Number(prev.photo_viewed) === 1) {
        photos = await membership.evaluate(tx.query, viewer, 'photo_view', { state, repeated: true });
      } else if (!hasPhotos) {
        photos = { allowed: true, code: 'NO_PHOTOS', activity: 'photo_view', charge: false };
      } else {
        photos = await membership.evaluate(tx.query, viewer, 'photo_view', { state, repeated: false });
        if (photos.allowed) photos = await membership.deduct(tx.query, viewer, 'photo_view', photos);
      }
      const photoViewed = (prev && Number(prev.photo_viewed) === 1) || (photos.allowed && photos.code !== 'NO_PHOTOS') ? 1 : 0;

      const now = new Date().toISOString();
      let id;
      if (prev) {
        await tx.query('UPDATE user_activities_for_view_profile SET created_At = ?, photo_viewed = ? WHERE id = ?', [now, photoViewed, prev.id]);
        id = prev.id;
      } else {
        const r = await tx.query(
          `INSERT INTO user_activities_for_view_profile (profile_view_by_profile_id, profile_view_by_name, viewed_profile_id, viewed_profile_name,
              profile_view_by_profile_picture, viewed_profile_picture, created_At, photo_viewed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [viewer, me.name, member.user_id, viewedName, me.image || null, access.clean(member.user_profile_image) || null, now, photoViewed]
        );
        id = r.insertId;
      }
      return { profile, photos, id, isNew: !prev };
    });

    if (out.profile.allowed) {
      // Same notification and e-mail the page's generic save / update triggered before.
      await access.notify(viewer, member.user_id, 'PROFILE_VIEW_NOTIFICATION_OPERATION', 'Viewed your profile');
      if (out.isNew) notifications.afterSave(req.auth, 'user_activities_for_view_profile', {}, out.id);
      else notifications.afterUpdate(req.auth, 'user_activities_for_view_profile', {}, { id: out.id });
    }
    const photos = out.photos
      ? {
          allowed: Boolean(out.photos.allowed),
          code: out.photos.code,
          usage: out.photos.usage || null,
          upgrade: membership.DENIALS.has(out.photos.code),
          ...(out.photos.prompt ? { title: out.photos.prompt.title, prompt: out.photos.prompt } : {}),
        }
      : { allowed: false, code: out.profile.code, usage: null, upgrade: false };
    return answer(res, out.profile, { photos });
  } catch (e) {
    return serverError(res, 'profile view', e);
  }
}

// ------------------------------------------------------------------ POST /membership/horoscopeView

/** Viewing a member's approved Kundali: one horoscope view per member. */
async function horoscopeView(req, res) {
  try {
    const pair = await access.resolvePair(req);
    if (pair.code) return fail(res, pair.code, pair.http || 200);
    const { viewer, member } = pair;
    if (!(await access.kundaliAvailable(member.user_id))) return fail(res, 'KUNDALI_NOT_AVAILABLE');
    const me = await access.viewerProfile(db.query, viewer);
    const viewedName = [access.clean(member.user_fname), access.clean(member.user_lname)].filter(Boolean).join(' ') || access.clean(member.user_full_name);

    const ev = await membership.consume(viewer, 'horoscope_view', {
      targetId: member.user_id,
      record: async (tx, e) => {
        if (e.code === 'ALREADY_DONE') return null;
        const rows = await tx.query(
          'SELECT id FROM user_activities_for_horoscope_details WHERE profile_view_by_profile_id = ? AND viewed_profile_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE',
          [viewer, member.user_id]
        );
        const now = new Date().toISOString();
        if (rows.length) {
          await tx.query("UPDATE user_activities_for_horoscope_details SET viewed_horoscope = '1', viewed_horoscope_reason = 'Done', created_At = ? WHERE id = ?", [now, rows[0].id]);
          return rows[0].id;
        }
        const r = await tx.query(
          `INSERT INTO user_activities_for_horoscope_details (profile_view_by_profile_id, profile_view_by_name, viewed_profile_id, viewed_profile_name,
              profile_view_by_profile_picture, viewed_horoscope, created_At, viewed_horoscope_reason) VALUES (?, ?, ?, ?, ?, '1', ?, 'Done')`,
          [viewer, me.name, member.user_id, viewedName, me.image || null, now]
        );
        return r.insertId;
      },
    });
    return answer(res, ev);
  } catch (e) {
    return serverError(res, 'horoscope view', e);
  }
}

// ------------------------------------------------------------------ POST /membership/startChat

const newConnectionId = () => {
  const r = crypto.randomBytes(6).toString('hex');
  return `${r}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
};

/** Open (or reopen) the chat room with a member: one chat per new member, reopening is free. */
async function startChat(req, res) {
  try {
    // Chat was never limited by profile privacy; blocked members and unknown ids are still refused.
    const pair = await access.resolvePair(req, { allowPrivate: true });
    if (pair.code) return fail(res, pair.code, pair.http || 200);
    const { viewer, member } = pair;
    const ev = await membership.consume(viewer, 'chat', {
      targetId: member.user_id,
      record: async (tx, e) => {
        if (e.code === 'ALREADY_DONE') return (await membership.chatConnection(tx.query, viewer, member.user_id)).connection_id;
        const id = newConnectionId();
        await tx.query(
          'INSERT INTO chat_connection_details (requested_by, requested_to, connection_id, block_status, created_At) VALUES (?, ?, ?, 0, ?)',
          [viewer, member.user_id, id, new Date().toISOString()]
        );
        return id;
      },
    });
    return answer(res, ev, ev.allowed ? { connection_id: ev.result } : {});
  } catch (e) {
    return serverError(res, 'start chat', e);
  }
}

// ------------------------------------------------------------------ POST /membership/sendMessage

/** Send a chat message: one message from the balance per message (as before), saved with it. */
async function sendMessage(req, res) {
  try {
    const me = await access.callerId(req);
    if (!me) return fail(res, 'UNAUTHORIZED', 403);
    const room = opt(req.input, 'chat_room_id', '');
    const content = opt(req.input, 'message_content', '');
    if (typeof room !== 'string' || !/^[A-Za-z0-9_.-]{1,200}$/.test(room)) return fail(res, 'INVALID');
    if (typeof content !== 'string' || content.trim() === '' || content.length > 2000) return fail(res, 'INVALID');
    const rows = await db.query('SELECT requested_by, requested_to, block_status FROM chat_connection_details WHERE connection_id = ? LIMIT 1', [room]);
    const conn = rows[0];
    const lc = (v) => String(v || '').toLowerCase();
    if (!conn || (lc(conn.requested_by) !== lc(me) && lc(conn.requested_to) !== lc(me))) return fail(res, 'NOT_FOUND');
    const other = lc(conn.requested_by) === lc(me) ? conn.requested_to : conn.requested_by;
    if (Number(conn.block_status) === 1 || (await access.blocked(me, other))) return fail(res, 'BLOCKED');

    const createdAt = new Date().toISOString();
    const message = { sender_id: me, receiver_id: other, message_content: content, created_At: createdAt, is_read: 0, chat_room_id: room };
    const ev = await membership.consume(me, 'send_message', {
      record: async (tx) => {
        const r = await tx.query(
          'INSERT INTO chat_messages (sender_id, receiver_id, message_content, created_At, is_read, chat_room_id) VALUES (?, ?, ?, ?, 0, ?)',
          [me, other, content, createdAt, room]
        );
        return r.insertId;
      },
    });
    if (ev.allowed) notifications.afterSave(req.auth, 'chat_messages', message, ev.result);
    return answer(res, ev, ev.allowed ? { message_id: ev.result, data: { ...message, message_id: ev.result } } : {});
  } catch (e) {
    return serverError(res, 'send message', e);
  }
}

module.exports = { status, check, profileView, horoscopeView, startChat, sendMessage };
