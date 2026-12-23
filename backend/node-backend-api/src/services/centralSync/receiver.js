'use strict';

/**
 * Central side of the sync (CENTRAL_RECEIVER_ENABLED=true on the central platform only).
 * Works on any database handle with { query, transaction } (the central database).
 *
 * Website identity: the site_id header and its API key, checked against sync_site (key stored as
 * SHA-256). Domains, Origin headers or ids in the body are never used to identify the website.
 *
 * Member identity: (site_id, source member id) -> central member id in sync_member_map. Two websites
 * may use the same local id; each gets its own central profile. Profiles are never merged on
 * matching names, e-mails or phone numbers:
 *   - a new central profile is refused with "conflict" when its e-mail or phone is already used;
 *   - a profile copied earlier by the old registration sync is adopted only when it has the same id,
 *     was stored with one of the site's legacy_sources (data_come_from) and has the same e-mail or phone.
 *
 * Every event: idempotent (sync_inbox on site_id + event_id), version-checked per member and data
 * group (sync_member_state), applied in one transaction. Files arrive in the event (base64 +
 * SHA-256) and are stored in the central storage folders; ID proofs stay in the private folders.
 */
const crypto = require('crypto');
const storage = require('../fileStorageService');
const { EVENTS, PROFILE_FIELDS, RELIGION_FIELDS, EDUCATION_FIELDS, EDUCATION_MASTERS, SITE_ID } = require('./events');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MEMBER_ID = /^[A-Za-z0-9_@-]{1,45}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class Answer {
  constructor(result, message, extra = {}) {
    Object.assign(this, { result, message, ...extra });
  }
}

const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const text = (v, n = 255) => (v === null || v === undefined || v === '' ? null : String(v).slice(0, n));
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

// ------------------------------------------------------------------ columns of the central database

const columnCache = new WeakMap();
async function columns(h, table) {
  let byTable = columnCache.get(h);
  if (!byTable) columnCache.set(h, (byTable = new Map()));
  if (!byTable.has(table)) {
    const rows = await h.query('SELECT column_name AS c FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?', [table]);
    byTable.set(table, new Set(rows.map((r) => r.c || r.C || r.COLUMN_NAME)));
  }
  return byTable.get(table);
}

/** Only columns the central table has. */
async function only(h, table, data) {
  const cols = await columns(h, table);
  const out = {};
  for (const [k, v] of Object.entries(data || {})) if (cols.has(k)) out[k] = v;
  return out;
}

async function update(tx, table, where, data) {
  const row = await only(tx, table, data);
  const keys = Object.keys(row);
  if (!keys.length) return;
  const [col, val] = where;
  await tx.query(`UPDATE ${table} SET ${keys.map((k) => `\`${k}\` = ?`).join(', ')} WHERE \`${col}\` = ?`, [...keys.map((k) => row[k]), val]);
}

async function insert(tx, table, data) {
  const row = await only(tx, table, data);
  const keys = Object.keys(row);
  const r = await tx.query(`INSERT INTO ${table} (${keys.map((k) => `\`${k}\``).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, keys.map((k) => row[k]));
  return r.insertId;
}

// ------------------------------------------------------------------ authentication

/** @returns {Promise<object|Answer>} the site row, or an Answer with an HTTP status. */
async function authenticate(h, siteId, authorization) {
  const key = /^Bearer\s+(.+)$/i.exec(String(authorization || ''));
  if (!SITE_ID.test(String(siteId || '')) || !key) return new Answer('unauthorized', 'Missing or invalid site credentials.', { http: 401 });
  const rows = await h.query('SELECT * FROM sync_site WHERE site_id = ? LIMIT 1', [siteId]);
  const given = Buffer.from(sha256(key[1].trim()));
  const stored = Buffer.from(rows.length ? String(rows[0].key_hash) : sha256(crypto.randomUUID()));
  if (!rows.length || given.length !== stored.length || !crypto.timingSafeEqual(given, stored)) {
    return new Answer('unauthorized', 'Missing or invalid site credentials.', { http: 401 });
  }
  const site = rows[0];
  if (site.status !== 'active') return new Answer('refused', 'This website is disabled on the central platform.', { http: 403 });
  return site;
}

// ------------------------------------------------------------------ files

/** Validates and stores a file of an event. Returns the stored name. */
async function storeFile(folder, baseName, file) {
  if (!file || file.missing) throw new Answer('refused', `The file ${file && file.name ? file.name : ''} is missing on the website${file && file.tooLarge ? ' (too large)' : ''}.`.replace('  ', ' '));
  const ext = String(file.ext || '').toLowerCase();
  if (!storage.ALLOWED_EXT.has(ext) || typeof file.data !== 'string') throw new Answer('refused', 'Unsupported file.');
  const mime = ext === 'pdf' ? 'application/pdf' : `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  const parsed = storage.parseDataUri(`data:${mime};base64,${file.data}`);
  if (!parsed) throw new Answer('refused', 'The file content does not match its type.');
  const digest = crypto.createHash('sha256').update(parsed.buffer).digest('hex');
  if (file.sha256 && digest !== file.sha256) throw new Answer('refused', 'The file was damaged in transfer (checksum mismatch).');
  const name = `${baseName}.${ext === 'jpeg' ? 'jpg' : ext}`;
  if (!(await storage.writeFile(folder, name, parsed.buffer))) throw new Error('The file could not be stored on the central platform.');
  return { name, sha256: digest };
}

// ------------------------------------------------------------------ members

async function allocateId(tx, sourceId, siteId) {
  const free = async (id) =>
    MEMBER_ID.test(id) &&
    !(await tx.query('SELECT 1 FROM auth_user WHERE auth_ID = ? LIMIT 1', [id])).length &&
    !(await tx.query('SELECT 1 FROM user_info WHERE user_id = ? LIMIT 1', [id])).length &&
    !(await tx.query('SELECT 1 FROM sync_member_map WHERE central_member_id = ? LIMIT 1', [id])).length;
  // keep the website's profile id when it is free centrally (as the old registration copy did)
  if (await free(sourceId)) return sourceId;
  for (let i = 0; i < 20; i += 1) {
    const id = `CM${siteId.replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase()}${crypto.randomBytes(4).toString('hex').toUpperCase()}`.slice(0, 45);
    if (await free(id)) return id;
  }
  throw new Error('Could not allocate a central profile id.');
}

/** Who already uses this e-mail / phone centrally (other than `centralId`). */
async function usedBy(tx, { email, phone }, centralId = null) {
  const checks = [];
  if (email) checks.push(tx.query('SELECT auth_ID AS id FROM auth_user WHERE auth_email = ? AND auth_ID <> ? UNION SELECT user_id FROM user_info WHERE user_email = ? AND user_id <> ? LIMIT 1', [email, centralId || '', email, centralId || '']));
  if (phone) checks.push(tx.query('SELECT auth_ID AS id FROM auth_user WHERE auth_phone_no = ? AND auth_ID <> ? LIMIT 1', [phone, centralId || '']));
  for (const rows of await Promise.all(checks)) if (rows.length) return rows[0].id;
  return null;
}

async function adoptLegacy(tx, site, sourceId, data) {
  const sources = list(site.legacy_sources);
  if (!sources.length || !MEMBER_ID.test(sourceId)) return null;
  const rows = await tx.query(
    `SELECT u.user_id, a.auth_email, a.auth_phone_no FROM user_info u JOIN auth_user a ON a.auth_ID = u.user_id
      WHERE u.user_id = ? AND u.data_come_from IN (${sources.map(() => '?').join(', ')}) LIMIT 1`,
    [sourceId, ...sources]
  );
  if (!rows.length) return null;
  const acc = (data && data.account) || {};
  const same = (acc.email && rows[0].auth_email === acc.email) || (acc.phone && rows[0].auth_phone_no === acc.phone);
  if (!same) return null;
  const mapped = await tx.query('SELECT 1 FROM sync_member_map WHERE central_member_id = ? LIMIT 1', [sourceId]);
  return mapped.length ? null : sourceId;
}

async function createMember(tx, site, sourceId, data) {
  const acc = data.account || {};
  const c = data.contact || {};
  const email = text(acc.email || c.email, 45);
  const phone = text(acc.phone || c.phone, 45);
  if (!email || !EMAIL.test(email) || !phone || !acc.password_hash) throw new Answer('refused', 'The registration is incomplete (e-mail, phone and login are required).');
  const owner = await usedBy(tx, { email, phone });
  if (owner) throw new Answer('conflict', 'The e-mail or phone number already belongs to another central profile; profiles are not merged automatically.');
  const id = await allocateId(tx, sourceId, site.site_id);
  const p = data.profile || {};
  await insert(tx, 'auth_user', {
    auth_ID: id, auth_email: email, auth_phone_no: phone, auth_password: text(acc.password_hash, 45),
    auth_name: text(acc.name || `${p.user_fname || ''} ${p.user_lname || ''}`.trim(), 45), account_status: 'active',
  });
  await insert(tx, 'user_info', {
    ...p, user_id: id, user_email: email, user_phone_no: phone, user_gender: text(c.gender, 20), country_code: text(c.country_code, 10),
    user_whatsapp_no: text(c.whatsapp, 20), whats_app_c_code: text(c.whatsapp_code, 10), user_status: data.status === 'Approved' ? 'Approved' : 'Pending',
    data_come_from: site.site_id.slice(0, 45), user_creation_date_time: new Date().toISOString().slice(0, 19).replace('T', ' '),
  });
  if (data.religion && Object.keys(data.religion).length) await insert(tx, 'user_religion', { ...data.religion, user_ID: id });
  await upsertEducation(tx, id, data.education);
  return id;
}

// ------------------------------------------------------------------ event handlers (central member `cid`)

async function upsertReligion(tx, cid, religion) {
  if (!religion || !Object.keys(religion).length) return;
  const has = await tx.query('SELECT 1 FROM user_religion WHERE user_ID = ? LIMIT 1', [cid]);
  if (has.length) await update(tx, 'user_religion', ['user_ID', cid], religion);
  else await insert(tx, 'user_religion', { ...religion, user_ID: cid });
}

/**
 * Education & occupation: the section is written as sent (blank -> NULL; annual income 0 stays 0).
 * A value missing from the central master list (e.g. "Not Working", "NA") is added once, matched by
 * name without case or spaces, so the central dropdowns show it and no duplicate is created.
 */
async function upsertEducation(tx, cid, education) {
  if (!education || typeof education !== 'object') return;
  const cols = await columns(tx, 'user_education_occupations');
  if (!cols.size) return; // the central database has no such section
  const row = {};
  for (const f of EDUCATION_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(education, f)) continue;
    const v = education[f];
    if (f === 'user_anual_income') {
      if (v === null || v === undefined || v === '') row[f] = null;
      else if (Number.isFinite(Number(v)) && Number(v) >= 0) row[f] = Number(v);
      else throw new Answer('refused', 'Invalid annual income.');
    } else row[f] = v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim().slice(0, 100);
  }
  for (const [field, m] of Object.entries(EDUCATION_MASTERS)) {
    if (row[field]) await ensureMaster(tx, m.table, m.column, row[field]);
  }
  const has = await tx.query('SELECT 1 FROM user_education_occupations WHERE user_ID = ? LIMIT 1', [cid]);
  if (has.length) await update(tx, 'user_education_occupations', ['user_ID', cid], row);
  else await insert(tx, 'user_education_occupations', { ...row, user_ID: cid, completed: 1 });
}

async function ensureMaster(tx, table, column, value) {
  const cols = await columns(tx, table);
  if (!cols.has(column)) return;
  const found = await tx.query(`SELECT 1 FROM \`${table}\` WHERE LOWER(TRIM(\`${column}\`)) = LOWER(TRIM(?)) LIMIT 1`, [value]);
  if (found.length) return;
  await insert(tx, table, { [column]: value, status: 1, deleted: 1 });
}

async function recordMap(tx, site, kind, sourceId, centralId, file) {
  await tx.query(
    `INSERT INTO sync_record_map (site_id, kind, source_record_id, central_record_id, file_name, file_sha256) VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE central_record_id = VALUES(central_record_id), file_name = VALUES(file_name), file_sha256 = VALUES(file_sha256)`,
    [site.site_id, kind, String(sourceId), String(centralId), file ? file.name : null, file ? file.sha256 : null]
  );
}

const pickProfile = (p) => Object.fromEntries(Object.entries(p || {}).filter(([k]) => PROFILE_FIELDS.includes(k)));
const pickReligion = (r) => Object.fromEntries(Object.entries(r || {}).filter(([k]) => RELIGION_FIELDS.includes(k)));

const HANDLERS = {
  async MEMBER_REGISTERED(tx, site, cid, d) {
    await update(tx, 'user_info', ['user_id', cid], pickProfile(d.profile));
    await upsertReligion(tx, cid, pickReligion(d.religion));
    await upsertEducation(tx, cid, d.education);
    if (d.status === 'Approved') await tx.query("UPDATE user_info SET user_status = 'Approved' WHERE user_id = ?", [cid]);
  },
  async MEMBER_APPROVED(tx, site, cid, d) {
    await HANDLERS.MEMBER_REGISTERED(tx, site, cid, { ...d, status: 'Approved' });
  },
  async PROFILE_UPDATED(tx, site, cid, d) {
    await update(tx, 'user_info', ['user_id', cid], pickProfile(d.profile));
    await upsertReligion(tx, cid, pickReligion(d.religion));
    await upsertEducation(tx, cid, d.education);
  },
  async ACCOUNT_INFORMATION_UPDATED(tx, site, cid, d) {
    await HANDLERS.PROFILE_UPDATED(tx, site, cid, d);
  },
  async GENDER_UPDATED(tx, site, cid, d) {
    if (!['Male', 'Female'].includes(d.gender)) throw new Answer('refused', 'Invalid gender.');
    await tx.query('UPDATE user_info SET user_gender = ? WHERE user_id = ?', [d.gender, cid]);
  },
  async EMAIL_UPDATED(tx, site, cid, d) {
    const email = text(d.email, 45);
    if (!email || !EMAIL.test(email)) throw new Answer('refused', 'Invalid e-mail address.');
    if (await usedBy(tx, { email }, cid)) throw new Answer('conflict', 'This e-mail address belongs to another central profile.');
    await tx.query('UPDATE user_info SET user_email = ? WHERE user_id = ?', [email, cid]);
    await tx.query('UPDATE auth_user SET auth_email = ? WHERE auth_ID = ?', [email, cid]);
  },
  async MOBILE_UPDATED(tx, site, cid, d) {
    const phone = text(d.phone, 45);
    if (!phone || !/^\d{6,15}$/.test(phone)) throw new Answer('refused', 'Invalid mobile number.');
    if (await usedBy(tx, { phone }, cid)) throw new Answer('conflict', 'This mobile number belongs to another central profile.');
    await tx.query('UPDATE user_info SET user_phone_no = ?, country_code = COALESCE(?, country_code) WHERE user_id = ?', [phone, text(d.country_code, 10), cid]);
    await tx.query('UPDATE auth_user SET auth_phone_no = ? WHERE auth_ID = ?', [phone, cid]);
  },
  async WHATSAPP_UPDATED(tx, site, cid, d) {
    const no = text(d.whatsapp, 20);
    if (no && !/^\d{6,15}$/.test(no)) throw new Answer('refused', 'Invalid WhatsApp number.');
    // the login mobile is not touched
    await tx.query('UPDATE user_info SET user_whatsapp_no = ?, whats_app_c_code = COALESCE(?, whats_app_c_code) WHERE user_id = ?', [no, text(d.whatsapp_code, 10), cid]);
  },
  async PHOTO_APPROVED(tx, site, cid, d, ev) {
    const sourcePhoto = String(d.photo_id || ev.source.record_id || '');
    const mapped = (await tx.query("SELECT central_record_id, file_sha256, file_name FROM sync_record_map WHERE site_id = ? AND kind = 'photo' AND source_record_id = ? LIMIT 1", [site.site_id, sourcePhoto]))[0];
    let photoId = mapped ? mapped.central_record_id : null;
    const exists = photoId ? (await tx.query('SELECT id FROM user_profile_images WHERE id = ? AND user_ID = ? LIMIT 1', [photoId, cid])).length : 0;
    let name = mapped ? mapped.file_name : null;
    let sha = mapped ? mapped.file_sha256 : null;
    if (!exists || !d.file || d.file.sha256 !== sha) {
      const f = await storeFile('', `sync_${site.site_id}_${sourcePhoto}_${String(d.file && d.file.sha256 || '').slice(0, 8)}`, d.file);
      ({ name, sha256: sha } = f);
    }
    if (exists) {
      await tx.query("UPDATE user_profile_images SET user_profile_images = ?, user_feature_images = ?, status = 'approved', user_profile_images_for_approval = 1 WHERE id = ?", [name, name, photoId]);
    } else {
      photoId = await insert(tx, 'user_profile_images', { user_ID: cid, user_profile_images: name, user_feature_images: name, status: 'approved', completed: 1, user_profile_images_for_approval: 1, review_status: 'approved' });
    }
    if (d.is_profile) await tx.query('UPDATE user_info SET user_profile_image = ? WHERE user_id = ?', [name, cid]);
    await recordMap(tx, site, 'photo', sourcePhoto, photoId, { name, sha256: sha });
  },
  async ID_PROOF_APPROVED(tx, site, cid, d) {
    await documentApproved(tx, site, cid, d, 'use_id_upload', 'idproof');
  },
  async HOROSCOPE_APPROVED(tx, site, cid, d) {
    await documentApproved(tx, site, cid, d, 'use_horoscope_upload', 'horoscope');
  },
  async SUCCESS_STORY_APPROVED(tx, site, cid, d) {
    const sourceStory = String(d.story_id || '');
    const mapped = (await tx.query("SELECT central_record_id, file_sha256, file_name FROM sync_record_map WHERE site_id = ? AND kind = 'story' AND source_record_id = ? LIMIT 1", [site.site_id, sourceStory]))[0];
    let photo = mapped && mapped.file_name ? { name: mapped.file_name, sha256: mapped.file_sha256 } : null;
    if (d.file && (!photo || d.file.sha256 !== photo.sha256)) photo = await storeFile('successstory', `sync_${site.site_id}_${sourceStory}_${String(d.file.sha256 || '').slice(0, 8)}`, d.file);
    // the partner's id is translated only when that member is also mapped for this website
    const partner = d.partner_id ? (await tx.query('SELECT central_member_id FROM sync_member_map WHERE site_id = ? AND source_member_id = ? LIMIT 1', [site.site_id, d.partner_id]))[0] : null;
    const values = {
      ...(d.story || {}), login_id: cid, partner_id: partner ? partner.central_member_id : null,
      wedding_photo: photo ? photo.name : null, status: d.published ? 1 : 0, review_status: 'approved',
    };
    let storyId = mapped ? mapped.central_record_id : null;
    if (storyId && (await tx.query('SELECT 1 FROM success_story_by_user WHERE id = ? LIMIT 1', [storyId])).length) await update(tx, 'success_story_by_user', ['id', storyId], values);
    else storyId = await insert(tx, 'success_story_by_user', { ...values, created_At: new Date().toISOString().slice(0, 19).replace('T', ' ') });
    await recordMap(tx, site, 'story', sourceStory, storyId, photo);
  },
  async DELETE_REQUEST_ACCEPTED(tx, site, cid) {
    // deactivated, not removed: the central platform keeps its own retention rules
    await tx.query("UPDATE user_info SET user_status = 'Deleted' WHERE user_id = ?", [cid]);
    await tx.query("UPDATE auth_user SET account_status = 'deleted' WHERE auth_ID = ?", [cid]);
  },
};

async function documentApproved(tx, site, cid, d, table, folder) {
  const f = await storeFile(folder, `${cid}_sync_${String(d.file && d.file.sha256 || '').slice(0, 12)}`, d.file);
  const rows = await tx.query(`SELECT id, ID_image FROM ${table} WHERE user_ID = ? ORDER BY id DESC LIMIT 1`, [cid]);
  const values = { ID_image: f.name, status: 1, review_status: 'approved' };
  let id;
  if (rows.length) {
    id = rows[0].id;
    await update(tx, table, ['id', id], values);
    if (rows[0].ID_image && rows[0].ID_image !== f.name) await storage.removeFile(folder, rows[0].ID_image);
  } else id = await insert(tx, table, { ...values, user_ID: cid });
  await recordMap(tx, site, folder, d.document_id || cid, id, f);
}

// ------------------------------------------------------------------ apply one event

function validate(ev) {
  if (!ev || typeof ev !== 'object') return 'The event is missing.';
  if (!UUID.test(String(ev.id || ''))) return 'Invalid event id.';
  if (!EVENTS[ev.type]) return 'Unknown event type.';
  if (!Number.isSafeInteger(Number(ev.version)) || Number(ev.version) < 1) return 'Invalid event version.';
  if (!ev.source || typeof ev.source !== 'object' || !/^[A-Za-z0-9_@.-]{1,100}$/.test(String(ev.source.member_id || ''))) return 'Invalid source member.';
  if (!ev.data || typeof ev.data !== 'object') return 'The event has no data.';
  return null;
}

/**
 * @returns {Promise<Answer>} result: applied | duplicate | stale | unmapped | conflict | refused | invalid
 */
async function apply(h, site, ev) {
  const invalid = validate(ev);
  if (invalid) return new Answer('invalid', invalid, { http: 400 });
  if (!Number(site.sync_enabled)) return new Answer('refused', 'Synchronization is switched off for this website.');
  const allowed = list(site.allowed_events);
  if (allowed.length && !allowed.includes(ev.type)) return new Answer('refused', `${ev.type} is not allowed for this website.`);

  const sourceId = String(ev.source.member_id);
  const version = Number(ev.version);
  const log = async (tx, result, message, cid = null) =>
    tx.query(
      'INSERT INTO sync_inbox (site_id, event_id, event_type, version, source_member_id, central_member_id, result, message) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [site.site_id, ev.id, ev.type, version, sourceId, cid, result, text(message)]
    );

  const written = [];
  try {
    return await h.transaction(async (tx) => {
      const seen = await tx.query('SELECT result, central_member_id FROM sync_inbox WHERE site_id = ? AND event_id = ? FOR UPDATE', [site.site_id, ev.id]);
      if (seen.length) return new Answer('duplicate', `Already received (${seen[0].result}).`, { central_member_id: seen[0].central_member_id });

      let map = (await tx.query('SELECT central_member_id FROM sync_member_map WHERE site_id = ? AND source_member_id = ? FOR UPDATE', [site.site_id, sourceId]))[0];
      let cid = map ? map.central_member_id : null;
      let created = false;
      if (!cid) {
        if (!EVENTS[ev.type].create) return new Answer('unmapped', 'This member is not on the central platform yet.');
        try {
          const adopted = await adoptLegacy(tx, site, sourceId, ev.data);
          if (adopted) {
            cid = adopted;
            await tx.query("INSERT INTO sync_member_map (site_id, source_member_id, central_member_id, how) VALUES (?, ?, ?, 'adopted')", [site.site_id, sourceId, cid]);
          } else {
            if (!Number(site.allow_create)) return new Answer('refused', 'This website may not create central profiles.');
            cid = await createMember(tx, site, sourceId, ev.data);
            created = true;
            await tx.query("INSERT INTO sync_member_map (site_id, source_member_id, central_member_id, how) VALUES (?, ?, ?, 'created')", [site.site_id, sourceId, cid]);
          }
        } catch (e) {
          if (e instanceof Answer) {
            await log(tx, e.result, e.message);
            return e;
          }
          throw e;
        }
      }

      const group = EVENTS[ev.type].group({ source_id: ev.source.record_id || ev.data.photo_id || ev.data.story_id || '' });
      const state = (await tx.query('SELECT last_version FROM sync_member_state WHERE site_id = ? AND source_member_id = ? AND data_group = ? FOR UPDATE', [site.site_id, sourceId, group]))[0];
      if (state && Number(state.last_version) >= version && !created) {
        await log(tx, 'stale', 'Newer data of this kind was already applied.', cid);
        return new Answer('stale', 'Newer data of this kind was already applied.', { central_member_id: cid });
      }

      try {
        if (!created || ev.type !== 'MEMBER_REGISTERED') await HANDLERS[ev.type](tx, site, cid, ev.data, ev, written);
      } catch (e) {
        if (e instanceof Answer) {
          await log(tx, e.result, e.message, cid);
          return Object.assign(e, { central_member_id: cid });
        }
        throw e;
      }
      await tx.query(
        `INSERT INTO sync_member_state (site_id, source_member_id, data_group, last_version) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE last_version = GREATEST(last_version, VALUES(last_version))`,
        [site.site_id, sourceId, group, version]
      );
      await log(tx, 'applied', created ? 'Central profile created.' : null, cid);
      return new Answer('applied', created ? 'Central profile created.' : 'Applied.', { central_member_id: cid });
    });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY' && /sync_inbox|PRIMARY/.test(String(e.sqlMessage || ''))) return new Answer('duplicate', 'Already received.');
    // data the central database cannot store: retrying would not help
    if (e && /^(ER_DUP_ENTRY|ER_DATA_TOO_LONG|ER_TRUNCATED_WRONG_VALUE.*|ER_BAD_NULL_ERROR|ER_NO_DEFAULT_FOR_FIELD|WARN_DATA_TRUNCATED|ER_WARN_DATA_OUT_OF_RANGE)$/.test(e.code)) {
      return new Answer('refused', `The central platform cannot store this data (${e.code}).`);
    }
    throw e;
  }
}

/** New website: returns the API key once (only its SHA-256 is stored). */
async function registerSite(h, { siteId, name, domain = null, adminDomain = null, apiBaseUrl = null, legacySources = null, allowedEvents = null }) {
  if (!SITE_ID.test(String(siteId || ''))) throw new Error('site id: lower-case letters, digits, - and _ (2-63 characters)');
  if (!name) throw new Error('name is required');
  const key = crypto.randomBytes(32).toString('base64url');
  await h.query(
    `INSERT INTO sync_site (site_id, name, domain, admin_domain, api_base_url, legacy_sources, allowed_events, key_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [siteId, name, domain, adminDomain, apiBaseUrl, legacySources, allowedEvents, sha256(key)]
  );
  return key;
}

/** New key for a website (the old one stops working at once). */
async function rotateKey(h, siteId) {
  const key = crypto.randomBytes(32).toString('base64url');
  const r = await h.query('UPDATE sync_site SET key_hash = ? WHERE site_id = ?', [sha256(key), siteId]);
  if (!r.affectedRows) throw new Error(`unknown site ${siteId}`);
  return key;
}

module.exports = { authenticate, apply, registerSite, rotateKey, Answer };
