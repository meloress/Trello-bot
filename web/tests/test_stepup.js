// Muhim amalni Telegram kodi bilan tasdiqlash (2026-12-13): auth.stepUp. Baza va bot soxta — hech narsa yozilmaydi.
process.env.WEB_SESSION_SECRET = process.env.WEB_SESSION_SECRET || 'test-secret';
const assert = require('assert');
const path = require('path');

const stub = (rel, exports) => { require.cache[path.resolve(__dirname, '../src', rel)] = { id: rel, loaded: true, exports }; };
const audits = [];
const botCalls = [];
let dbRow = null; // login() testi uchun: faqat o'qish so'rovlari soxta javob oladi
stub('config/db.js', {
  query: async (sql) => {
    if (dbRow && /lower\(w\.login\)|WHERE w\.id = \$1/.test(sql)) return { rows: [dbRow] };
    if (dbRow && /web_backup_codes/.test(sql)) return { rows: [{ n: 0 }] };
    if (dbRow && /^UPDATE web_users SET last_login_at/.test(sql)) return { rows: [] };
    throw new Error('test: baza ishlatilmasin');
  },
  on() {},
});
stub('audit.js', { log: async (u, action, t, d) => { audits.push([action, d.purpose]); } });
stub('routes/manage.js', { callBot: async (bot, method, p, body) => { botCalls.push([p, body]); return { status: 200, data: {} }; } });

const { stepUp, stepUpNeeded, verifyLogin, setTrust, trusted, TRUST_COOKIE, logout, login } = require('../src/auth');
const { hashPassword } = require('../src/access');

const res = () => {
  const r = { code: 200, body: null };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
};
const req = (user, body = {}) => ({ user, body, headers: { 'x-real-ip': '1.2.3.4' }, socket: {} });
const plain = { id: 5, login: 'ali', employee_id: 12, rights: { full: false }, has_telegram: true, must_change_password: false };

(async () => {
  // Kimga kerak: Telegram'i bor (yoki 2FA'li) — ha; birinchi kirishdagi majburiy almashtirish va Telegram'siz oddiy login — yo'q
  assert.strictEqual(stepUpNeeded(plain), true);
  assert.strictEqual(stepUpNeeded({ ...plain, must_change_password: true }), false);
  assert.strictEqual(stepUpNeeded({ ...plain, has_telegram: false }), false);
  assert.strictEqual(stepUpNeeded({ ...plain, has_telegram: false, rights: { full: true } }), true);
  assert.strictEqual(await stepUp(req({ ...plain, has_telegram: false }), res(), 'password'), true);

  // 1-qadam: kod yuboriladi, amal bajarilmaydi
  let r = res();
  assert.strictEqual(await stepUp(req(plain), r, 'password'), false);
  assert.strictEqual(r.body.two_factor, true);
  assert.strictEqual(r.body.sent, true);
  const [[p, sent]] = botCalls;
  assert.deepStrictEqual([p, sent.employee_id, sent.purpose], ['/security/code', 12, 'password']);
  assert.match(sent.code, /^\d{6}$/);
  const { challenge } = r.body;
  const wrong = sent.code === '000000' ? '111111' : '000000';

  // Noto'g'ri kod — 400 (401 emas: sessiyani yopmasin), jurnalga yoziladi
  r = res();
  assert.strictEqual(await stepUp(req(plain, { challenge, code: wrong }), r, 'password'), false);
  assert.strictEqual(r.code, 400);
  assert.strictEqual(r.body.field, 'code');
  assert.deepStrictEqual(audits, [['stepup.fail', 'password']]);

  // Boshqa amalning kodi (zaxira kodlar) va boshqa login — o'tmaydi
  r = res();
  assert.strictEqual(await stepUp(req(plain, { challenge, code: sent.code }), r, 'backup_codes'), false);
  assert.strictEqual(r.body.expired, true);
  r = res();
  assert.strictEqual(await stepUp(req({ ...plain, id: 6 }, { challenge, code: sent.code }), r, 'password'), false);

  // Parol almashtirish kodi kirish kodi o'rnida ishlamaydi (verifyLogin purpose'ni tekshiradi)
  r = res();
  await verifyLogin({ body: { challenge, code: sent.code }, headers: { 'x-real-ip': '9.9.9.9' }, socket: {} }, r);
  assert.strictEqual(r.code, 410);

  // To'g'ri kod — o'tadi, keyin qayta ishlatib bo'lmaydi
  assert.strictEqual(await stepUp(req(plain, { challenge, code: sent.code }), res(), 'password'), true);
  r = res();
  assert.strictEqual(await stepUp(req(plain, { challenge, code: sent.code }), r, 'password'), false);
  assert.strictEqual(r.body.expired, true);

  // 5 marta noto'g'ri — kod yonadi
  botCalls.length = 0;
  r = res();
  await stepUp(req(plain), r, 'password');
  const ch2 = r.body.challenge;
  const good2 = botCalls[0][1].code;
  const bad2 = good2 === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) await stepUp(req(plain, { challenge: ch2, code: bad2 }), (r = res()), 'password');
  assert.strictEqual(r.body.expired, true);
  assert.strictEqual(await stepUp(req(plain, { challenge: ch2, code: good2 }), res(), 'password'), false);

  // Ishonchli qurilma: kod bilan kirgan brauzer — keyingi safar kodsiz; token_version oshsa («Chiqish») — yana kod
  const jar = {};
  const cres = { cookie: (k, v) => { jar[k] = v; }, clearCookie: (k) => { jar[`cleared:${k}`] = true; }, json() {} };
  setTrust({ headers: {} }, cres, 5, 3);
  const withCookie = (v) => ({ headers: { cookie: `${TRUST_COOKIE}=${encodeURIComponent(v)}` } });
  assert.strictEqual(trusted(withCookie(jar[TRUST_COOKIE]), 5, 3), true);
  assert.strictEqual(trusted(withCookie(jar[TRUST_COOKIE]), 5, 4), false); // chiqish / parol almashgan
  assert.strictEqual(trusted(withCookie(jar[TRUST_COOKIE]), 6, 3), false); // boshqa login
  assert.strictEqual(trusted(withCookie(jar[TRUST_COOKIE].replace(/.$/, (ch) => (ch === 'a' ? 'b' : 'a'))), 5, 3), false); // soxta
  assert.strictEqual(trusted(withCookie('5.3.'), 5, 3), false);
  assert.strictEqual(trusted({ headers: {} }, 5, 3), false);
  // Harakatsizlikdan chiqish ishonchni o'chirmaydi, «Chiqish» o'chiradi
  await logout({ body: { idle: true }, headers: {} }, cres);
  assert.strictEqual(jar[`cleared:${TRUST_COOKIE}`], undefined);
  await logout({ body: {}, headers: {} }, cres);
  assert.strictEqual(jar[`cleared:${TRUST_COOKIE}`], true);

  // login(): admin shu brauzerdan ilgari kod bilan kirgan bo'lsa — kodsiz kiradi, aks holda kod so'raladi
  dbRow = { id: 5, login: 'boss', full_name: 'Boss Bossov', employee_id: 12, is_active: true, token_version: 3, pages: [], actions: [],
    must_change_password: false, password_hash: await hashPassword('Kuchli-Parol-2026!'), employee_role: 'admin',
    employee_name: 'Boss', employee_active: true, has_telegram: true };
  const loginReq = (cookie) => ({ body: { login: 'boss', password: 'Kuchli-Parol-2026!' }, headers: { 'x-real-ip': '7.7.7.7', ...(cookie ? { cookie } : {}) }, socket: {} });
  const lres = () => { const r = res(); r.cookies = {}; r.cookie = (k, v) => { r.cookies[k] = v; }; return r; };
  r = lres();
  await login(loginReq(), r);
  assert.strictEqual(r.body.two_factor, true, 'ishonchsiz brauzer — kod');
  r = lres();
  await login(loginReq(`${TRUST_COOKIE}=${encodeURIComponent(jar[TRUST_COOKIE])}`), r);
  assert.strictEqual(r.body.ok, true, 'ishonchli brauzer — kodsiz');
  assert.ok(r.cookies.session && r.cookies[TRUST_COOKIE]);
  dbRow.token_version = 4; // «Chiqish» bosilgan
  r = lres();
  await login(loginReq(`${TRUST_COOKIE}=${encodeURIComponent(jar[TRUST_COOKIE])}`), r);
  assert.strictEqual(r.body.two_factor, true, 'chiqishdan keyin — yana kod');
  // ...kodni yozsa — shu brauzer yangi token_version bilan yana ishonchli bo'ladi
  const code4 = botCalls[botCalls.length - 1][1].code;
  const vres = lres();
  await verifyLogin({ body: { challenge: r.body.challenge, code: code4 }, headers: { 'x-real-ip': '7.7.7.7' }, socket: {} }, vres);
  assert.strictEqual(vres.body.ok, true);
  assert.strictEqual(trusted(withCookie(vres.cookies[TRUST_COOKIE]), 5, 4), true);

  console.log('test_stepup: OK');
})().catch((err) => { console.error(err); process.exit(1); });
