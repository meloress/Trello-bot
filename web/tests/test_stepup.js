// Muhim amalni Telegram kodi bilan tasdiqlash (2026-12-13): auth.stepUp. Baza va bot soxta — hech narsa yozilmaydi.
process.env.WEB_SESSION_SECRET = process.env.WEB_SESSION_SECRET || 'test-secret';
const assert = require('assert');
const path = require('path');

const stub = (rel, exports) => { require.cache[path.resolve(__dirname, '../src', rel)] = { id: rel, loaded: true, exports }; };
const audits = [];
const botCalls = [];
stub('config/db.js', { query: async () => { throw new Error('test: baza ishlatilmasin'); }, on() {} });
stub('audit.js', { log: async (u, action, t, d) => { audits.push([action, d.purpose]); } });
stub('routes/manage.js', { callBot: async (bot, method, p, body) => { botCalls.push([p, body]); return { status: 200, data: {} }; } });

const { stepUp, stepUpNeeded, verifyLogin } = require('../src/auth');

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

  console.log('test_stepup: OK');
})().catch((err) => { console.error(err); process.exit(1); });
