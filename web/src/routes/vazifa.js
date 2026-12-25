/**
 * Vazifa bot — paneldan vazifa berish, boshqarish, sozlamalar (2026-12-09, foydalanuvchi: "botdan emas butun
 * web paneldan"). Panel o'zi yozmaydi: Vazifa botning `/api/internal/*` (panel.py) — chatdagi tugmalar bilan
 * AYNAN bir kod (actions.py): xabarlar, ball, guruh. Vazifa panel loginiga bog'langan xodim nomidan beriladi.
 */
const express = require('express');
const pool = require('../config/db');
const audit = require('../audit');
const { callBot } = require('./manage');

const router = express.Router();
const bot = (method, path, body, timeout) => callBot('vazifa', method, path, body, timeout);

const BOT_ERRORS = {
  forbidden: "Vazifa bot so'rovni rad etdi", bad_json: "So'rov buzuq", admin_only: "Vazifa bot so'rovni rad etdi",
  not_found: 'Topilmadi',
  bad_refuse_window_min: "Rad etish vaqti 0–1440 daqiqa bo'lsin",
  bad_warn_before_min: "Ogohlantirish 0–1440 daqiqa bo'lsin",
  bad_overdue_repeat_hours: "Qayta eslatma 0–72 soat bo'lsin",
  bad_review_remind_hours: "Tekshiruv eslatmasi 0–72 soat bo'lsin",
  bad_deadline_presets: "Muddat tugmalari 1–8 ta, masalan: +2h, +30m, today 18:00, tomorrow 12:00",
  bad_stats_times: "Statistika vaqti 0–4 ta, masalan: 09:00, 18:00",
};
const NO_EMPLOYEE = "Loginingiz xodimga bog'lanmagan — vazifa kimning nomidan berilishini bilmaymiz. "
  + "Adminga ayting: «Panelga kirish»da loginni xodimga bog'lasin.";

function reply(res, r) {
  if (r.status < 300) return res.status(r.status).json(r.data);
  const e = r.data && r.data.error;
  res.status(r.status).json({ error: BOT_ERRORS[e] || e || `Vazifa bot xatosi (${r.status})` });
}
const wrap = (name, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error(`vazifa/${name} xatosi:`, err);
    res.status(500).json({ error: 'Saqlashda xatolik' });
  }
};
const taskId = (req) => (/^\d+$/.test(req.params.id) ? Number(req.params.id) : null);
const SETTING_KEYS = ['refuse_window_min', 'deadline_presets', 'warn_before_min', 'overdue_repeat_hours',
  'review_remind_hours', 'stats_times'];

/** Vazifa nomi + ijrochilar — audit yozuvi o'qiladigan bo'lsin. */
async function taskInfo(id) {
  const { rows } = await pool.query(
    `SELECT t.title, string_agg(e.full_name, ', ' ORDER BY e.full_name) AS who
       FROM vazifa_tasks t
       LEFT JOIN vazifa_assignees a ON a.task_id = t.id AND a.removed_at IS NULL
       LEFT JOIN employees e ON e.id = a.employee_id
      WHERE t.id = $1 GROUP BY t.id`, [id]);
  return rows[0] || null;
}

router.get('/options', wrap('options', async (req, res) => reply(res, await bot('GET', '/options'))));

router.post('/tasks', wrap('create', async (req, res) => {
  if (!req.user.employee_id) return res.status(409).json({ error: NO_EMPLOYEE });
  const b = req.body || {};
  // Botda ham «Barchaga» faqat admin/rahbarda (logic.MANAGER_ROLES)
  if (b.dep === 'all' && !req.user.rights.full) return res.status(403).json({ error: "«Barchaga» faqat admin va rahbarda" });
  const body = {
    actor_id: req.user.employee_id, title: b.title, text: b.text, dep: b.dep, assignee_id: b.assignee_id, picks: b.picks,
    deadline: b.deadline, penalty_ball: b.penalty_ball, penalty_sum: b.penalty_sum, file: b.file || undefined,
  };
  const r = await bot('POST', '/tasks', body, 180e3); // ko'p odamga: bot birma-bir yaratib, har biriga xabar yuboradi
  if (r.status === 201) {
    const ids = r.data.ids || [];
    // bir nechta ijrochi (picks) yoki eski shakl (assignee_id) — auditda ismlari
    const who = b.dep === 'all' ? [] : (Array.isArray(b.picks) ? b.picks.map((x) => x && x.assignee_id) : [b.assignee_id])
      .filter(Number.isInteger);
    let to = b.dep === 'all' ? `barchaga (${ids.length} kishi)` : null;
    if (!to && who.length) {
      const { rows } = await pool.query('SELECT id, full_name FROM employees WHERE id = ANY($1::int[])', [who]);
      const names = new Map(rows.map((r) => [r.id, r.full_name]));
      to = who.map((id) => names.get(id)).filter(Boolean).join(', ') || null;
    }
    await audit.log(req.user, 'vazifa.create', String(b.title || '').slice(0, 200), {
      task_ids: ids, to, employee_id: who.length === 1 ? who[0] : undefined,
      deadline: b.deadline, penalty_ball: b.penalty_ball, penalty_sum: b.penalty_sum, file: b.file ? b.file.name : undefined,
    });
  }
  reply(res, r);
}));

const CONTROLS = {
  approve: () => ({}),
  back: (b) => ({ reason: b.reason }),
  cancel: (b) => ({ reason: b.reason }),
  deadline: (b) => ({ deadline: b.deadline }),
  reassign: (b) => ({ dep: b.dep, employee_id: b.employee_id }),
};
for (const [action, pick] of Object.entries(CONTROLS)) {
  router.post(`/tasks/:id/${action}`, wrap(action, async (req, res) => {
    const id = taskId(req);
    if (id === null) return res.status(404).json({ error: 'Topilmadi' });
    if (!req.user.employee_id) return res.status(409).json({ error: NO_EMPLOYEE });
    const before = await taskInfo(id);
    const extra = pick(req.body || {});
    const r = await bot('POST', `/tasks/${id}/${action}`, { actor_id: req.user.employee_id, ...extra });
    if (r.status < 300) {
      const details = { task_id: id, action, ...extra, who: before && before.who };
      if (action === 'reassign' && Number.isInteger(extra.employee_id)) {
        const { rows } = await pool.query('SELECT full_name FROM employees WHERE id = $1', [extra.employee_id]);
        details.to = rows[0] ? rows[0].full_name : null;
      }
      await audit.log(req.user, 'vazifa.control', `#${id} ${before ? before.title : ''}`.trim(), details);
    }
    reply(res, r);
  }));
}

// --- Sozlamalar va guruhlar (Mini App'ning admin handlerlari) ---
router.get('/settings', wrap('settings', async (req, res) => {
  const [s, g] = await Promise.all([bot('GET', '/settings'), bot('GET', '/groups')]);
  if (s.status >= 300) return reply(res, s);
  if (g.status >= 300) return reply(res, g);
  res.json({ settings: s.data, groups: g.data });
}));

router.put('/settings', wrap('settings.put', async (req, res) => {
  const cur = await bot('GET', '/settings');
  if (cur.status >= 300) return reply(res, cur);
  const body = {};
  const changes = {};
  for (const k of SETTING_KEYS) {
    if (!(k in (req.body || {}))) continue;
    if (JSON.stringify(req.body[k]) === JSON.stringify(cur.data[k])) continue;
    body[k] = req.body[k];
    changes[k] = [cur.data[k], req.body[k]];
  }
  if (!Object.keys(body).length) return res.status(400).json({ error: "Hech narsa o'zgarmagan" });
  const r = await bot('PUT', '/settings', body);
  if (r.status < 300) await audit.log(req.user, 'settings.edit', 'Vazifa bot sozlamalari', { bot: 'vazifa', section: 'settings', changes });
  reply(res, r);
}));

router.delete('/groups/:id', wrap('groups.delete', async (req, res) => {
  const id = taskId(req);
  if (id === null) return res.status(404).json({ error: 'Topilmadi' });
  const g = await bot('GET', '/groups');
  if (g.status >= 300) return reply(res, g);
  const group = (g.data || []).find((x) => x.id === id);
  if (!group) return res.status(404).json({ error: 'Guruh topilmadi — sahifani yangilang' });
  const r = await bot('DELETE', `/groups/${id}`);
  if (r.status < 300) {
    await audit.log(req.user, 'settings.edit', group.title, { bot: 'vazifa', section: 'group.delete', department: group.department });
  }
  reply(res, r);
}));

module.exports = router;
