'use strict';

/**
 * Copy of new registrations to the other site's API (memberSyncService). Runs against the TEST
 * database (needs database/migrations/20261220_member_sync_queue.sql) and a local stand-in for the
 * choicemarriage.com Lumen API that answers like userController@addUserDataFirstApi10 /
 * addUserDataSecondApi. Every row it adds is removed afterwards.
 */
const http = require('http');
const request = require('supertest');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const memberSync = require('../../src/services/memberSyncService');
const { createApp } = require('../../src/app');

const app = createApp();
const post = (p) => request(app).post(p);
const tag = Date.now().toString(36);
const created = [];
const saved = { ...config.memberSync };

/** Stand-in for the other site: members by e-mail, every request recorded. */
const remote = { members: new Map(), calls: [], down: false };
const lumen = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const body = JSON.parse(raw || '{}');
    remote.calls.push({ path: req.url, body });
    const reply = (status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    if (remote.down) return reply(503, { message: 'Service Unavailable' });
    if (req.url.endsWith('/addUserDataFirstApi10')) {
      if (!body.email || !body.phone || !body.password || !body.gender) return reply(200, { status: false, success: false, message: 'Please Fill All Data' });
      const dup = [...remote.members.values()].some((m) => m.email === body.email || m.phone === body.phone);
      if (dup) return reply(500, { message: 'Server Error' }); // Lumen: first(['user_id']) on a missing column
      remote.members.set(body.user_id, { ...body });
      return reply(200, { status: true, success: true, profileID: body.user_id, message: 'Congratulations! Your Registration Done' });
    }
    if (req.url.endsWith('/addUserDataSecondApi')) {
      const m = remote.members.get(body.profileID);
      if (!m || (m.fname === body.fname && m.lname === body.lname && m.dob === body.dob)) {
        return reply(200, { status: false, success: false, message: 'Data not Inserted Successfully !' });
      }
      Object.assign(m, { fname: body.fname, lname: body.lname, dob: body.dob });
      return reply(200, { status: true, success: true, message: 'Congratulation! your account setup done' });
    }
    return reply(404, { message: 'Not Found' });
  });
});

const queueRow = async (id) => (await db.query('SELECT * FROM member_sync_queue WHERE user_id = ?', [id]))[0];

async function registerMember(n, extra = {}) {
  const email = `sync${tag}${n}@example.com`;
  const phone = `7${String(Date.now()).slice(-8)}${n}`;
  const r = await post('/addUserDataFirstApi').send({
    profiletype: 'myself', email, phone, password: 'Sync#123', gender: 'Female', fname: 'Sync', lname: `${tag}${n}`,
    dob: '1996-03-04', user_religion: 'Hindu', user_caste: 'Patara', user_subcaste: 'Sub', user_mother_toungh: 'Odia',
    user_marital_status: 'Single', ccode: '91', wccode: '91', wno: '9000000000', userchild: 2, ...extra,
  });
  expect(r.body.success).toBe(true);
  created.push(r.body.profileID);
  return { id: r.body.profileID, email, phone };
}

beforeAll(async () => {
  await new Promise((resolve) => lumen.listen(0, '127.0.0.1', resolve));
  Object.assign(config.memberSync, { enabled: true, apiUrl: `http://127.0.0.1:${lumen.address().port}/backend-api/public/`, maxAttempts: 2, timeoutSeconds: 5, source: 'https://gopalabibaha.choicemarriage.com/' });
});

afterAll(async () => {
  await memberSync.stop();
  Object.assign(config.memberSync, saved);
  if (created.length) {
    for (const [t, c] of [['auth_user', 'auth_ID'], ['user_info', 'user_id'], ['user_religion', 'user_ID'], ['member_sync_queue', 'user_id']]) {
      await db.query(`DELETE FROM ${t} WHERE ${c} IN (?)`, [created]);
    }
  }
  await new Promise((resolve) => lumen.close(resolve));
});

describe('member sync to the other site', () => {
  test('the source website fits data_come_from (45 characters)', () => {
    expect(memberSync.sourceSite()).toBe('https://gopalabibaha.choicemarriage.com');
    config.memberSync.source = 'https://a-very-long-subdomain-name.example-matrimony-site.com/path';
    expect(memberSync.sourceSite()).toBe('a-very-long-subdomain-name.example-matrimony-site.com'.slice(0, 45));
    config.memberSync.source = 'https://gopalabibaha.choicemarriage.com/';
  });

  test('a new registration is sent to addUserDataFirstApi10 with our profile ID and all registration fields', async () => {
    const m = await registerMember(1);
    expect(await queueRow(m.id)).toMatchObject({ status: 'pending', action: 'create' });
    await memberSync.processQueue();
    expect((await queueRow(m.id)).status).toBe('done');

    const call = remote.calls.find((c) => c.body.user_id === m.id);
    expect(call.path).toBe('/backend-api/public/addUserDataFirstApi10');
    expect(call.body).toEqual({
      user_id: m.id, profiletype: 'myself', email: m.email, phone: m.phone, password: 'Sync#123', gender: 'Female',
      fname: 'Sync', lname: `${tag}1`, dob: '1996-03-04', user_mother_toungh: 'Odia', user_marital_status: 'Single',
      user_religion: 'Hindu', user_caste: 'Patara', user_subcaste: 'Sub', ccode: '91', wccode: '91', wno: '9000000000',
      weside: 'https://gopalabibaha.choicemarriage.com', userchild: '2',
    });
  });

  test('registration step 2 sends the changed name and date of birth to addUserDataSecondApi', async () => {
    const m = await registerMember(2);
    await memberSync.processQueue();
    const r = await post('/addUserDataSecondApi').send({ fname: 'Changed', lname: 'Name', dob: '1995-01-01', profileID: m.id });
    expect(r.body.success).toBe(true);
    expect(await queueRow(m.id)).toMatchObject({ status: 'pending', action: 'update' });
    await memberSync.processQueue();
    expect((await queueRow(m.id)).status).toBe('done');
    expect(remote.members.get(m.id)).toMatchObject({ fname: 'Changed', lname: 'Name', dob: '1995-01-01' });
    expect(remote.calls.filter((c) => c.body.user_id === m.id || c.body.profileID === m.id).map((c) => c.path.split('/').pop()))
      .toEqual(['addUserDataFirstApi10', 'addUserDataSecondApi']);
  });

  test('registration still works when the other site is down; the copy is retried, then marked failed', async () => {
    remote.down = true;
    const m = await registerMember(3);
    expect(m.id).toBeTruthy();
    await memberSync.processQueue();
    let q = await queueRow(m.id);
    expect(q).toMatchObject({ status: 'pending', attempts: 1 });
    expect(q.last_error).toMatch(/HTTP 503/);
    await db.query('UPDATE member_sync_queue SET next_attempt_at = CURRENT_TIMESTAMP WHERE user_id = ?', [m.id]);
    await memberSync.processQueue();
    q = await queueRow(m.id);
    expect(q).toMatchObject({ status: 'failed', attempts: 2 });
    remote.down = false;
  });

  test('once the other site is back, a pending member is sent at the next retry', async () => {
    remote.down = true;
    const m = await registerMember(4);
    await memberSync.processQueue();
    expect((await queueRow(m.id)).status).toBe('pending');
    remote.down = false;
    await db.query('UPDATE member_sync_queue SET next_attempt_at = CURRENT_TIMESTAMP WHERE user_id = ?', [m.id]);
    await memberSync.processQueue();
    expect((await queueRow(m.id)).status).toBe('done');
    expect(remote.members.has(m.id)).toBe(true);
  });

  test('nothing is queued or sent when MEMBER_SYNC_ENABLED is off', async () => {
    config.memberSync.enabled = false;
    const before = remote.calls.length;
    const m = await registerMember(5);
    expect(await queueRow(m.id)).toBeUndefined();
    config.memberSync.enabled = true;
    await memberSync.processQueue();
    expect(remote.calls.length).toBe(before);
  });
});
