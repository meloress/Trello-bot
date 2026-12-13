// node tests/test_login.js — parolni terib topishga qarshi blok (auth.js).
const assert = require('assert');
const { lockLeft, recordFail, MAX_FAILS, WINDOW_MS } = require('../src/auth');

const t0 = 1_000_000;
for (let i = 1; i < MAX_FAILS; i++) assert.strictEqual(recordFail('a', t0 + (i - 1) * 1000), MAX_FAILS - i);
assert.strictEqual(lockLeft('a', t0 + 10), 0);                      // 4 ta xato — hali blok yo'q
assert.strictEqual(recordFail('a', t0 + 10), 0);                    // 5-xato
assert.strictEqual(lockLeft('a', t0 + 60e3), (WINDOW_MS - 60e3) / 1000); // birinchi xatodan 15 daqiqa
assert.strictEqual(lockLeft('b', t0 + 60e3), 0);                    // boshqa IP bloklanmaydi
assert.strictEqual(lockLeft('a', t0 + WINDOW_MS), 0);               // oyna tugadi
assert.strictEqual(recordFail('a', t0 + WINDOW_MS), MAX_FAILS - 1); // hisob yangidan
console.log('test_login: OK');

// Sessiya cookie'si: userId.tokenVersion.muddat.imzo (2026-12-07, shaxsiy loginlar)
process.env.WEB_SESSION_SECRET = process.env.WEB_SESSION_SECRET || 'test-secret';
const { issueToken, parseToken, sessionUser } = require('../src/auth');
const now = Date.now();
assert.deepStrictEqual(parseToken(issueToken(5, 2, now), now + 1000), { userId: 5, tv: 2 });
assert.deepStrictEqual(parseToken(issueToken(0, 7, now), now), { userId: 0, tv: 7 });
assert.strictEqual(parseToken(issueToken(5, 2, now), now + 13 * 3600e3), null);        // 12 soatdan keyin tugaydi
const tok = issueToken(5, 2, now);
assert.strictEqual(parseToken(tok.replace(/^5\./, '6.'), now), null);                  // boshqa user id — imzo buziladi
assert.strictEqual(parseToken(tok.slice(0, -2) + (tok.endsWith('00') ? '11' : '00'), now), null);
const oldExp = String(now + 3600e3);                                                   // eski umumiy-parol cookie'si
assert.strictEqual(parseToken(`${oldExp}.${require('crypto').createHmac('sha256', process.env.WEB_SESSION_SECRET).update(oldExp).digest('hex')}`, now), null);
for (const junk of [undefined, '', 'abc', 'a.b.c.d', '1.2.3.zz']) assert.strictEqual(parseToken(junk, now), null);

const row = { id: 5, login: 'bahrom', full_name: 'Bahrom', employee_id: 12, employee_role: 'observer', employee_active: true,
  is_active: true, token_version: 2, pages: ['orders'], actions: [], must_change_password: false };
const u = sessionUser(row, 2);
assert.strictEqual(u.login, 'bahrom');
assert.deepStrictEqual(u.rights, { full: false, pages: ['orders'], actions: [] });
assert.strictEqual(sessionUser(row, 1), null);                                         // "hamma qurilmadan chiqish" / parol almashgan
assert.strictEqual(sessionUser({ ...row, is_active: false }, 2), null);                // login o'chirilgan
assert.strictEqual(sessionUser({ ...row, employee_active: false }, 2), null);          // xodim ishdan bo'shatilgan
assert.strictEqual(sessionUser(null, 2), null);
assert.strictEqual(sessionUser({ ...row, employee_id: null, employee_role: null, employee_active: null }, 2).rights.full, false);
assert.strictEqual(sessionUser({ ...row, employee_role: 'supervisor' }, 2).rights.full, true); // rahbar
console.log('test_login sessiya: OK');

// Akkaunt bo'yicha blok (2026-12-13, audit M-3): IP'dan qat'i nazar bitta loginga 10 xato -> blok
const { acctKey, MAX_ACCOUNT_FAILS, parseCookies } = require('../src/auth');
const t1 = 5_000_000;
for (let i = 1; i < MAX_ACCOUNT_FAILS; i++) recordFail(acctKey('rahbar'), t1 + i, MAX_ACCOUNT_FAILS);
assert.strictEqual(lockLeft(acctKey('rahbar'), t1 + 100, MAX_ACCOUNT_FAILS), 0);      // 9 ta — hali yo'q
assert.strictEqual(recordFail(acctKey('rahbar'), t1 + 100, MAX_ACCOUNT_FAILS), 0);   // 10-xato
assert.ok(lockLeft(acctKey('rahbar'), t1 + 200, MAX_ACCOUNT_FAILS) > 0);             // login bloklandi
assert.strictEqual(lockLeft(acctKey('boshqa'), t1 + 200, MAX_ACCOUNT_FAILS), 0);     // boshqa login emas
assert.ok(MAX_ACCOUNT_FAILS > MAX_FAILS);                                            // IP bloki oldinroq ishlaydi

// Buzilgan cookie so'rovni osiltirmaydi (audit L-2)
assert.deepStrictEqual(parseCookies({ headers: { cookie: 'session=%E0%A4%A; x=1' } }), { x: '1' });
assert.deepStrictEqual(parseCookies({ headers: { cookie: 'session=a%20b' } }), { session: 'a b' });

// Parol talabi (audit L-1)
const { passwordProblem } = require('../src/access');
for (const bad of ['short', '123456789', '1234567890', 'aaaaaaaaaaaa', 'qwertyuiop', 'Melores2026', 'password123',
  'abcdefghijk', '0987654321', 'parolparol']) assert.ok(passwordProblem(bad), bad);
assert.ok(passwordProblem('karimov.aziz77', { login: 'aziz.karimov', full_name: 'Karimov Aziz' })); // ism bor
assert.ok(passwordProblem('aziz.karimov!', { login: 'aziz.karimov' }));                            // login bor
assert.strictEqual(passwordProblem('Kitob-Daraxt-47'), null);
assert.strictEqual(passwordProblem('k7mq3xv9pa'), null);                                           // makePassword shakli
console.log('test_login xavfsizlik: OK');
