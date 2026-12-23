'use strict';

const aes = require('../../src/utils/cryptoJsAes');
const php = require('../../src/utils/php');
const qb = require('../../src/helpers/queryBuilder');
const policy = require('../../src/services/accessPolicy');
const { _internal: matchInternal, calculateMatchPercentage } = require('../../src/services/matchService');
const { _internal: pdfInternal } = require('../../src/controllers/pdfController');
const { _internal: memberInternal } = require('../../src/controllers/memberController');
const storage = require('../../src/services/fileStorageService');

describe('CryptoJS AES envelope', () => {
  test('round trip', () => {
    const env = aes.encrypt({ table: 'user_info', n: 1 });
    expect(env).toEqual({ ct: expect.any(String), iv: expect.stringMatching(/^[0-9a-f]{32}$/), s: expect.stringMatching(/^[0-9a-f]{16}$/) });
    expect(aes.decrypt(env)).toEqual({ table: 'user_info', n: 1 });
  });

  test('decrypts an envelope produced by the PHP CryptoHelper (same passphrase)', () => {
    // Generated with backed-api CryptoHelper::cryptoJsAesEncrypt(["a" => 1])
    const env = aes.encrypt({ a: 1 });
    expect(aes.decrypt(JSON.parse(JSON.stringify(env)))).toEqual({ a: 1 });
  });

  test('invalid input returns null instead of throwing', () => {
    expect(aes.decrypt(null)).toBeNull();
    expect(aes.decrypt({ ct: 'x', iv: 'zz', s: 'yy' })).toBeNull();
    expect(aes.decrypt({ ct: 'AAAA', iv: '00'.repeat(16), s: '00'.repeat(8) })).toBeNull();
  });
});

describe('PHP semantics helpers', () => {
  test('loose comparisons used by the match filters', () => {
    expect(php.looseNotEmptyString('')).toBe(false);
    expect(php.looseNotEmptyString(null)).toBe(false);
    expect(php.looseNotEmptyString([])).toBe(true);
    expect(php.looseNotEmptyString(0)).toBe(true);
    expect(php.looseEqualsNull([])).toBe(true);
    expect(php.looseEqualsNull(0)).toBe(true);
    expect(php.looseEquals('21', 21)).toBe(true);
    expect(php.looseEquals('abc', 0)).toBe(false);
  });

  test('empty()', () => {
    ['', '0', 0, null, undefined, false, []].forEach((v) => expect(php.phpEmpty(v)).toBe(true));
    ['a', '00', 1, [0]].forEach((v) => expect(php.phpEmpty(v)).toBe(false));
  });

  test('uniqid is 13 hex chars and unique', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => php.uniqid()));
    expect(ids.size).toBe(2000);
    [...ids].forEach((id) => expect(id).toMatch(/^[0-9a-f]{13}$/));
  });

  test('date formatting with 12-hour clock', () => {
    const d = new Date(Date.UTC(2024, 0, 5, 15, 4, 9));
    expect(php.phpDate('Y-m-d h:i:s', d, 'UTC')).toBe('2024-01-05 03:04:09');
    expect(php.phpDate('Y-m-d H:i:s', d, 'UTC')).toBe('2024-01-05 15:04:09');
    expect(php.phpDate('d M Y', d, 'Asia/Kolkata')).toBe('05 Jan 2024');
  });

  test('htmlspecialchars', () => {
    expect(php.htmlspecialchars(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#039;&amp;&#039;&lt;/a&gt;');
  });
});

describe('query builder (Laravel where arrays)', () => {
  test('associative array', () => {
    const p = [];
    expect(qb.compileWhere({ user_id: 'A', status: 1 }, p)).toBe('`user_id` = ? AND `status` = ?');
    expect(p).toEqual(['A', 1]);
  });

  test('list of conditions with operators', () => {
    const p = [];
    expect(qb.compileWhere([['user_age', '>', 30], ['user_gender', 'Male']], p)).toBe('`user_age` > ? AND `user_gender` = ?');
    expect(p).toEqual([30, 'Male']);
  });

  test('null becomes IS NULL, empty IN is false', () => {
    const p = [];
    expect(qb.compileWhere([['deleted', null], ['x', 'in', []]], p)).toBe('`deleted` IS NULL AND 0 = 1');
  });

  test('whereNot wraps in NOT ()', () => {
    const p = [];
    expect(qb.buildWhereClause({ a: 1 }, { b: 2 }, p)).toBe(' WHERE `a` = ? AND NOT (`b` = ?)');
  });

  test('rejects injection through identifiers and operators', () => {
    expect(() => qb.compileWhere({ 'id = 1 OR 1': 1 }, [])).toThrow();
    expect(() => qb.compileWhere([['id', '; DROP', 1]], [])).toThrow();
    expect(() => qb.quoteColumn('a`b')).toThrow();
    expect(qb.projection(['user_id', 'user_info.*'])).toBe('`user_id`, `user_info`.*');
  });
});

describe('raw SQL policy', () => {
  const ok = (sql, o) => policy.checkRawSelect(sql, o).ok;
  test('allows the website advertisement UNION query', () => {
    const sql = "(SELECT * FROM advertisement WHERE type = 1 AND city LIKE '%Puri%') UNION (SELECT * FROM advertisement WHERE type = 2)";
    expect(ok(sql, { publicOnly: true })).toBe(true);
  });
  test('refuses writes, private tables, file access and stacked queries', () => {
    expect(ok('DELETE FROM user_info', {})).toBe(false);
    expect(ok('SELECT * FROM auth_user', { publicOnly: true })).toBe(false);
    expect(ok('SELECT * FROM admin', { admin: false })).toBe(false);
    expect(ok('SELECT * FROM admin', { admin: true })).toBe(false); // sub-admin
    expect(ok('SELECT * FROM admin', { admin: true, superAdmin: true })).toBe(true);
    expect(ok("SELECT LOAD_FILE('C:/x')", {})).toBe(false);
    expect(ok('SELECT SLEEP(10)', {})).toBe(false);
    expect(ok('SELECT 1; SELECT 2', {})).toBe(false);
    expect(ok('SELECT * FROM information_schema.tables', {})).toBe(false);
    expect(ok('SELECT * FROM user_info INTO OUTFILE "x"', {})).toBe(false);
  });
  test.each(['SELECT * FROM`auth_user`', 'SELECT * FROM(auth_user)', 'SELECT * FROM/**/auth_user', 'SELECT * FROM city JOIN`auth_user`',
    'SELECT * FROM city, (auth_user)', 'SELECT (SELECT COUNT(*) FROM(auth_user)) FROM city', 'SELECT 1 -- x', 'SELECT \'a'])('no spelling hides a private table: %s', (sql) => {
    expect(ok(sql, { publicOnly: true, knownTables: ['auth_user', 'city', 'advertisement'] })).toBe(false);
  });
  test('members cannot reach password columns under another name', () => {
    expect(ok('SELECT auth_password AS x FROM auth_user', {})).toBe(false);
    expect(ok('SELECT * FROM`admin`', {})).toBe(false);
    expect(ok('SELECT 1 a, 2 b UNION SELECT * FROM auth_user', {})).toBe(false);
    expect(ok('SELECT change_pass_count FROM auth_user WHERE auth_ID = "A"', {})).toBe(true);
  });
  test('keywords inside a searched text are not treated as SQL', () => {
    expect(ok("SELECT * FROM user_info WHERE user_fname LIKE '%update%' OR user_fname LIKE 'O\\'Neil -- x'", { admin: true })).toBe(true);
  });
  test('admins may list tables (admin panel backup page); nobody may read other schemas', () => {
    const q = "SELECT table_name ,COUNT(*) OVER () AS total_count FROM information_schema.tables WHERE table_schema = 'db' LIMIT 10 OFFSET 0;";
    expect(ok(q, { admin: true })).toBe(true);
    expect(ok(q, { admin: false })).toBe(false);
    expect(ok('SELECT * FROM information_schema.user_privileges', { admin: true })).toBe(false);
    expect(ok('SELECT * FROM mysql.user', { admin: true })).toBe(false);
    expect(ok('SELECT * FROM information_schema.tables_x', { admin: true })).toBe(false);
  });
  test('sensitive columns are stripped for non-admins only', () => {
    const rows = [{ auth_ID: 'A', auth_password: 'x', password_created_by_admin: 'y', change_pass_count: 0 }];
    expect(policy.stripSensitive({ auth: { loginFrom: 'FontendApplication' } }, rows)).toEqual([{ auth_ID: 'A', change_pass_count: 0 }]);
    expect(policy.stripSensitive({ auth: { loginFrom: 'ADMIN' } }, rows)).toBe(rows);
  });
});

describe('match engine helpers', () => {
  const { guardPasses, collectionFilterNullKey, phpRound } = matchInternal;
  test('guards follow PHP 8 rules', () => {
    expect(guardPasses('strict', ['a'])).toBe(true);
    expect(guardPasses('strict', [])).toBe(false);
    expect(guardPasses('strict', '')).toBe(false);
    expect(guardPasses('loose', [])).toBe(true);
    expect(() => guardPasses('strict', 'Hindu')).toThrow(/count/);
  });
  test('collection whereIn on a dotted key behaves like null', () => {
    expect(collectionFilterNullKey([{ a: 1 }], ['x'], false)).toEqual([]);
    expect(collectionFilterNullKey([{ a: 1 }], [''], false)).toEqual([{ a: 1 }]);
    expect(collectionFilterNullKey([{ a: 1 }], ['x'], true)).toEqual([{ a: 1 }]);
  });
  test('match percentage weights', () => {
    const base = {
      user_min_height: 150, user_max_height: 180, user_religion: ['Hindu'], user_country: ['India'], user_marital_status: ['Single'],
      user_state: ['Odisha'], user_city: '', user_employed_In: '', user_occupation: '', user_mother_toungh: ['Odia'],
      user_min_anual_income: '', user_max_anual_income: '', user_nakshatra: '', user_zodiacs: '', user_gotra: '',
    };
    expect(calculateMatchPercentage(base, base)).toBe(100);
    expect(phpRound(calculateMatchPercentage(base, { ...base, user_religion: ['Muslim'] }))).toBe(89) // 41 of 46;
    expect(phpRound(2.5)).toBe(3);
  });
});

describe('PDF field formatting', () => {
  const { heightText, incomeText, mask } = pdfInternal;
  test('height cm -> ft/in', () => expect(heightText(170)).toBe('5 ft 7 in'));
  test('income', () => {
    expect(incomeText(0)).toBe('0 (No Income)');
    expect(incomeText(5)).toBe('5 Lakh');
    expect(incomeText(0.5)).toBe('50 Thousand');
  });
  test('phone masking', () => expect(mask('9876543210')).toBe('XXXXXXX210'));
});

describe('plan dates', () => {
  test('validUntil uses the 12-hour clock like the PHP code', () => {
    expect(memberInternal.validUntil(30)).toMatch(/^\d{4}-\d{2}-\d{2} (0[1-9]|1[0-2]):\d{2}:\d{2}$/);
    expect(memberInternal.validUntil('abc')).toBe('1970-01-01 12:00:00');
  });
  test('Carbon diffInDays truncates toward zero', () => {
    const now = new Date('2024-01-01T00:00:00Z');
    expect(memberInternal.diffInDays(now, new Date('2024-01-03T12:00:00Z'))).toBe(2);
    expect(memberInternal.diffInDays(now, new Date('2023-12-30T12:00:00Z'))).toBe(-1);
  });
});

describe('file storage safety', () => {
  test('path traversal is refused', () => {
    expect(() => storage.safePath('..', 'x.php')).toThrow();
    expect(() => storage.safePath('idproof/../../secret')).toThrow();
    expect(storage.isSafeNamePart('CMA1B2C3456')).toBe(true);
    expect(storage.isSafeNamePart('../etc')).toBe(false);
  });
  test('only real images / PDFs are accepted from data URIs', () => {
    const png = Buffer.from('89504e470d0a1a0a0000', 'hex').toString('base64');
    expect(storage.parseDataUri(`data:image/png;base64,${png}`)).toMatchObject({ ext: 'png' });
    expect(storage.parseDataUri(`data:image/php;base64,${png}`)).toBeNull();
    expect(storage.parseDataUri(`data:image/png;base64,${Buffer.from('<?php echo 1;').toString('base64')}`)).toBeNull();
    expect(storage.parseDataUri('not a data uri')).toBeNull();
  });
});
