// Admin/rahbar roli Telegram kodi (sudo) bilan (2026-12-13, user: "rolni o'zgartirishni ham kod bilan yop").
// Baza soxta, bot chaqirilmaydi: sudo yo'q — 403 { sudo } shu yerning o'zida; sudo bor — keyingi qadamga o'tadi (soxta baza to'xtatadi).
process.env.WEB_SESSION_SECRET = process.env.WEB_SESSION_SECRET || 'test-secret';
const assert = require('assert');
console.error = () => {}; // handler'lar soxta bazadan kelgan xatoni log qiladi — kutilgan
const path = require('path');

const stub = (rel, exports) => { require.cache[path.resolve(__dirname, '../src', rel)] = { id: rel, loaded: true, exports }; };
let cur = null;
const STOP = new Error('test: shu yergacha yetdi');
stub('config/db.js', {
  query: async (sql) => {
    if (/FROM employees e/.test(sql) && /WHERE e\.id = \$1/.test(sql)) return { rows: [cur] }; // CURRENT_SQL
    if (/SELECT id, role FROM employees/.test(sql)) return { rows: [cur] };
    if (/FROM departments/.test(sql)) return { rows: [] };
    throw STOP;
  },
  on() {},
});
stub('audit.js', { log: async () => {} });

const { roleNeedsSudo } = require('../src/access');
const { sudo } = require('../src/auth');
const manage = require('../src/routes/manage');
const employees = require('../src/routes/employees');

// Pure qoida
assert.strictEqual(roleNeedsSudo('worker', 'admin'), true);
assert.strictEqual(roleNeedsSudo('admin', 'worker'), true);
assert.strictEqual(roleNeedsSudo('supervisor', 'admin'), true);
assert.strictEqual(roleNeedsSudo(null, 'supervisor'), true);
assert.strictEqual(roleNeedsSudo('worker', 'seller'), false);
assert.strictEqual(roleNeedsSudo('admin', 'admin'), false);
assert.strictEqual(roleNeedsSudo(null, 'worker'), false);

const handler = (router, method, p) => router.stack.find((l) => l.route?.path === p && l.route.methods[method]).route.stack.at(-1).handle;
const user = { id: 5, login: 'boss', employee_id: 12, rights: { full: true, pages: [], actions: [] } };
const call = async (h, body, params = { id: '9' }) => {
  const r = { code: 200, body: null };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  await h({ user, tv: 3, body, params, headers: {} }, r);
  return r;
};
const form = (role) => ({ full_name: 'Ali Valiyev', phone_number: '+998901234567', role });
const isSudo = (r) => r.code === 403 && r.body?.sudo === true;

(async () => {
  const edit = handler(manage, 'post', '/employees/:id');
  const active = handler(manage, 'post', '/employees/:id/active');
  const add = handler(employees, 'post', '/');
  cur = { id: 9, full_name: 'Ali Valiyev', phone_number: '+998901234567', role: 'worker', department_id: null, module: null, trello_username: null };

  // Sudo yo'q
  assert.ok(isSudo(await call(edit, form('admin'))), 'ishchini admin qilish');
  assert.ok(!isSudo(await call(edit, form('seller'))), 'oddiy rol — kodsiz');
  assert.ok(isSudo(await call(add, form('supervisor'))), 'yangi rahbar');
  assert.ok(!isSudo(await call(add, form('worker'))), 'yangi ishchi — kodsiz');
  assert.ok(!isSudo(await call(active, { active: false })), 'ishchini bo\'shatish — kodsiz');
  cur = { ...cur, role: 'admin' };
  assert.ok(isSudo(await call(edit, form('worker'))), 'adminni tushirish');
  assert.ok(isSudo(await call(active, { active: false })), 'adminni bo\'shatish');

  // Sudo bor (kod yozilgan) — o'tadi; boshqa token_version — yo'q
  sudo.set(5, { tv: 3, exp: Date.now() + 60e3 });
  assert.ok(!isSudo(await call(edit, form('worker'))));
  sudo.set(5, { tv: 2, exp: Date.now() + 60e3 });
  assert.ok(isSudo(await call(edit, form('worker'))), '«Chiqish»dan keyin — yana kod');
  console.log('test_role_sudo: OK');
})().catch((err) => { console.error(err); process.exit(1); });
