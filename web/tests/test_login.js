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
assert.ok(parseToken(issueToken(5, 2, now), now + 399 * 86400e3));                     // «Chiqish»gacha (400 kun, har ochilishda yangilanadi)
assert.strictEqual(parseToken(issueToken(5, 2, now), now + 401 * 86400e3), null);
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

// 2FA (2026-12-13, audit M-1): kod bir martalik, 5 daqiqa, 5 urinish; faqat to'liq huquqli shaxsiy login
const { needs2fa, newChallenge, liveChallenge, codeMatches, failTry, CODE_TRIES, makeBackupCodes, normBackup } = require('../src/auth');
assert.strictEqual(needs2fa({ id: 5, rights: { full: true } }), true);
assert.strictEqual(needs2fa({ id: 5, rights: { full: false } }), false);
const n0 = 9_000_000;
const ch = newChallenge(7, 3, n0);
assert.ok(/^\d{6}$/.test(ch.code) && /^[0-9a-f]{32}$/.test(ch.id));
const live = liveChallenge(ch.id, n0 + 1000);
assert.ok(live && live.userId === 7 && live.tv === 3);
assert.strictEqual(codeMatches(ch.id, live, ch.code), true);
assert.strictEqual(codeMatches(ch.id, live, ch.code === '000000' ? '000001' : '000000'), false);
assert.strictEqual(codeMatches('boshqa-id', live, ch.code), false);              // kod faqat o'z so'roviga
assert.strictEqual(liveChallenge(ch.id, n0 + 5 * 60e3), null);                   // 5 daqiqadan keyin yo'q
const ch2 = newChallenge(7, 3, n0);
assert.strictEqual(liveChallenge(ch.id, n0), null);                              // yangi kod eskisini bekor qiladi
const l2 = liveChallenge(ch2.id, n0);
for (let i = 1; i < CODE_TRIES; i++) assert.strictEqual(failTry(ch2.id, l2), CODE_TRIES - i);
assert.strictEqual(failTry(ch2.id, l2), 0);
assert.strictEqual(liveChallenge(ch2.id, n0), null);                             // 5 xato — kod o'chdi
const ch3 = newChallenge(8, 1, n0); liveChallenge(ch3.id, n0).tries = CODE_TRIES;
assert.strictEqual(liveChallenge(ch3.id, n0), null);                             // urinish tugagan kod o'chirilmagan bo'lsa ham o'tmaydi
const codes = makeBackupCodes();
assert.strictEqual(codes.length, 10);
assert.strictEqual(new Set(codes).size, 10);
assert.ok(codes.every((c) => /^[a-hj-km-np-z2-9]{5}-[a-hj-km-np-z2-9]{5}$/.test(c)));  // o/0, l/1, i yo'q
assert.strictEqual(normBackup(' ABCDE-fghjk '), 'abcdefghjk');
console.log('test_login 2FA: OK');

// Admin/rahbar: kirishda paroli yangi talabga mos kelmasa — almashtirishga majbur (2026-12-13)
{
  const { mustRenew } = require('../src/auth');
  const full = { login: 'mohira', full_name: 'Mohira S', must_change_password: false, rights: { full: true } };
  assert.strictEqual(mustRenew(full, '12345678'), true, 'zaif parol — majbur');
  assert.strictEqual(mustRenew(full, 'Tog-yoli-uzun-7wq'), false, 'kuchli parol — yo\'q');
  assert.strictEqual(mustRenew({ ...full, rights: { full: false } }, '12345678'), false, 'oddiy login — tegilmaydi');
  assert.strictEqual(mustRenew({ ...full, must_change_password: true }, '12345678'), false, 'allaqachon belgilangan');
}
console.log('mustRenew OK');

// Bir zumda yuborilgan 30 ta parol: blokdan ko'pi bilan MAX_FAILS tasi o'tadi, to'g'ri parol hisobga yozilmaydi (2026-12-25)
(async () => {
  const pool = require('../src/config/db');
  const auth = require('../src/auth');
  const { hashPassword } = require('../src/access');
  const row = { id: 9, login: 'ishchi', full_name: 'Ishchi', is_active: true, token_version: 1, pages: [], actions: [], password_hash: await hashPassword('Kitob-Daraxt-47') };
  pool.query = async (sql) => ({ rows: /FROM web_users/.test(sql) ? [row] : [], rowCount: 0 });
  process.env.WEB_SESSION_SECRET ||= 'test';
  const send = (password, ip) => new Promise((done) => {
    let code = 200;
    const res = { status: (c) => { code = c; return res; }, json: () => done(code), cookie: () => {} };
    auth.login({ body: { login: 'ishchi', password }, headers: { 'x-real-ip': ip }, socket: {} }, res);
  });
  for (let i = 0; i < auth.MAX_FAILS + 2; i++) assert.strictEqual(await send('Kitob-Daraxt-47', '1.1.1.1'), 200);
  assert.strictEqual(auth.lockLeft('1.1.1.1'), 0, "to'g'ri parol urinish hisoblanmaydi");
  const log = console.error; console.error = () => {}; // bot yo'q — ogohlantirish xatosi kutilgan
  const codes = await Promise.all(Array.from({ length: 30 }, (_, i) => send(i === 29 ? 'Kitob-Daraxt-47' : 'xato-parol', '2.2.2.2')));
  console.error = log;
  assert.strictEqual(codes[29], 429, 'parallel terishda to\'g\'ri parol ham blokdan o\'tmaydi (aks holda parolni terib topsa bo\'lardi)');
  assert.ok(auth.lockLeft('2.2.2.2') > 0);
  console.log('test_login parallel: OK');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
