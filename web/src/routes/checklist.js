/**
 * Checklist bot — paneldan (2026-12-09, foydalanuvchi: "botdan emas butun web paneldan"): har kungi savollar,
 * rahbarlar, nazoratchilar, sozlamalar. O'qish — bazadan; yozish faqat Checklist botning `/api/internal/*`
 * orqali (Mini App'ning O'SHA handlerlari: savol qaysi kundan boshlanishi, yuborilgan savolni tahrirlash
 * qoidasi, menyu tugmalarini yangilash, jadvalni qayta qo'yish — hammasi botda).
 */
const express = require('express');
const pool = require('../config/db');
const audit = require('../audit');
const { callBot } = require('./manage');

const router = express.Router();
const bot = (method, path, body) => callBot('checklist', method, path, body);

// Checklist Mini App'ining ERRORS ro'yxati (public/js/app.js) bilan bir xil
const BOT_ERRORS = {
  forbidden: "Checklist bot so'rovni rad etdi", bad_json: "So'rov buzuq",
  text_length: "Savol matni 1–1000 belgi bo'lishi kerak",
  penalty_range: "Jarima 0 dan 10 gacha bo'lishi kerak", penalty: "Jarima qiymati noto'g'ri",
  employee_ids: 'Kamida bitta xodimni tanlang', reader_ids: "Javobni ko'radiganlar ro'yxati noto'g'ri",
  points: 'Ballni ro\'yxatdan tanlang',
  points_list: "Ball variantlari: 1–6 ta son, har biri 0,05 dan 10 gacha (masalan: 0,2 0,5 0,7 1)",
  schedule_order: "Yuborish vaqti javob muddatidan oldin bo'lishi kerak",
  remind_every: "Eslatma oralig'i 0–240 daqiqa bo'lishi kerak", time: "Vaqt noto'g'ri (SS:DD)",
  window_open: "Hozir savollar ketgan va javob kutilmoqda — vaqtlarni muddatdan keyin o'zgartiring",
};
const SETTING_KEYS = ['penalty_per_question', 'start_time', 'deadline_time', 'remind_every_min', 'points'];

function reply(res, r) {
  if (r.status < 300) return res.status(r.status).json(r.data);
  const e = r.data && r.data.error;
  const text = r.status === 404 ? "Topilmadi — sahifani yangilang (savol o'chirilgan yoki xodim ishdan ketgan bo'lishi mumkin)" : null;
  res.status(r.status).json({ error: text || BOT_ERRORS[e] || e || `Checklist bot xatosi (${r.status})` });
}
const wrap = (name, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error(`checklist/${name} xatosi:`, err);
    res.status(500).json({ error: 'Saqlashda xatolik' });
  }
};
const idOf = (req) => (/^\d+$/.test(req.params.id) ? Number(req.params.id) : null);
const intList = (v) => (Array.isArray(v) ? v.filter((x) => Number.isInteger(x)) : []);

async function names(ids) {
  if (!ids.length) return [];
  const { rows } = await pool.query('SELECT full_name FROM employees WHERE id = ANY($1::int[]) ORDER BY full_name', [ids]);
  return rows.map((r) => r.full_name);
}

/** Faqat o'zgargan sozlamalar: { body, changes: { key: [eski, yangi] } }. */
function settingChanges(cur, wanted) {
  const body = {};
  const changes = {};
  for (const k of SETTING_KEYS) {
    if (!(k in (wanted || {}))) continue;
    if (JSON.stringify(wanted[k]) === JSON.stringify(cur[k])) continue;
    body[k] = wanted[k];
    changes[k] = [cur[k], wanted[k]];
  }
  return { body, changes };
}

/** Nazoratchining ro'yxati qanday o'zgardi: kim qo'shildi, kim olindi. */
function listDiff(before, after) {
  const b = new Set(before);
  const a = new Set(after);
  return { added: after.filter((x) => !b.has(x)), removed: before.filter((x) => !a.has(x)) };
}

/* ---------------- Savollar ---------------- */

const QUESTIONS_SQL = `
  SELECT q.id, q.employee_id, e.full_name, q.text, q.points::float8 AS points, q.reader_ids,
         to_char(q.day, 'YYYY-MM-DD') AS day, q.position
    FROM checklist_questions q JOIN employees e ON e.id = q.employee_id
   WHERE q.is_active AND q.until_day IS NULL AND e.is_active
   ORDER BY e.full_name, q.position, q.id`;
const PEOPLE_SQL = `
  SELECT e.id, e.full_name, e.role, d.name AS department, e.telegram_id IS NOT NULL AS has_telegram,
         EXISTS (SELECT 1 FROM checklist_members m WHERE m.employee_id = e.id) AS started_bot
    FROM employees e LEFT JOIN departments d ON d.id = e.department_id
   WHERE e.is_active AND (d.module IS NULL OR d.module <> 'mebel')
   ORDER BY e.full_name`;

/** Hozir har kuni so'ralayotgan savollar + tanlash uchun xodimlar + ball variantlari. */
router.get('/questions', wrap('questions', async (req, res) => {
  const [q, p, s] = await Promise.all([
    pool.query(QUESTIONS_SQL), pool.query(PEOPLE_SQL),
    pool.query('SELECT points, penalty_per_question::float8 AS rate, start_time, deadline_time FROM checklist_settings ORDER BY id LIMIT 1'),
  ]);
  const st = s.rows[0] || {};
  res.json({
    questions: q.rows, people: p.rows,
    points: (st.points || []).map(Number), rate: st.rate ?? null, start_time: st.start_time || '19:00', deadline_time: st.deadline_time || '21:00',
  });
}));

async function questionRow(id) {
  const { rows } = await pool.query(
    `SELECT q.id, q.text, q.points::float8 AS points, q.employee_id, e.full_name
       FROM checklist_questions q JOIN employees e ON e.id = q.employee_id
      WHERE q.id = $1 AND q.is_active AND q.until_day IS NULL`, [id]);
  return rows[0] || null;
}

router.post('/questions', wrap('questions.add', async (req, res) => {
  const b = req.body || {};
  const employeeIds = intList(b.employee_ids);
  const readerIds = intList(b.reader_ids);
  const r = await bot('POST', '/questions', { text: b.text, points: b.points, employee_ids: employeeIds, reader_ids: readerIds });
  if (r.status < 300) {
    const who = await names(employeeIds);
    await audit.log(req.user, 'checklist.question', String(b.text || '').slice(0, 200), {
      op: 'add', points: b.points, to: who.length > 3 ? `${who.length} kishiga` : who.join(', '),
      readers: (await names(readerIds)).join(', ') || undefined, start: r.data.day,
      employee_id: employeeIds.length === 1 ? employeeIds[0] : undefined,
    });
  }
  reply(res, r);
}));

router.put('/questions/:id', wrap('questions.edit', async (req, res) => {
  const id = idOf(req);
  const before = id === null ? null : await questionRow(id);
  if (!before) return res.status(404).json({ error: "Savol topilmadi — sahifani yangilang" });
  const b = req.body || {};
  const changes = {};
  if (String(b.text || '').trim() !== before.text) changes.text = [before.text, String(b.text || '').trim()];
  if (Number(b.points) !== before.points) changes.points = [before.points, b.points];
  if (!Object.keys(changes).length) return res.status(400).json({ error: "Hech narsa o'zgarmagan" });
  const r = await bot('PUT', `/questions/${id}`, { text: b.text, points: b.points });
  if (r.status < 300) {
    await audit.log(req.user, 'checklist.question', before.text.slice(0, 200), {
      op: 'edit', to: before.full_name, employee_id: before.employee_id, changes,
    });
  }
  reply(res, r);
}));

router.delete('/questions/:id', wrap('questions.delete', async (req, res) => {
  const id = idOf(req);
  const before = id === null ? null : await questionRow(id);
  if (!before) return res.status(404).json({ error: "Savol topilmadi — sahifani yangilang" });
  const r = await bot('DELETE', `/questions/${id}`);
  if (r.status < 300) {
    await audit.log(req.user, 'checklist.question', before.text.slice(0, 200), { op: 'delete', to: before.full_name, employee_id: before.employee_id });
  }
  reply(res, r);
}));

// Tartib — audit yozilmaydi (ma'no o'zgarmaydi, faqat qaysi savol oldin so'ralishi)
router.post('/questions/:id/up', wrap('questions.up', async (req, res) => {
  const id = idOf(req);
  if (id === null) return res.status(404).json({ error: 'Topilmadi' });
  reply(res, await bot('POST', `/questions/${id}/up`));
}));

/* ---------------- Sozlamalar, rahbarlar, nazoratchilar ---------------- */

router.get('/settings', wrap('settings', async (req, res) => {
  const [s, v] = await Promise.all([bot('GET', '/settings'), bot('GET', '/viewers')]);
  if (s.status >= 300) return reply(res, s);
  if (v.status >= 300) return reply(res, v);
  res.json({ settings: s.data, ...v.data });
}));

router.put('/settings', wrap('settings.put', async (req, res) => {
  const cur = await bot('GET', '/settings');
  if (cur.status >= 300) return reply(res, cur);
  const { body, changes } = settingChanges(cur.data, req.body);
  if (!Object.keys(body).length) return res.status(400).json({ error: "Hech narsa o'zgarmagan" });
  const r = await bot('PUT', '/settings', body);
  if (r.status < 300) await audit.log(req.user, 'settings.edit', 'Checklist bot sozlamalari', { bot: 'checklist', section: 'settings', changes });
  reply(res, r);
}));

router.put('/leaders/:id', wrap('leaders', async (req, res) => {
  const id = idOf(req);
  const on = (req.body || {}).on;
  if (id === null || typeof on !== 'boolean') return res.status(400).json({ error: "So'rov buzuq" });
  const r = await bot('PUT', `/leaders/${id}`, { on });
  if (r.status < 300) {
    const [name] = await names([id]);
    await audit.log(req.user, 'settings.edit', name || `#${id}`, { bot: 'checklist', section: 'leader', on, employee_id: id });
  }
  reply(res, r);
}));

router.put('/viewers/:id', wrap('viewers', async (req, res) => {
  const id = idOf(req);
  if (id === null) return res.status(404).json({ error: 'Topilmadi' });
  const ids = intList((req.body || {}).employee_ids).filter((x) => x !== id);
  const cur = await bot('GET', '/viewers');
  if (cur.status >= 300) return reply(res, cur);
  const before = ((cur.data.viewers || []).find((v) => v.id === id) || {}).employee_ids || [];
  const { added, removed } = listDiff(before, ids);
  if (!added.length && !removed.length) return res.status(400).json({ error: "Hech narsa o'zgarmagan" });
  const r = await bot('PUT', `/viewers/${id}`, { employee_ids: ids });
  if (r.status < 300) {
    const [name] = await names([id]);
    await audit.log(req.user, 'settings.edit', name || `#${id}`, {
      bot: 'checklist', section: 'viewer', employee_id: id, added: await names(added), removed: await names(removed),
    });
  }
  reply(res, r);
}));

module.exports = router;
module.exports.settingChanges = settingChanges;
module.exports.listDiff = listDiff;
module.exports.BOT_ERRORS = BOT_ERRORS;
