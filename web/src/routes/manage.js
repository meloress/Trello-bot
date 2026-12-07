/**
 * Boshqarish amallari (2026-12-07): panel o'zi yozmaydi — Trello botning `/api/internal/*`
 * (bot/miniapp/internal.py) orqali admin Mini App'ining o'sha handlerlari ishlaydi, shunda
 * brigada bog'lanishlari (`sync_brigade_links`) botning o'zida hisoblanadi.
 *
 * Bot manzili: BOT_INTERNAL_URL, bo'lmasa Railway'ning RAILWAY_SERVICE_TRELLO_BOT_URL. Lokalda ikkalasi
 * ham yo'q — amallar 503 (lokal QA prod botga yozib qo'ymasin). Kalit: HMAC(WEB_SESSION_SECRET).
 */
const crypto = require('crypto');
const express = require('express');
const pool = require('../config/db');
const { requireAuth } = require('../auth');
const { getMemberId, TrelloLookupError } = require('../trello');
const { validate, conflicts, editFields, DEPARTMENTS_SQL } = require('./employees');

const router = express.Router();
router.use(requireAuth);

function botUrl() {
  if (process.env.BOT_INTERNAL_URL) return process.env.BOT_INTERNAL_URL.replace(/\/$/, '');
  if (process.env.RAILWAY_SERVICE_TRELLO_BOT_URL) return `https://${process.env.RAILWAY_SERVICE_TRELLO_BOT_URL}`;
  return null;
}

async function bot(method, path, body) {
  const base = botUrl();
  if (!base) return { status: 503, data: { error: 'Bot bilan aloqa sozlanmagan (BOT_INTERNAL_URL)' } };
  const key = crypto.createHmac('sha256', process.env.WEB_SESSION_SECRET).update('melores-internal-api').digest('hex');
  try {
    const res = await fetch(`${base}/api/internal${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Internal-Key': key },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  } catch (err) {
    console.error('bot internal xatosi:', err.message);
    return { status: 502, data: { error: "Trello bot javob bermadi. Birozdan keyin qayta urinib ko'ring." } };
  }
}

const CURRENT_SQL = `
  SELECT e.id, e.full_name, e.phone_number, e.role, e.department_id, d.name AS department, d.module,
         e.brigade_id, e.trello_username, e.is_active
  FROM employees e LEFT JOIN departments d ON d.id = e.department_id WHERE e.id = $1`;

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
    if (!Object.keys(fields).length) return res.status(400).json({ error: "Hech narsa o'zgarmagan" });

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

    const r = await bot('POST', `/employees/${cur.id}`, fields);
    if (r.status === 404 && fields.trello_username) return res.status(400).json({ error: 'Bunday Trello username topilmadi', field: 'trello_username' });
    if (r.status >= 300) return res.status(r.status).json({ error: r.data.error || `Bot xatosi (${r.status})` });
    res.json({ ok: true, changed: Object.keys(fields) });
  } catch (err) {
    console.error('manage/update xatosi:', err);
    res.status(500).json({ error: 'Saqlashda xatolik' });
  }
});

/** { active: true|false } — holat aniq beriladi, ikki marta bosish teskari qilib qo'ymaydi. */
router.post('/employees/:id/active', async (req, res) => {
  if (typeof req.body?.active !== 'boolean') return res.status(400).json({ error: 'active true yoki false bo\'lishi kerak' });
  const r = await bot('POST', `/employees/${id(req)}/active`, { active: req.body.active });
  res.status(r.status).json(r.status >= 300 ? { error: r.data.error || `Bot xatosi (${r.status})` } : r.data);
});

module.exports = router;
