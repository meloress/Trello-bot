/**
 * Boshqarish amallari (2026-12-07): panel o'zi yozmaydi — Trello botning `/api/internal/*`
 * (bot/miniapp/internal.py) orqali admin Mini App'ining o'sha handlerlari ishlaydi, shunda
 * brigada bog'lanishlari (`sync_brigade_links`) botning o'zida hisoblanadi.
 *
 * Vazifa va Checklist botlarida ham shu yo'l (`/api/internal/*` — o'z `webapp.py`sida): jarimani bekor qilish.
 *
 * Manzil va kalit — BOTS jadvalida. Lokalda RAILWAY_SERVICE_*_URL yo'q — amallar 503 (lokal QA prod botga
 * yozib qo'ymasin).
 */
const crypto = require('crypto');
const express = require('express');
const pool = require('../config/db');
const { getMemberId, TrelloLookupError } = require('../trello');
const { validate, conflicts, editFields, changeLog, DEPARTMENTS_SQL } = require('./employees');

const audit = require('../audit');
const { titleError, TITLES_SQL, setTitle } = require('../titles');

const router = express.Router();

// Har bot: manzil (BOT_INTERNAL_URL kabi qo'lda yoki Railway'ning RAILWAY_SERVICE_*_URL'i) va kalit siri.
// Trello bot — WEB_SESSION_SECRET; Vazifa/Checklist botlarida u yo'q, ularda DATABASE_URL (hamma servisda bir xil).
const BOTS = {
  trello: { url: 'BOT_INTERNAL_URL', railway: 'RAILWAY_SERVICE_TRELLO_BOT_URL', secret: 'WEB_SESSION_SECRET', name: 'Trello bot' },
  vazifa: { url: 'VAZIFA_INTERNAL_URL', railway: 'RAILWAY_SERVICE_VAZIFA_BOT_URL', secret: 'DATABASE_URL', name: 'Vazifa bot' },
  checklist: { url: 'CHECKLIST_INTERNAL_URL', railway: 'RAILWAY_SERVICE_CHECKLIST_BOT_URL', secret: 'DATABASE_URL', name: 'Checklist bot' },
};

function botUrl(b) {
  if (process.env[b.url]) return process.env[b.url].replace(/\/$/, '');
  if (process.env[b.railway]) return `https://${process.env[b.railway]}`;
  return null;
}

async function callBot(target, method, path, body) {
  const b = BOTS[target];
  const base = botUrl(b);
  if (!base) return { status: 503, data: { error: `${b.name} bilan aloqa sozlanmagan (${b.url})` } };
  const key = crypto.createHmac('sha256', process.env[b.secret] || '').update('melores-internal-api').digest('hex');
  try {
    const res = await fetch(`${base}/api/internal${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Internal-Key': key },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  } catch (err) {
    console.error(`${target} internal xatosi:`, err.message);
    return { status: 502, data: { error: `${b.name} javob bermadi. Birozdan keyin qayta urinib ko'ring.` } };
  }
}
const bot = (method, path, body) => callBot('trello', method, path, body);

const CURRENT_SQL = `
  SELECT e.id, e.full_name, e.phone_number, e.role, e.department_id, d.name AS department, d.module,
         e.brigade_id, e.trello_username, e.is_active, et.title_id, t.name AS title
  FROM employees e LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN web_employee_titles et ON et.employee_id = e.id LEFT JOIN web_titles t ON t.id = et.title_id
  WHERE e.id = $1`;

const id = (req) => (Number.isInteger(Number(req.params.id)) ? Number(req.params.id) : null);

/** Tahrirlash formasi uchun hozirgi qiymatlar (faol bo'lmagan xodim ham — qayta faollashtirish uchun). */
router.get('/employees/:id', async (req, res) => {
  try {
    const { rows: [cur] } = await pool.query(CURRENT_SQL, [id(req)]);
    if (!cur || cur.module === 'mebel') return res.status(404).json({ error: 'Xodim topilmadi' });
    res.json(cur);
  } catch (err) {
    console.error('manage/employee xatosi:', err);
    res.status(500).json({ error: "Xodimni o'qishda xatolik" });
  }
});

router.post('/employees/:id', async (req, res) => {
  try {
    const { rows: [cur] } = await pool.query(CURRENT_SQL, [id(req)]);
    if (!cur || cur.module === 'mebel') return res.status(404).json({ error: 'Xodim topilmadi' });
    const departments = (await pool.query(DEPARTMENTS_SQL)).rows;
    // yashirin bo'limdagi xodim: o'z bo'limida qolishi mumkin
    if (cur.department_id && !departments.some((d) => d.id === cur.department_id)) {
      departments.push({ id: cur.department_id, name: cur.department, brigades: [] });
    }
    const checked = validate(req.body, departments);
    if (checked.error) return res.status(400).json(checked);
    const fields = editFields(cur, checked.value);
    const titles = (await pool.query(TITLES_SQL)).rows;
    const titleId = checked.value.titleId;
    const badTitle = titleError(titleId, checked.value.role, titles);
    if (badTitle) return res.status(400).json(badTitle);
    const titleChanged = titleId !== (cur.title_id ?? null);
    if (!Object.keys(fields).length && !titleChanged) return res.status(400).json({ error: "Hech narsa o'zgarmagan" });

    let trelloMemberId = null;
    if (fields.trello_username) {
      try {
        trelloMemberId = await getMemberId(fields.trello_username);
      } catch (err) {
        if (err instanceof TrelloLookupError && err.status === 404) return res.status(400).json({ error: 'Bunday Trello username topilmadi', field: 'trello_username' });
        return res.status(502).json({ error: "Trello bilan bog'lanib bo'lmadi. Birozdan keyin qayta urinib ko'ring.", field: 'trello_username' });
      }
    }
    const conflict = await conflicts(pool, checked.value, trelloMemberId, cur.id);
    if (conflict) return res.status(409).json(conflict);

    if (Object.keys(fields).length) {
      const r = await bot('POST', `/employees/${cur.id}`, fields);
      if (r.status === 404 && fields.trello_username) return res.status(400).json({ error: 'Bunday Trello username topilmadi', field: 'trello_username' });
      if (r.status >= 300) return res.status(r.status).json({ error: r.data.error || `Bot xatosi (${r.status})` });
    }
    // Lavozim — faqat panelniki (botlar bilmaydi), shuning uchun bot muvaffaqiyatli saqlagandan keyin shu yerda yoziladi
    const changes = changeLog(cur, fields, departments);
    if (titleChanged) {
      await setTitle(pool, cur.id, titleId);
      changes.title = [cur.title || null, titles.find((t) => t.id === titleId)?.name || null];
    }
    await audit.log(req.user, 'employee.edit', cur.full_name, { employee_id: cur.id, changes });
    res.json({ ok: true, changed: [...Object.keys(fields), ...(titleChanged ? ['title'] : [])] });
  } catch (err) {
    console.error('manage/update xatosi:', err);
    res.status(500).json({ error: 'Saqlashda xatolik' });
  }
});

/** { active: true|false } — holat aniq beriladi, ikki marta bosish teskari qilib qo'ymaydi. */
router.post('/employees/:id/active', async (req, res) => {
  if (typeof req.body?.active !== 'boolean') return res.status(400).json({ error: 'active true yoki false bo\'lishi kerak' });
  const r = await bot('POST', `/employees/${id(req)}/active`, { active: req.body.active });
  if (r.status < 300) {
    const name = (await pool.query('SELECT full_name FROM employees WHERE id = $1', [id(req)]).catch(() => ({ rows: [] }))).rows[0]?.full_name;
    await audit.log(req.user, req.body.active ? 'employee.return' : 'employee.fire', name || `#${id(req)}`, { employee_id: id(req) });
  }
  res.status(r.status).json(r.status >= 300 ? { error: r.data.error || `Bot xatosi (${r.status})` } : r.data);
});

// Jarimani bekor qilish — botning o'z Mini App handleri (kpi_logs o'chadi, oylik kuni qayta hisoblanadi, xodimga xabar).
const CANCEL_ERRORS = { nothing_to_cancel: "Bu jarima allaqachon bekor qilingan yoki bekor qiladigan narsa yo'q", not_found: 'Jarima topilmadi' };
// Jurnal uchun: kimning qaysi jarimasi (bekor qilishdan oldin o'qiladi)
const PENALTY_WHAT = {
  vazifa: `SELECT e.id AS employee_id, e.full_name || ' — «' || t.title || '» vazifasi' AS what FROM vazifa_penalties p
           JOIN employees e ON e.id = p.employee_id JOIN vazifa_tasks t ON t.id = p.task_id WHERE p.id = $1`,
  checklist: `SELECT e.id AS employee_id, e.full_name || ' — ' || to_char(d.day, 'DD.MM.YYYY') || ' checklisti' AS what FROM checklist_days d
              JOIN employees e ON e.id = d.employee_id WHERE d.id = $1`,
};
function cancelRoute(target, path) {
  return async (req, res) => {
    const pid = Number(req.params.id);
    if (!Number.isInteger(pid) || pid <= 0) return res.status(400).json({ error: "Noto'g'ri id" });
    const row = (await pool.query(PENALTY_WHAT[target], [pid]).catch(() => ({ rows: [] }))).rows[0];
    const what = row?.what || `#${pid}`;
    const r = await callBot(target, 'POST', path(pid));
    // Checklist bot 404'ni matn bilan qaytaradi (JSON emas) — shuning uchun status bo'yicha ham
    const known = CANCEL_ERRORS[r.data.error] || (r.status === 404 ? CANCEL_ERRORS.not_found : null);
    if (r.status >= 300) return res.status(r.status).json({ error: known || r.data.error || `Bot xatosi (${r.status})` });
    await audit.log(req.user, 'penalty.cancel', what, { bot: target, id: pid, employee_id: row?.employee_id || null });
    res.json({ ok: true });
  };
}
router.post('/vazifa/penalties/:id/cancel', cancelRoute('vazifa', (pid) => `/penalties/${pid}/cancel`));
router.post('/checklist/days/:id/cancel', cancelRoute('checklist', (pid) => `/days/${pid}/cancel-penalty`));

module.exports = router;
module.exports.callBot = callBot;
