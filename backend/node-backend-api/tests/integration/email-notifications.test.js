'use strict';

/**
 * Member notification e-mails, against the TEST database in log mode (nothing is sent).
 * Like, message and view go through the same encrypted /save and /update calls the website makes.
 */
const request = require('supertest');
const config = require('../../src/config/environment');
const db = require('../../src/config/database');
const mail = require('../../src/services/mailService');
const notifications = require('../../src/services/emailNotificationService');
const queue = require('../../src/services/emailQueueService');
const cryptoJsAes = require('../../src/utils/cryptoJsAes');
const { renderEmail } = require('../../src/templates/email/base.template');
const { createApp } = require('../../src/app');

const app = createApp();
const tag = `n${Date.now().toString(36)}`;
const phoneBase = Number(String(Date.now()).slice(-8));
const people = {};
const room = `${tag}_room`;

const post = (url, token) => {
  const r = request(app).post(url).set('Content-Type', 'application/json');
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};
const sealed = (url, who, body) => post(url, who.token).send(cryptoJsAes.encrypt(body));
const settle = () => new Promise((r) => setTimeout(r, 150)); // queueing runs after the response
const logs = (type) => db.query('SELECT * FROM email_notification_logs WHERE notification_type = ? AND (recipient_user_id IN (?, ?, ?)) ORDER BY id', [
  type, people.a.id, people.b.id, people.c.id,
]);
const last = () => mail.sentLog[mail.sentLog.length - 1];
async function flush() {
  await settle();
  const before = mail.sentLog.length;
  await notifications.processQueue();
  return mail.sentLog.length - before;
}

async function register(key, n) {
  const email = `${tag}${key}@example.test`;
  const phone = `9${String(phoneBase + n).padStart(9, '0')}`;
  const r = await post('/addUserDataFirstApi').send({
    profiletype: 'myself', email, phone, password: 'Start#123', gender: 'Male', fname: `First${key}`, lname: `<b>${tag}</b>`, dob: '1990-01-02',
    user_religion: 'Hindu', user_caste: 'Patara', user_mother_toungh: 'Odia', user_marital_status: 'Single',
  });
  const token = (await post('/auth').send({ userID: email, password: 'Start#123', login_date_time: '' })).body.token;
  people[key] = { id: r.body.profileID, email, phone, token };
}

beforeAll(async () => {
  await db.query("UPDATE email_notification_logs SET status = 'skipped' WHERE status IN ('pending', 'processing')");
  await register('a', 1);
  await register('b', 2);
  await register('c', 3);
});

afterAll(async () => {
  const ids = Object.values(people).map((p) => p.id);
  for (const [t, ...cols] of [['auth_user', 'auth_ID'], ['user_info', 'user_id'], ['user_religion', 'user_ID'], ['password_resets', 'profile_id'],
    ['email_notification_logs', 'recipient_user_id'], ['user_like', 'liked_by_profile_id'], ['chat_messages', 'sender_id'],
    ['chat_connection_details', 'requested_by'], ['user_activities_for_view_profile', 'profile_view_by_profile_id'],
    ['user_activities', 'user_id'], ['user_plan_deatils', 'user_id'], ['user_activities_for_profile_privacy', 'request_by_profile_id'],
    ['edited_plan_details', 'user_id'], ['notification', 'notify_by_id']]) {
    // eslint-disable-next-line no-await-in-loop
    for (const id of ids) await db.query(`DELETE FROM ${t} WHERE ${cols[0]} = ?`, [id]);
  }
  await db.close();
});

describe('registration', () => {
  test('one welcome mail per member, with the profile id and without the password', async () => {
    expect(await flush()).toBe(3);
    const m = mail.sentLog.find((x) => x.to.address === people.a.email);
    expect(m.subject).toBe('Welcome to Patarabibaha – Registration Successful');
    for (const part of [m.html, m.text]) {
      expect(part).toContain(people.a.id);
      expect(part).toContain('/v1/setup/profile');
      expect(part).not.toContain('Start#123');
    }
    expect(m.html).not.toContain('<b>'); // the name is escaped
    expect(m.html).toContain('&lt;b&gt;');
    await notifications.sendRegistrationEmail(people.a.id);
    expect(await flush()).toBe(0);
  });

  test('a failed registration sends nothing', async () => {
    const r = await post('/addUserDataFirstApi').send({ profiletype: 'myself', email: people.a.email, phone: '1', password: 'x', gender: 'Male' });
    expect(r.body.success).toBe(false);
    expect(await flush()).toBe(0);
  });
});

describe('forgot password', () => {
  const ask = (userID) => post('/generate_reset_password').send({ userID, application_url: 'https://evil.example/' });
  const check = (token) => request(app).get('/reset_password_token_validator').set('Authorization', `Bearer ${token}`);
  const reset = (token, password, again = password) => post('/reset_password', token).send({ password, confrim_password: again });
  const tokenIn = (m) => m.text.match(/\/auth\/reset_link\/([\w-]+)/)[1];
  const allowAnother = () => db.query("UPDATE email_notification_logs SET created_at = created_at - INTERVAL 2 HOUR WHERE notification_type = 'forgot_password'");
  let token;

  test('known and unknown accounts get the same answer', async () => {
    const known = await ask(people.a.phone); // mobile number, as the page promises
    const unknown = await ask('nobody@nowhere.test');
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    expect(await flush()).toBe(1);
    expect(last()).toMatchObject({ subject: 'Reset Your Patarabibaha Password', to: { address: people.a.email } });
    expect(last().html).toContain('expire after 15 minutes');
    expect(last().html).not.toContain('evil.example');
    expect(last().html).toContain(`${config.frontendUrl}/auth/reset_link/`);
    token = tokenIn(last());
  });

  test('only a hash of the token is stored', async () => {
    const rows = await db.query('SELECT token FROM password_resets WHERE profile_id = ? AND isTokenActive = 1', [people.a.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].token).toMatch(/^[0-9a-f]{64}$/);
    expect((await check(rows[0].token)).status).toBe(401); // the stored value is useless as a token
    expect(JSON.stringify(await logs('forgot_password'))).not.toContain(token);
  });

  test('repeated requests are throttled per account', async () => {
    await Promise.all([ask(people.a.email), ask(people.a.email), ask(people.a.id)]);
    expect(await flush()).toBe(0);
    expect((await check(token)).status).toBe(200);
  });

  test('works once, also for simultaneous requests', async () => {
    expect((await reset(token, 'A#12', 'B#12')).body.message).toBe('Enter Password Mismatch');
    expect((await reset(token, '')).status).toBe(404);
    expect((await reset(token, { x: 1 })).status).toBe(404);
    const tries = await Promise.all([reset(token, 'Reset#456'), reset(token, 'Reset#456'), reset(token, 'Reset#456')]);
    expect(tries.filter((r) => r.body.success)).toHaveLength(1);
    expect((await check(token)).status).toBe(401);
    expect((await reset(token, 'Again#12')).status).toBe(404);
    expect((await post('/auth').send({ userID: people.a.email, password: 'Reset#456', login_date_time: '' })).body.success).toBe(true);
    expect((await post('/auth').send({ userID: people.a.email, password: 'Start#123', login_date_time: '' })).body.success).toBe(false);
  });

  test('a new link ends the old one, and links expire', async () => {
    await allowAnother();
    await ask(people.a.email);
    expect(await flush()).toBe(1);
    const first = tokenIn(last());
    await allowAnother();
    await ask(people.a.email);
    expect(await flush()).toBe(1);
    const second = tokenIn(last());
    expect((await check(first)).status).toBe(401);
    expect((await check(second)).status).toBe(200);
    const old = new Date(Date.now() - 16 * 60000).toISOString().slice(0, 19).replace('T', ' ');
    await db.query('UPDATE password_resets SET created_at = ? WHERE profile_id = ? AND isTokenActive = 1', [old, people.a.id]);
    expect((await check(second)).status).toBe(401);
    expect((await reset(second, 'Later#12')).status).toBe(404);
  });

  test('a login token is not a reset token', async () => {
    expect((await reset(people.a.token, 'Hack#123')).status).toBe(404);
    expect((await check(people.a.token)).status).toBe(401);
  });
});

describe('activity e-mails', () => {
  const like = (from, to, isLiked = 1) => sealed('/save', from, {
    table: 'user_like', data: { liked_by_profile_id: from.id, liked_profile: to.id, isLiked, created_At: new Date().toISOString() },
  });
  // Messages and profile views go through the membership endpoints (plan check + balance + row).
  const message = (from, to, text = 'secret words') => post('/membership/sendMessage', from.token).send({ chat_room_id: room, message_content: text });
  const viewData = (from, to) => ({
    profile_view_by_profile_id: from.id, profile_view_by_name: 'Visitor Name', viewed_profile_id: to.id, viewed_profile_name: 'x', created_At: new Date().toISOString(),
  });
  const view = (from, to) => post('/membership/profileView', from.token).send({ viewid: to.id });
  const givePlan = async (who) => {
    const [free] = await db.query("SELECT membership_plan_id FROM membership_plan WHERE membership_plan_default = 1 LIMIT 1");
    await db.query("DELETE FROM user_plan_deatils WHERE user_id = ?", [who.id]);
    await db.query("INSERT INTO user_plan_deatils (user_id, user_plan_type, user_plan_id, plan_ending_date) VALUES (?, 'Free', ?, '2099-01-01 00:00:00')", [who.id, free.membership_plan_id]);
    await db.query(
      `INSERT INTO edited_plan_details (user_id, profile_viwe, photoviwe, sendmessage, chating) VALUES (?, 100, 100, 100, 100)
        ON DUPLICATE KEY UPDATE profile_viwe = 100, photoviwe = 100, sendmessage = 100, chating = 100`,
      [who.id]
    );
  };
  const block = (who, list) => db.query('REPLACE INTO user_activities (user_id, user_block_list) VALUES (?, ?)', [who.id, list]);
  const noPrivateData = (m, sender) => {
    for (const secret of [sender.email, sender.phone, 'Firsta', 'secret words', 'Visitor Name']) expect(m.html + m.text).not.toContain(secret);
  };

  test('members awaiting approval cause and receive none', async () => {
    expect((await like(people.b, people.c)).body.success).toBe(true);
    expect(await flush()).toBe(0);
    await db.query('DELETE FROM user_like WHERE liked_by_profile_id = ?', [people.b.id]);
    await db.query("UPDATE user_info SET user_status = 'Approved' WHERE user_id IN (?, ?, ?)", [people.a.id, people.b.id, people.c.id]);
  });

  test('like: one mail, ever, also for simultaneous likes', async () => {
    const r = await Promise.all([like(people.a, people.b), like(people.a, people.b), like(people.a, people.b)]);
    expect(r.every((x) => x.body.message === 'Save Successful')).toBe(true);
    expect(await flush()).toBe(1);
    expect(last()).toMatchObject({ subject: 'Someone Liked Your Profile – Patarabibaha', to: { address: people.b.email } });
    expect(last().html).toContain(people.a.id);
    noPrivateData(last(), people.a);
    const [row] = await db.query('SELECT id FROM user_like WHERE liked_by_profile_id = ? LIMIT 1', [people.a.id]);
    await sealed('/update', people.a, { table: 'user_like', data: { isLiked: 0 }, whereConditions: { id: row.id } });
    await sealed('/update', people.a, { table: 'user_like', data: { isLiked: 1 }, whereConditions: { id: row.id } });
    expect(await flush()).toBe(0);
    expect(await logs('profile_like')).toHaveLength(1);
  });

  test('an unlike sends nothing, a like withdrawn before sending is skipped', async () => {
    await like(people.b, people.a, 0);
    expect(await flush()).toBe(0);
    await like(people.b, people.a, 1);
    await settle();
    await db.query('UPDATE user_like SET isLiked = 0 WHERE liked_by_profile_id = ?', [people.b.id]);
    expect(await flush()).toBe(0);
    expect((await logs('profile_like')).pop()).toMatchObject({ status: 'skipped', error_message: 'event-not-eligible' });
  });

  test('nobody can cause mail in the name of another member', async () => {
    await sealed('/save', people.c, { table: 'user_like', data: { liked_by_profile_id: people.b.id, liked_profile: people.c.id, isLiked: 1, created_At: 'x' } });
    expect(await flush()).toBe(0);
  });

  test('message: needs a conversation, throttled, without the text', async () => {
    await givePlan(people.a);
    await givePlan(people.b);
    await message(people.a, people.b);
    expect(await flush()).toBe(0); // no conversation
    await db.query('INSERT INTO chat_connection_details (requested_by, requested_to, connection_id, created_At) VALUES (?, ?, ?, ?)', [people.a.id, people.b.id, room, 'x']);
    await Promise.all([message(people.a, people.b), message(people.a, people.b), message(people.a, people.b)]);
    expect(await flush()).toBe(1);
    expect(last()).toMatchObject({ subject: 'You Have a New Message – Patarabibaha', to: { address: people.b.email } });
    expect(last().html).toContain(people.a.id);
    noPrivateData(last(), people.a);
    await message(people.b, people.a); // the other direction has its own interval
    expect(await flush()).toBe(1);
    await db.query("UPDATE email_notification_logs SET created_at = created_at - INTERVAL 16 MINUTE WHERE notification_type = 'new_message'");
    await message(people.a, people.b);
    expect(await flush()).toBe(1);
  });

  test('message: blocked chats and blocked members stay silent', async () => {
    await db.query("DELETE FROM email_notification_logs WHERE notification_type = 'new_message'");
    await db.query('UPDATE chat_connection_details SET block_status = 1 WHERE connection_id = ?', [room]);
    await message(people.a, people.b);
    expect(await flush()).toBe(0);
    await db.query('UPDATE chat_connection_details SET block_status = 0 WHERE connection_id = ?', [room]);
    await block(people.b, `XX1,${people.a.id}`);
    await message(people.a, people.b);
    expect(await flush()).toBe(0);
    await block(people.b, '');
  });

  test('view: needs a plan for the first visit, then once per 24 hours', async () => {
    await db.query('DELETE FROM user_plan_deatils WHERE user_id = ?', [people.a.id]);
    await view(people.a, people.b);
    expect(await flush()).toBe(0); // no membership
    await db.query('DELETE FROM user_activities_for_view_profile WHERE profile_view_by_profile_id = ?', [people.a.id]);
    await givePlan(people.a);
    await view(people.a, people.b);
    expect(await flush()).toBe(1);
    expect(last()).toMatchObject({ subject: 'Someone Viewed Your Profile – Patarabibaha', to: { address: people.b.email } });
    noPrivateData(last(), people.a);
    const refresh = () => view(people.a, people.b); // a second visit updates the same row
    await refresh();
    expect(await flush()).toBe(0);
    await db.query("UPDATE email_notification_logs SET created_at = created_at - INTERVAL 25 HOUR WHERE notification_type = 'profile_view'");
    await new Promise((r) => setTimeout(r, 5));
    await refresh();
    expect(await flush()).toBe(1);
  });

  test('view: own profile and private profiles stay silent', async () => {
    await view(people.a, people.a);
    expect(await flush()).toBe(0);
    await db.query("UPDATE user_info SET user_privacy = 'private' WHERE user_id = ?", [people.c.id]);
    await view(people.a, people.c);
    expect(await flush()).toBe(0);
    await db.query(
      `INSERT INTO user_activities_for_profile_privacy (request_by_profile_id, request_by_name, requested_by_profile_img, created_At,
        requested_to_profile_id, requested_to_profile_name, requested_to_profile_img, acceptance_status) VALUES (?, '', '', '', ?, '', '', 'Allow')`,
      [people.a.id, people.c.id]
    );
    await view(people.a, people.c);
    expect(await flush()).toBe(1);
  });
});

describe('delivery', () => {
  const add = () => queue.enqueue({ type: 'registration', recipientId: people.a.id, limits: [] });
  const row = async (id) => (await db.query('SELECT * FROM email_notification_logs WHERE id = ?', [id]))[0];

  test('two workers never claim the same row', async () => {
    const id = await add();
    const claims = await Promise.all([queue.claim(id), queue.claim(id), queue.claim(id)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    await queue.markSkipped(id, 'test');
  });

  test('a temporary failure is retried later, then given up', async () => {
    const id = await add();
    const from = config.mail.enabled;
    const spy = jest.spyOn(mail, 'sendEmail').mockRejectedValue(Object.assign(new Error('timeout to x@example.test'), { code: 'ETIMEDOUT' }));
    try {
      for (let n = 1; n <= config.mail.maxAttempts; n += 1) {
        await notifications.processQueue();
        const r = await row(id);
        expect(r).toMatchObject({ attempt_count: n, status: n < config.mail.maxAttempts ? 'pending' : 'failed', error_message: 'ETIMEDOUT' });
        await notifications.processQueue(); // not due yet
        expect((await row(id)).attempt_count).toBe(n);
        await db.query('UPDATE email_notification_logs SET next_attempt_at = NOW() WHERE id = ?', [id]);
      }
    } finally {
      spy.mockRestore();
      expect(config.mail.enabled).toBe(from);
    }
  });

  test('permanent and temporary SMTP answers', () => {
    const { isPermanent } = notifications._internal;
    expect(isPermanent({ code: 'EENVELOPE', responseCode: 550, response: '550 No such user' })).toBe(true);
    expect(isPermanent({ code: 'EMESSAGE', responseCode: 550, response: '550 5.7.0 Too many emails per second' })).toBe(false);
    expect(isPermanent({ code: 'EAUTH', responseCode: 535 })).toBe(false);
    expect(isPermanent({ code: 'ECONNREFUSED' })).toBe(false);
  });

  test('test mode replaces every recipient and refuses to guess one', async () => {
    Object.assign(config.mail, { testMode: true, testRecipient: 'to@example.com' });
    try {
      await mail.send({ view: 'mail.custmail', data: {}, to: 'real.member@example.test', toName: 'USER', subject: 'old template' });
      expect(last().to.address).toBe('to@example.com');
      Object.assign(config.mail, { testRecipient: '', mailer: 'smtp' });
      await expect(mail.sendEmail({ to: 'real.member@example.test', subject: 'x', html: 'x' })).rejects.toMatchObject({ code: 'ENOTESTRCPT' });
    } finally {
      Object.assign(config.mail, { testMode: false, testRecipient: '', mailer: 'log' });
    }
  });

  test.each(['a@b.test, c@d.test', 'x@y.test\r\nBcc: z@y.test', 'Name <a@b.test>', 'nope', '', null])('invalid recipient %p is refused', async (to) => {
    await expect(mail.sendEmail({ to, subject: 'x', html: 'x' })).rejects.toMatchObject({ code: 'EBADADDRESS' });
  });

  test('a type that is switched off is not queued', async () => {
    config.mail.notifications.registration = false;
    expect(await notifications.sendRegistrationEmail(people.c.id)).toBeNull();
    config.mail.notifications.registration = true;
  });

  test('members cannot read the delivery log', async () => {
    const r = await sealed('/fetch', people.a, { table: 'email_notification_logs', projection: ['*'] });
    expect(JSON.parse(JSON.stringify(cryptoJsAes.decrypt(r.body)))).toMatchObject({ success: false, message: 'Unauthorized Access' });
  });

  test('the layout accepts web links only', () => {
    expect(() => renderEmail({ subject: 's', title: 't', preheader: '', name: 'n', before: [], button: { label: 'b', url: 'javascript:alert(1)' }, reason: '' })).toThrow();
  });
});
