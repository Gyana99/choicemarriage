'use strict';

/**
 * Success stories: member submission (/successStory), admin page (/admin/successStories*) and the
 * public read (/unsecuredFatchquary). Runs against the TEST database with the
 * 20261220_success_story_review migration applied. Every member and story it creates carries the
 * test tag and is removed in afterAll.
 */
const fs = require('fs');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { createApp } = require('../../src/app');
const { resetColumnsCache } = require('../../src/helpers/optionalColumns');

const app = createApp();
const token = (claims) => jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 3600 }, config.jwt.secret, { noTimestamp: true });
const ADMIN = 'story-test-admin';
const adminToken = token({ user_id: ADMIN, role: 'SUPER_ADMIN', loginFrom: 'ADMIN' });
const tag = `SS${Date.now().toString(36).toUpperCase()}`;
const BRIDE = `${tag}F`;
const GROOM = `${tag}M`;
const OTHER = `${tag}X`;
const brideToken = token({ user_id: BRIDE, role: 'user', loginFrom: 'FontendApplication' });
const otherToken = token({ user_id: OTHER, role: 'user', loginFrom: 'FontendApplication' });
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const call = async (url, body, t = adminToken) => {
  const r = request(app).post(url);
  if (t) r.set('Authorization', `Bearer ${t}`);
  const res = await r.send(body);
  return { status: res.status, body: res.body && res.body.ct ? cryptoJsAes.decrypt(res.body) : res.body };
};
const one = async (sql, p) => (await db.query(sql, p))[0];
const storyOf = (login) => one('SELECT *, CAST(status AS UNSIGNED) AS st FROM success_story_by_user WHERE login_id = ? ORDER BY id DESC LIMIT 1', [login]);
const ids = [];

async function addMember(id, name, gender) {
  await db.query("INSERT INTO user_info (user_id, user_full_name, user_gender, user_email) VALUES (?, ?, ?, ?)", [id, name, gender, `${id.toLowerCase()}@example.test`]);
  await db.query("INSERT INTO auth_user (auth_ID, auth_email, account_status) VALUES (?, ?, 'active')", [id, `${id.toLowerCase()}@example.test`]);
}

const form = (extra = {}) => ({
  id: '',
  login_name: `${tag} Bride`,
  partner_name: `${tag} Groom`,
  ring_exchange_date: '2025-01-10',
  marriage_date: '2025-02-14',
  how_we_met: '',
  the_proposal: '',
  our_edding_day: 'A lovely <b>day</b>',
  life_after_marriage: 'We met here <script>alert(1)</script>and married.',
  wedding_photo: PNG,
  dta: GROOM,
  ...extra,
});

beforeAll(async () => {
  resetColumnsCache();
  await addMember(BRIDE, `${tag} Bride`, 'Female');
  await addMember(GROOM, `${tag} Groom`, 'Male');
  await addMember(OTHER, `${tag} Other`, 'Male');
});

afterAll(async () => {
  await db.query('DELETE FROM success_story_by_user WHERE login_name LIKE ? OR login_id LIKE ?', [`${tag}%`, `${tag}%`]);
  for (const id of [BRIDE, GROOM, OTHER]) {
    await db.query('DELETE FROM user_info WHERE user_id = ?', [id]);
    await db.query('DELETE FROM auth_user WHERE auth_ID = ?', [id]);
  }
  await db.query('DELETE FROM admin_activity_log WHERE admin_user_id = ?', [ADMIN]);
  await db.close();
  fs.rmSync(config.uploads.path, { recursive: true, force: true });
});

describe('authorization', () => {
  test.each(['/admin/successStories', '/admin/successStories/detail', '/admin/successStories/review', '/admin/successStories/save', '/admin/successStories/delete'])(
    '%s needs an admin',
    async (url) => {
      expect((await call(url, {}, null)).status).toBe(401);
      expect((await call(url, {}, brideToken)).status).toBe(403);
    }
  );

  test('members cannot change stories through the generic endpoints', async () => {
    const r = await call('/update', { table: 'success_story_by_user', data: { status: 1 }, whereConditions: { id: 1 } }, brideToken);
    expect(r.body.success).not.toBe(true);
  });
});

describe('member submission', () => {
  test('needs a sign-in', async () => {
    const r = await call('/successStory', form(), null);
    expect(r.status).toBe(401);
  });

  test('refuses a bad photo, a future date and an unknown partner', async () => {
    expect((await call('/successStory', form({ wedding_photo: 'data:image/png;base64,AAAA' }), brideToken)).body.message).toMatch(/photo/i);
    expect((await call('/successStory', form({ wedding_photo: 'data:application/pdf;base64,JVBERi0=' }), brideToken)).body.message).toMatch(/JPG, PNG or WebP/);
    expect((await call('/successStory', form({ marriage_date: '2999-01-01' }), brideToken)).body.success).toBe(false);
    expect((await call('/successStory', form({ dta: 'NOPE-404' }), brideToken)).body.message).toMatch(/No member/);
    expect(await storyOf(BRIDE)).toBeUndefined();
  });

  test('saves submitter and partner from the token / form, strips HTML, unpublished, once', async () => {
    const r = await call('/successStory', form({ login_id: OTHER }), brideToken);
    expect(r.body.success).toBe(true);
    const s = await storyOf(BRIDE);
    expect(s).toMatchObject({ login_id: BRIDE, partner_id: GROOM, st: 0, review_status: null });
    expect(s.our_wedding_day).toBe('A lovely day');
    expect(s.life_after_marriage).toBe('We met here alert(1)and married.');
    expect(s.created_At).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(fs.existsSync(`${config.uploads.path}/successstory/${s.wedding_photo}`)).toBe(true);
    const again = await call('/successStory', form(), brideToken);
    expect(again.body.success).toBe(false);
    expect(again.body.message).toMatch(/already waiting/);
  });
});

describe('admin page', () => {
  let story;
  beforeAll(async () => {
    story = await storyOf(BRIDE);
    ids.push(story.id);
  });

  test('list: bride / groom, counts and filters', async () => {
    const r = await call('/admin/successStories', { search: tag });
    expect(r.body.success).toBe(true);
    expect(r.body.total).toBe(1);
    expect(r.body.features).toEqual({ reject: true, partnerId: true, separatePublish: true });
    const row = r.body.data[0];
    expect(row).toMatchObject({ id: story.id, approval_status: 'pending', published: false, marriage_date: '2025-02-14' });
    expect(row.bride).toMatchObject({ id: BRIDE, gender: 'Female', exists: true });
    expect(row.groom).toMatchObject({ id: GROOM, name: `${tag} Groom` });
    expect(row.preview).toMatch(/^We met here/);
    const all = await one('SELECT COUNT(*) AS n FROM success_story_by_user');
    expect(r.body.summary.total).toBe(Number(all.n));
    expect((await call('/admin/successStories', { search: GROOM })).body.total).toBe(1);
    expect((await call('/admin/successStories', { search: tag, status: 'approved' })).body.total).toBe(0);
    const today = new Date().toISOString().slice(0, 10);
    expect((await call('/admin/successStories', { search: tag, from: today, to: today })).body.total).toBe(1);
    expect((await call('/admin/successStories', { search: tag, from: '2000-01-01', to: '2000-01-02' })).body.total).toBe(0);
    expect((await call('/admin/successStories', { search: "x' OR 1=1 --", sort: 'nope', dir: 'up', limit: 9999 })).body.total).toBe(0);
  });

  test('detail has the full text', async () => {
    const r = await call('/admin/successStories/detail', { storyId: story.id });
    expect(r.body.success).toBe(true);
    expect(r.body.story.our_wedding_day).toBe('A lovely day');
    expect((await call('/admin/successStories/detail', { storyId: 999999999 })).body.success).toBe(false);
  });

  test('pending story is hidden from the public read, even when asked for', async () => {
    const r = await call('/unsecuredFatchquary', { table: 'success_story_by_user', projection: ['*'], whereConditions: { status: 0 } }, null);
    expect(r.body.data.find((s) => s.id === story.id)).toBeUndefined();
    expect(r.body.data.every((s) => s.status === 1 || s.status?.data?.[0] === 1 || String(s.status) === '1' || s.status === true)).toBe(true);
    expect(Object.keys(r.body.data[0] || {})).not.toContain('login_id');
    const raw = await call('/dynaquayunsequary', { query: 'SELECT * FROM success_story_by_user' }, null);
    expect(raw.body.success).not.toBe(true);
  });

  test('reject needs a reason, then refuses approve / reject again', async () => {
    expect((await call('/admin/successStories/review', { storyId: story.id, action: 'reject', reason: 'no' })).body.success).toBe(false);
    const r = await call('/admin/successStories/review', { storyId: story.id, action: 'reject', reason: 'Photo is not of the couple' });
    expect(r.body.success).toBe(true);
    const s = await storyOf(BRIDE);
    expect(s).toMatchObject({ st: 0, review_status: 'rejected', review_note: 'Photo is not of the couple', reviewed_by: ADMIN });
    expect((await call('/admin/successStories/review', { storyId: story.id, action: 'reject', reason: 'again again' })).body.message).toMatch(/already been rejected/);
    expect((await call('/admin/successStories/review', { storyId: story.id, action: 'publish' })).body.message).toMatch(/Approve it first/);
    // a rejected story no longer blocks a new submission
    expect((await call('/successStory', form({ life_after_marriage: 'Second try' }), brideToken)).body.success).toBe(true);
    const second = await storyOf(BRIDE);
    ids.push(second.id);
    story = second;
  });

  test('approve publishes once; unpublish / publish; public read follows', async () => {
    const a = await call('/admin/successStories/review', { storyId: story.id, action: 'approve' });
    expect(a.body.success).toBe(true);
    expect(await storyOf(BRIDE)).toMatchObject({ st: 1, review_status: 'approved', reviewed_by: ADMIN });
    expect((await call('/admin/successStories/review', { storyId: story.id, action: 'approve' })).body.message).toMatch(/already approved/);
    const pub = async () => (await call('/unsecuredFatchquary', { table: 'success_story_by_user', projection: ['id'], whereConditions: { status: 1 } }, null)).body.data.some((s) => s.id === story.id);
    expect(await pub()).toBe(true);

    expect((await call('/admin/successStories/review', { storyId: story.id, action: 'unpublish' })).body.success).toBe(true);
    expect(await pub()).toBe(false);
    const list = await call('/admin/successStories', { search: tag, status: 'unpublished' });
    expect(list.body.data.map((x) => x.id)).toEqual([story.id]);
    expect((await call('/admin/successStories/review', { storyId: story.id, action: 'unpublish' })).body.success).toBe(false);
    expect((await call('/admin/successStories/review', { storyId: story.id, action: 'publish' })).body.success).toBe(true);
    expect(await pub()).toBe(true);
  });

  test('two approvals at once: exactly one succeeds', async () => {
    const r = await db.query("INSERT INTO success_story_by_user (login_name, partner_name, marriage_date, life_after_marriage, status) VALUES (?, 'x', '2025-01-01', 'race', 0)", [`${tag} Race`]);
    const [x, y] = await Promise.all([
      call('/admin/successStories/review', { storyId: r.insertId, action: 'approve' }),
      call('/admin/successStories/review', { storyId: r.insertId, action: 'approve' }),
    ]);
    expect([x.body.success, y.body.success].filter(Boolean)).toHaveLength(1);
  });

  test('edit keeps photo and status, validates fields; add and delete', async () => {
    const before = await storyOf(BRIDE);
    const bad = await call('/admin/successStories/save', { id: story.id, login_name: '', partner_name: 'x', marriage_date: '2025-02-14', life_after_marriage: 'x' });
    expect(bad.body.success).toBe(false);
    const ringAfter = await call('/admin/successStories/save', { id: story.id, login_name: 'a', partner_name: 'b', marriage_date: '2025-02-14', ring_exchange_date: '2025-03-01', life_after_marriage: 'x' });
    expect(ringAfter.body.message).toMatch(/ring exchange/);
    const r = await call('/admin/successStories/save', {
      id: story.id, login_name: `${tag} Bride`, partner_name: `${tag} Groom`, login_id: BRIDE, partner_id: GROOM,
      marriage_date: '2025-02-15', life_after_marriage: 'Edited <i>story</i>', wedding_photo: '',
    });
    expect(r.body.success).toBe(true);
    const after = await storyOf(BRIDE);
    expect(after).toMatchObject({ wedding_photo: before.wedding_photo, st: 1, review_status: 'approved', life_after_marriage: 'Edited story' });
    expect((await call('/admin/successStories/save', { id: story.id, login_name: 'a', partner_name: 'b', marriage_date: '2025-02-14', life_after_marriage: 'x', partner_id: 'NOPE-404' })).body.message).toMatch(/No member/);

    const add = await call('/admin/successStories/save', { login_name: `${tag} Added`, partner_name: 'Partner', marriage_date: '2024-12-01', life_after_marriage: 'Added by admin', wedding_photo: PNG });
    expect(add.body.success).toBe(true);
    const added = await one('SELECT CAST(status AS UNSIGNED) AS st, review_status FROM success_story_by_user WHERE id = ?', [add.body.id]);
    expect(added).toEqual({ st: 0, review_status: null });
    expect((await call('/admin/successStories/save', { login_name: 'a', partner_name: 'b', marriage_date: '2024-12-01', life_after_marriage: 'x' })).body.message).toMatch(/photo/);

    const del = await call('/admin/successStories/delete', { storyId: add.body.id });
    expect(del.body.success).toBe(true);
    expect(await db.query('SELECT 1 FROM success_story_by_user WHERE id = ?', [add.body.id])).toHaveLength(0);
    expect((await call('/admin/successStories/delete', { storyId: add.body.id })).body.success).toBe(false);

    const h = await call('/admin/successStories/detail', { storyId: story.id });
    expect(h.body.history.map((x) => x.action_type)).toEqual(expect.arrayContaining(['Approve Story', 'Unpublish Story', 'Publish Story', 'Edit Story']));
  });

  test('other members cannot submit for someone else', async () => {
    const r = await call('/successStory', form({ login_id: BRIDE, dta: GROOM, login_name: `${tag} Other` }), otherToken);
    expect(r.body.success).toBe(true);
    expect((await storyOf(OTHER)).login_id).toBe(OTHER);
  });
});
