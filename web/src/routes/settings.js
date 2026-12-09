/**
 * Sozlamalar sahifasi — Trello bot qismi (2026-12-09, user: "admin va rahbar webda hamma narsani qila olsin,
 * Mini App'lar ham turaversin").
 *
 * O'qish — to'g'ridan-to'g'ri SQL (lokalda ham ko'rinadi). Yozish — botning /api/internal/* orqali: admin Mini App'ining
 * o'sha handlerlari ishlaydi, shuning uchun tekshiruvlar (jarima jadvalining ochiq yuqori qatori, eslatma vaqti formati,
 * faqat bo'sh bo'limni o'chirish) va bot keshi / job vaqtlarini qayta qo'yish botning o'zida. Fasad seh (mebel)
 * bo'limlari bu yerda ko'rinmaydi, bot ham ularni rad etadi (internal.py).
 */
const express = require('express');
const pool = require('../config/db');
const audit = require('../audit');
const { callBot } = require('./manage');

const router = express.Router();
const bot = (method, path, body) => callBot('trello', method, path, body);

// Mini App "Sozlamalar" ekranidagi maydonlar (app.js SETTING_FIELDS + BOOLEAN_SETTING_FIELDS). mebel_* va
// reminder_schedule bu yerda yo'q: birinchisi muzlatilgan modulniki, ikkinchisi — alohida eslatmalar ro'yxati.
const BOT_SETTING_FIELDS = ['default_penalty_multiplier', 'brigade_share_ratio', 'balls_per_day_shift', 'plus_ball_per_day',
  'plus_ball_max_days', 'report_time', 'order_topics_time', 'lead_follow_up_threshold_days', 'daily_quota_points_per_worker',
  'deadline_warning_hours', 'overdue_repeat_hours', 'penalize_all_assignees'];
// bot/miniapp/internal.py department_fields bilan bir xil ro'yxat
const DEPT_FIELDS = ['name', 'default_sla_hours', 'trello_list_id', 'trello_label', 'trello_start_list', 'telegram_chat_id',
  'factory_name', 'silent_penalty', 'is_hidden'];
const RULE_FIELDS = ['department_id', 'min_hours_late', 'max_hours_late', 'score'];

const DEPT_COLS = `d.id, d.name, d.default_sla_hours, d.trello_list_id, d.trello_label, d.trello_start_list, d.telegram_chat_id,
  d.factory_name, d.silent_penalty, d.is_hidden`;
const DEPTS_SQL = `SELECT ${DEPT_COLS},
    (SELECT count(*)::int FROM employees e WHERE e.department_id = d.id AND e.is_active) AS staff
  FROM departments d WHERE d.module <> 'mebel' ORDER BY d.is_hidden, d.id`;
const DEPT_SQL = `SELECT ${DEPT_COLS} FROM departments d WHERE d.id = $1 AND d.module <> 'mebel'`;
const RULES_SQL = `SELECT r.id, r.department_id, d.name AS department, r.min_hours_late, r.max_hours_late, r.score
  FROM penalty_rules r LEFT JOIN departments d ON d.id = r.department_id
  WHERE (r.department_id IS NULL OR d.module <> 'mebel')`;
const SETTINGS_SQL = `SELECT ${BOT_SETTING_FIELDS.join(', ')}, reminder_schedule FROM app_settings ORDER BY id LIMIT 1`;

// '' / probel / null — bitta "yo'q"; son va uning matni ("48" va 48) bir xil
const norm = (v) => (v === null || v === undefined || (typeof v === 'string' && !v.trim()) ? null
  : typeof v === 'boolean' ? v : String(v).trim());

/** Pure: body'dagi faqat ma'lum va haqiqatan o'zgargan maydonlar. Bo'sh qiymat -> null (sozlamani olib tashlash). */
function changed(cur, body, keys) {
  const out = {};
  for (const k of keys) {
    if (!body || !Object.prototype.hasOwnProperty.call(body, k)) continue;
    if (norm(body[k]) !== norm(cur[k])) out[k] = norm(body[k]) === null ? null : body[k];
  }
  return out;
}

/** reminder_schedule ustuni matn (JSON) bo'lib keladi. */
function parseSchedule(v) {
  if (Array.isArray(v)) return v;
  try {
    const list = JSON.parse(v);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Eslatma ro'yxatda indeks bo'yicha o'zgaradi — o'sha joyda hali o'sha vaqt turganini tekshiramiz
 *  (oraliqda Mini App'dan yoki boshqa odam o'zgartirgan bo'lsa, boshqa qator o'zgarib ketmasin). */
const sameReminder = (list, i, time) => Number.isInteger(i) && i >= 0 && i < list.length && list[i].time === time;

const pairs = (before, after, fields) => Object.fromEntries(Object.keys(fields).map((k) => [k, [before[k] ?? null, after[k] ?? fields[k]]]));
const ruleText = (r) => r && `${r.department || 'Umumiy'}: ${r.min_hours_late}–${r.max_hours_late ?? '∞'} soat → ${r.score}`;
const remindersText = (list) => list.map((x) => `${x.time} (${x.urgency})`).join(', ') || "yo'q";
const BOT_ERRORS = { not_found: 'Topilmadi', bad_json: "So'rov buzuq", forbidden: "Bot so'rovni rad etdi" };

// Bot's Mini App texts are terse; say the same in plain words on the panel.
function plainError(e) {
  if (!e) return e;
  if (e.startsWith('global jadvalda ochiq')) {
    return "Umumiy jadvalda «gacha»si bo'sh (eng oxirgi) qator doim qolishi kerak — aks holda juda kech qolgan ishga ball yozilmaydi";
  }
  const m = e.match(/^bo'lim bo'sh emas \((.+)\)/);
  if (m) return `Bo'limda hali ${m[1]} bor — avval ularni boshqa bo'limga o'tkazing`;
  return BOT_ERRORS[e] || e;
}

function reply(res, r) {
  if (r.status < 300) return res.status(r.status).json(r.data);
  res.status(r.status).json({ error: plainError(r.data.error) || `Bot xatosi (${r.status})` });
}
const wrap = (name, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error(`settings/${name} xatosi:`, err);
    res.status(500).json({ error: 'Saqlashda xatolik' });
  }
};
const intParam = (req) => (/^\d+$/.test(req.params.id) ? Number(req.params.id) : null);
const log = (req, target, details) => audit.log(req.user, 'settings.edit', target, { bot: 'trello', ...details });

async function current() {
  const row = (await pool.query(SETTINGS_SQL)).rows[0] || {};
  return { settings: Object.fromEntries(BOT_SETTING_FIELDS.map((k) => [k, row[k] ?? null])), reminders: parseSchedule(row.reminder_schedule) };
}

router.get('/trello', wrap('read', async (req, res) => {
  const [deps, rules, cur] = await Promise.all([pool.query(DEPTS_SQL), pool.query(RULES_SQL), current()]);
  rules.rows.sort((a, b) => (a.department_id ?? 0) - (b.department_id ?? 0) || a.min_hours_late - b.min_hours_late);
  res.json({ departments: deps.rows, rules: rules.rows, ...cur });
}));

// --- Bo'limlar ---
router.post('/trello/departments', wrap('department.add', async (req, res) => {
  const fields = changed({}, req.body, DEPT_FIELDS);
  const r = await bot('POST', '/departments', fields);
  if (r.status < 300) await log(req, r.data.name, { section: 'department.add', department_id: r.data.id, changes: pairs({}, r.data, fields) });
  reply(res, r);
}));

router.post('/trello/departments/:id', wrap('department.edit', async (req, res) => {
  const cur = (await pool.query(DEPT_SQL, [intParam(req)])).rows[0];
  if (!cur) return res.status(404).json({ error: "Bo'lim topilmadi" });
  const fields = changed(cur, req.body, DEPT_FIELDS);
  if (!Object.keys(fields).length) return res.status(400).json({ error: "Hech narsa o'zgarmagan" });
  const r = await bot('POST', `/departments/${cur.id}`, fields);
  if (r.status < 300) await log(req, cur.name, { section: 'department', department_id: cur.id, changes: pairs(cur, r.data, fields) });
  reply(res, r);
}));

router.delete('/trello/departments/:id', wrap('department.delete', async (req, res) => {
  const cur = (await pool.query(DEPT_SQL, [intParam(req)])).rows[0];
  if (!cur) return res.status(404).json({ error: "Bo'lim topilmadi" });
  const r = await bot('DELETE', `/departments/${cur.id}`);
  if (r.status < 300) await log(req, cur.name, { section: 'department.delete', department_id: cur.id });
  reply(res, r);
}));

// --- Bot sozlamalari ---
router.post('/trello/settings', wrap('bot', async (req, res) => {
  const { settings } = await current();
  const fields = changed(settings, req.body, BOT_SETTING_FIELDS);
  if (!Object.keys(fields).length) return res.status(400).json({ error: "Hech narsa o'zgarmagan" });
  const r = await bot('POST', '/settings', fields);
  if (r.status < 300) await log(req, 'Bot sozlamalari', { section: 'settings', changes: pairs(settings, r.data, fields) });
  reply(res, r);
}));

// --- Kunlik eslatmalar ---
async function reminderChange(req, res, method, path, body) {
  const before = (await current()).reminders;
  if (path !== '/reminders' && !sameReminder(before, intParam(req), String(req.body?.was ?? req.query.time ?? ''))) {
    return res.status(409).json({ error: "Eslatmalar ro'yxati o'zgargan — sahifani yangilab, qayta urinib ko'ring" });
  }
  const r = await bot(method, path, body);
  if (r.status < 300) await log(req, 'Kunlik eslatmalar', { section: 'reminders', before: remindersText(before), after: remindersText(r.data) });
  reply(res, r);
}
const reminderBody = (b) => ({ time: String(b?.time ?? '').trim(), urgency: b?.urgency });
router.post('/trello/reminders', wrap('reminder.add', (req, res) => reminderChange(req, res, 'POST', '/reminders', reminderBody(req.body))));
router.put('/trello/reminders/:id', wrap('reminder.edit', (req, res) => reminderChange(req, res, 'PUT', `/reminders/${intParam(req)}`, reminderBody(req.body))));
router.delete('/trello/reminders/:id', wrap('reminder.delete', (req, res) => reminderChange(req, res, 'DELETE', `/reminders/${intParam(req)}`)));

// --- Jarima jadvali (penalty_rules) ---
const ruleBody = (b) => Object.fromEntries(RULE_FIELDS.map((k) => [k, b?.[k] === '' ? null : b?.[k] ?? null]));
async function ruleById(ruleId) {
  return (await pool.query(`${RULES_SQL} AND r.id = $1`, [ruleId])).rows[0];
}
async function departmentName(depId) {
  if (!depId) return null;
  return (await pool.query("SELECT name FROM departments WHERE id = $1 AND module <> 'mebel'", [depId])).rows[0]?.name || null;
}

router.post('/trello/rules', wrap('rule.add', async (req, res) => {
  const body = ruleBody(req.body);
  const r = await bot('POST', '/penalty-rules', body);
  if (r.status < 300) {
    await log(req, 'Jarima jadvali', { section: 'rules', before: null, after: ruleText({ ...r.data, department: await departmentName(r.data.department_id) }) });
  }
  reply(res, r);
}));

router.post('/trello/rules/:id', wrap('rule.edit', async (req, res) => {
  const cur = await ruleById(intParam(req));
  if (!cur) return res.status(404).json({ error: 'Qoida topilmadi' });
  const r = await bot('POST', `/penalty-rules/${cur.id}`, ruleBody(req.body));
  if (r.status < 300) {
    await log(req, 'Jarima jadvali', { section: 'rules', before: ruleText(cur), after: ruleText({ ...r.data, department: await departmentName(r.data.department_id) }) });
  }
  reply(res, r);
}));

router.delete('/trello/rules/:id', wrap('rule.delete', async (req, res) => {
  const cur = await ruleById(intParam(req));
  if (!cur) return res.status(404).json({ error: 'Qoida topilmadi' });
  const r = await bot('DELETE', `/penalty-rules/${cur.id}`);
  if (r.status < 300) await log(req, 'Jarima jadvali', { section: 'rules', before: ruleText(cur), after: null });
  reply(res, r);
}));

module.exports = router;
Object.assign(module.exports, { changed, parseSchedule, sameReminder, plainError, BOT_SETTING_FIELDS, DEPT_FIELDS });
