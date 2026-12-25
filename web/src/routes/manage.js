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
const { employeeDenied, roleNeedsSudo, FULL_ROLES } = require('../access');
const { sudoValid, SUDO_NEEDED } = require('../auth');
const { sourceOf, editable, checkScore, checkNote, manualReason, editedReason } = require('../ball');

const router = express.Router();

// Har bot: manzil (BOT_INTERNAL_URL kabi qo'lda yoki Railway'ning RAILWAY_SERVICE_*_URL'i) va kalit siri.
// Kalit siri hamma botda WEB_SESSION_SECRET (2026-12-13, audit H-1: avval Vazifa/Checklist DATABASE_URL'dan edi — baza paroli almashsa panel uzilardi).
// `merged: true` — bo'lim Trello botga ko'chgan (bot/utils/sections.py, 2026-12-11): manzil = Trello bot +
// `/vazifa` yoki `/checklist`, kalit o'sha WEB_SESSION_SECRET'dan. Botdagi bayroq bilan BIR commit'da yoqiladi.
const BOTS = {
  trello: { url: 'BOT_INTERNAL_URL', railway: 'RAILWAY_SERVICE_TRELLO_BOT_URL', secret: 'WEB_SESSION_SECRET', name: 'Trello bot' },
  vazifa: { url: 'VAZIFA_INTERNAL_URL', railway: 'RAILWAY_SERVICE_VAZIFA_BOT_URL', secret: 'WEB_SESSION_SECRET', name: 'Vazifa bot',
    merged: true, prefix: '/vazifa' },
  checklist: { url: 'CHECKLIST_INTERNAL_URL', railway: 'RAILWAY_SERVICE_CHECKLIST_BOT_URL', secret: 'WEB_SESSION_SECRET', name: 'Checklist bot',
    merged: true, prefix: '/checklist' },
};

function botUrl(b, env = process.env) {
  if (b.merged) {
    const base = botUrl(BOTS.trello, env);
    return base && base + b.prefix;
  }
  if (env[b.url]) return env[b.url].replace(/\/$/, '');
  if (env[b.railway]) return `https://${env[b.railway]}`;
  return null;
}

async function callBot(target, method, path, body, timeout = 20e3) {
  const b = BOTS[target];
  const base = botUrl(b);
  if (!base) return { status: 503, data: { error: `${b.name} bilan aloqa sozlanmagan (${b.url})` } };
  const key = crypto.createHmac('sha256', process.env[b.secret] || '').update('melores-internal-api').digest('hex');
  try {
    const res = await fetch(`${base}/api/internal${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Internal-Key': key },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  } catch (err) {
    console.error(`${target} internal xatosi:`, err.message);
    if (err.name === 'TimeoutError' && method !== 'GET') { // bot ishlayotgan bo'lishi mumkin — ko'r-ko'rona qayta bosilsa ikki marta bajariladi
      return { status: 504, data: { error: `${b.name} hali javob bermadi, lekin amal bajarilgan bo'lishi mumkin. Avval sahifani yangilab tekshiring.` } };
    }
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
    const denied = employeeDenied(req.user, cur, checked.value.role);
    if (denied) return res.status(403).json({ error: denied });
    const fields = editFields(cur, checked.value);
    if (roleNeedsSudo(cur.role, fields.role ?? cur.role) && !sudoValid(req)) return res.status(403).json(SUDO_NEEDED);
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
  let cur;
  try {
    ({ rows: [cur] } = await pool.query('SELECT id, role FROM employees WHERE id = $1', [id(req)]));
  } catch (err) { // rolini bilmasdan davom etmaymiz: admin/rahbar himoyasi chetlab o'tilardi
    console.error('manage/active xatosi:', err);
    return res.status(503).json({ error: "Baza bilan aloqa yo'q. Birozdan keyin qayta urinib ko'ring." });
  }
  if (!cur) return res.status(404).json({ error: 'Xodim topilmadi' });
  const denied = employeeDenied(req.user, cur, null);
  if (denied) return res.status(403).json({ error: denied });
  if (FULL_ROLES.includes(cur.role) && !sudoValid(req)) return res.status(403).json(SUDO_NEEDED); // admin/rahbarni bo'shatish/qaytarish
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

// Qo'lda ball — faqat admin/rahbar (access.js: 'full'). Xabar yo'q, oylik kuni surilmaydi (user, 2026-12-09).
const BALL_EMP = `SELECT e.id, e.full_name, e.is_active, d.module FROM employees e
                  LEFT JOIN departments d ON d.id = e.department_id WHERE e.id = $1`;

router.post('/ball', async (req, res) => {
  try {
    const score = checkScore(req.body?.score, false);
    const note = checkNote(req.body?.reason);
    if (score === null) return res.status(400).json({ error: "Ballni son bilan yozing (masalan 2 yoki -1,5), 0 bo'lmasin", field: 'score' });
    if (!note) return res.status(400).json({ error: 'Sababini yozing (kamida 3 harf)', field: 'reason' });
    const { rows: [emp] } = await pool.query(BALL_EMP, [Number(req.body?.employee_id) || 0]);
    if (!emp || !emp.is_active || emp.module === 'mebel') return res.status(404).json({ error: 'Xodim topilmadi' });
    const { rows: [log] } = await pool.query(
      'INSERT INTO kpi_logs (employee_id, score, reason, created_at, updated_at) VALUES ($1, $2, $3, now(), now()) RETURNING id',
      [emp.id, score, manualReason(note)]
    );
    await audit.log(req.user, 'ball.add', emp.full_name, { employee_id: emp.id, log_id: log.id, score, reason: note });
    res.json({ ok: true, id: log.id });
  } catch (err) {
    console.error('manage/ball xatosi:', err);
    res.status(500).json({ error: "Ballni yozishda xatolik" });
  }
});

/** Bor ballni o'zgartirish; 0 — yozuv o'chadi. Sabab ball matni oxiriga qo'shiladi. */
router.put('/ball/:id', async (req, res) => {
  try {
    const score = checkScore(req.body?.score, true);
    const note = checkNote(req.body?.reason);
    if (score === null) return res.status(400).json({ error: "Ballni son bilan yozing (masalan 2 yoki -1,5)", field: 'score' });
    if (!note) return res.status(400).json({ error: 'Nega o\'zgartirilayotganini yozing (kamida 3 harf)', field: 'reason' });
    const { rows: [log] } = await pool.query(
      `SELECT k.id, k.employee_id, k.score::float8 AS score, k.reason, e.full_name, d.module FROM kpi_logs k
       JOIN employees e ON e.id = k.employee_id LEFT JOIN departments d ON d.id = e.department_id WHERE k.id = $1`,
      [id(req)]
    );
    if (!log || log.module === 'mebel') return res.status(404).json({ error: 'Bu ball topilmadi — sahifani yangilang' });
    if (!editable(log.reason)) {
      const where = sourceOf(log.reason) === 'vazifa' ? "vazifa oynasidagi" : 'checklist javoblari oynasidagi';
      return res.status(409).json({ error: `Bu ballni bot o'zi hisoblaydi — uni ${where} «Jarimani bekor qilish» bilan olib tashlang` });
    }
    if (score === log.score) return res.status(400).json({ error: 'Ball o\'zgarmadi', field: 'score' });
    // Faqat biz o'qigan holatda bo'lsa yozamiz — orada kimdir o'zgartirgan bo'lsa ustidan yozilmaydi
    const same = 'id = $1 AND score = $2 AND reason = $3';
    const r = score === 0
      ? await pool.query(`DELETE FROM kpi_logs WHERE ${same}`, [log.id, log.score, log.reason])
      : await pool.query(`UPDATE kpi_logs SET score = $4, reason = $5, updated_at = now() WHERE ${same}`,
        [log.id, log.score, log.reason, score, editedReason(log.reason, log.score, score, note)]);
    if (!r.rowCount) return res.status(409).json({ error: 'Bu ball hozirgina o\'zgardi — sahifani yangilab, qayta urinib ko\'ring' });
    await audit.log(req.user, 'ball.edit', log.full_name, {
      employee_id: log.employee_id, log_id: log.id, before: log.score, after: score, reason: note, was: log.reason,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('manage/ball edit xatosi:', err);
    res.status(500).json({ error: "Ballni o'zgartirishda xatolik" });
  }
});

// Upakovka zakazini kimga topshirish (2026-12-12) — faqat admin/rahbar (access.js: 'full'). Bot yozadi va xabar beradi
// (packing_service.assign): topshirilgan zakazni Mini App'da faqat shu odamlar ko'radi, bo'sh ro'yxat = bo'limning hammasi.
// Upakovkaga biriktiriladiganlar ro'yxatida bo'lim nomi: mebel bo'limlari "Fasad seh · Shpon" bo'lib ko'rinadi
const PACKING_DEPT_NAME = "CASE WHEN d.module = 'mebel' THEN 'Fasad seh · ' || d.name ELSE d.name END";

router.get('/packing/people', async (req, res) => {
  try {
    const { rows } = await pool.query(
      // Fasad seh (mebel: Shpon/Shkurka/Kraska) ishchilari ham (2026-12-13, foydalanuvchi) — upakovka bo'limlaridan keyin
      `SELECT e.id, e.full_name AS name, e.role, ${PACKING_DEPT_NAME} AS department, e.telegram_id IS NOT NULL AS has_telegram,
              d.trello_start_list IS NOT NULL AS packing
       FROM employees e LEFT JOIN departments d ON d.id = e.department_id
       WHERE e.is_active AND e.role IN ('worker', 'brigadier')
       ORDER BY coalesce(d.trello_start_list IS NOT NULL, false) DESC, coalesce(d.module = 'mebel', false) DESC, d.name NULLS LAST, e.full_name`
    );
    res.json(rows);
  } catch (err) {
    console.error('manage/packing/people xatosi:', err);
    res.status(500).json({ error: "Xodimlarni o'qishda xatolik" });
  }
});

router.post('/packing/:id/assignees', async (req, res) => {
  const ids = req.body?.employee_ids;
  if (!Array.isArray(ids) || ids.length > 30 || !ids.every((x) => Number.isInteger(x) && x > 0)) {
    return res.status(400).json({ error: 'Xodimlarni tanlang' });
  }
  try {
    const { rows: [order] } = await pool.query(
      `SELECT o.id, o.order_number, o.kind,
              coalesce((SELECT array_agg(e.full_name ORDER BY e.full_name) FROM employees e WHERE e.id = ANY(o.assignee_ids)), '{}') AS before
       FROM packing_orders o WHERE o.id = $1`, [id(req)]);
    if (!order) return res.status(404).json({ error: 'Zakaz topilmadi' });
    const r = await bot('POST', `/packing/orders/${order.id}/assignees`, { employee_ids: ids });
    if (r.status >= 300) return res.status(r.status).json({ error: r.data.error || `Bot xatosi (${r.status})` });
    const after = ids.length ? (await pool.query('SELECT full_name FROM employees WHERE id = ANY($1) ORDER BY full_name', [ids])).rows.map((x) => x.full_name) : [];
    await audit.log(req.user, 'packing.assign', `${order.kind === 'fasad' ? 'Fasad' : 'Korpus'} ${order.order_number}`,
      { order_id: order.id, before: order.before, after });
    res.json({ ok: true, added: r.data.added || [] });
  } catch (err) {
    console.error('manage/packing/assign xatosi:', err);
    res.status(500).json({ error: 'Topshirishda xatolik' });
  }
});

// Brigadir bahosini tuzatish (2026-12-12, TZ §12.7: "admin tuzatishi mumkin") — bot `packing_service.rate(replace=True)`:
// summa sozlamadan, pul tuzatilgan oyga yoziladi.
router.post('/packing/:id/rating', async (req, res) => {
  const rating = req.body?.rating;
  if (!['bonus', 'norm', 'bad'].includes(rating)) return res.status(400).json({ error: 'Bahoni tanlang' });
  try {
    const { rows: [order] } = await pool.query(
      `SELECT o.id, o.order_number, o.kind, r.rating AS before FROM packing_orders o
       LEFT JOIN packing_ratings r ON r.order_id = o.id WHERE o.id = $1 AND o.packed_at IS NOT NULL`, [id(req)]);
    if (!order) return res.status(404).json({ error: 'Qadoqlangan zakaz topilmadi' });
    const r = await bot('POST', `/packing/orders/${order.id}/rating`, { rating, rated_by: req.user.employee_id || null });
    if (r.status >= 300) return res.status(r.status).json({ error: r.data.error || `Bot xatosi (${r.status})` });
    await audit.log(req.user, 'packing.rate', `${order.kind === 'fasad' ? 'Fasad' : 'Korpus'} ${order.order_number}`,
      { order_id: order.id, before: order.before, after: rating, amount: r.data.amount });
    res.json({ ok: true, amount: r.data.amount });
  } catch (err) {
    console.error('manage/packing/rating xatosi:', err);
    res.status(500).json({ error: "Bahoni o'zgartirishda xatolik" });
  }
});

module.exports = router;
module.exports.callBot = callBot;
module.exports.botUrl = botUrl;
module.exports.BOTS = BOTS;
module.exports.PACKING_DEPT_NAME = PACKING_DEPT_NAME;
