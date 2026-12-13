/**
 * Upakovka sozlamalari (2026-12-12, Upakovka_modul_TZ.md §9): narxlar, muddat bonusi/jarimasi, brigadir bahosi summalari,
 * sifat nazorati ro'yxati, Trello listlari va kim upakovkachi — tur (fasad / korpus) bo'yicha `packing_settings`.
 *
 * Bu jadvalni bot faqat o'qiydi (har safar bazadan, keshsiz), boshqa narsani qayta hisoblamaydi — shuning uchun web
 * to'g'ridan-to'g'ri yozadi (qo'lda ball kabi). Start listi esa bo'lim maydoni (`departments.trello_start_list`) — u botning
 * o'z yo'li orqali (`/api/internal/departments/{id}`, Sozlamalardagi bo'lim tahriri bilan bir xil).
 * Huquq: narx va listlar — settings.manage, upakovkachilar — packing.manage (access.js).
 */
const express = require('express');
const pool = require('../config/db');
const audit = require('../audit');
const { callBot, PACKING_DEPT_NAME } = require('./manage');
const { settingsChanges } = require('../packing');

const router = express.Router();
const bot = (method, path, body) => callBot('trello', method, path, body);
const KINDS = ['fasad', 'korpus'];
const LABEL = { fasad: 'Fasad upakovka', korpus: 'Korpus upakovka' };

// Bo'lim turi botdagi kabi: start-listi bor (yoki nomida "upakovka"), nomida "fasad" bo'lsa — fasad.
const DEPTS_SQL = `SELECT d.id, d.name, d.trello_start_list, CASE WHEN d.name ILIKE '%fasad%' THEN 'fasad' ELSE 'korpus' END AS kind
  FROM departments d WHERE d.module = 'fasad_sex' AND (d.trello_start_list IS NOT NULL OR d.name ILIKE '%upakovka%')
  ORDER BY (d.trello_start_list IS NOT NULL) DESC, d.id`;

async function load() {
  const [settings, depts, people] = await Promise.all([
    pool.query('SELECT * FROM packing_settings').then((r) => r.rows),
    pool.query(DEPTS_SQL).then((r) => r.rows),
    pool.query(`SELECT e.id, e.full_name AS name, e.role, ${PACKING_DEPT_NAME} AS department, e.telegram_id IS NOT NULL AS has_telegram
                FROM employees e LEFT JOIN departments d ON d.id = e.department_id
                WHERE e.is_active AND e.role IN ('worker', 'brigadier')
                ORDER BY coalesce(d.module = 'mebel', false) DESC, d.name NULLS LAST, e.full_name`).then((r) => r.rows),
  ]);
  return Object.fromEntries(KINDS.map((kind) => {
    const s = settings.find((x) => x.kind === kind) || null;
    const dept = depts.find((d) => d.kind === kind) || null;
    return [kind, { settings: s, department: dept, packers: s ? people.filter((p) => s.packer_ids.includes(p.id)) : [] }];
  }).concat([['people', people]]));
}

router.get('/settings', async (req, res) => {
  try {
    res.json(await load());
  } catch (err) {
    if (err.code === '42P01') return res.json({ ready: false }); // migratsiya hali qo'llanmagan
    console.error('packing/settings xatosi:', err);
    res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
  }
});

router.post('/settings/:kind', async (req, res) => {
  const { kind } = req.params;
  if (!KINDS.includes(kind)) return res.status(404).json({ error: 'Topilmadi' });
  try {
    const data = await load();
    const cur = data[kind].settings;
    if (!cur) return res.status(404).json({ error: 'Sozlama topilmadi' });
    const { changes, error } = settingsChanges(req.body || {}, cur);
    if (error) return res.status(400).json({ error });
    const dept = data[kind].department;
    const startList = req.body?.start_list === undefined ? undefined : String(req.body.start_list || '').trim().toLowerCase().slice(0, 255) || null;
    const startChanged = startList !== undefined && dept && startList !== (dept.trello_start_list || null);
    if (startList !== undefined && !dept) return res.status(409).json({ error: `«${LABEL[kind]}» bo'limi yo'q — avval Sozlamalar → Bo'limlarda yarating` });
    if (!Object.keys(changes).length && !startChanged) return res.json({ ok: true, changed: false });
    if (startChanged) {
      const r = await bot('POST', `/departments/${dept.id}`, { trello_start_list: startList });
      if (r.status >= 300) return res.status(r.status).json({ error: r.data.error || `Bot xatosi (${r.status})` });
    }
    const keys = Object.keys(changes);
    if (keys.length) {
      await pool.query(
        `UPDATE packing_settings SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE kind = $1`,
        [kind, ...keys.map((k) => (k === 'checklist' ? JSON.stringify(changes[k]) : changes[k]))]);
    }
    const diff = Object.fromEntries(keys.map((k) => [k, [cur[k], changes[k]]]));
    if (startChanged) diff.start_list = [dept.trello_start_list, startList];
    await audit.log(req.user, 'packing.settings', LABEL[kind], { kind, changes: diff });
    res.json({ ok: true, changed: true });
  } catch (err) {
    console.error('packing/settings/save xatosi:', err);
    res.status(500).json({ error: 'Saqlashda xatolik' });
  }
});

// Kim shu turning upakovkachisi (bo'limidan qat'i nazar; TZ §7 "har qanday foydalanuvchini"). Faol ishchi/brigadir.
router.post('/packers/:kind', async (req, res) => {
  const { kind } = req.params;
  if (!KINDS.includes(kind)) return res.status(404).json({ error: 'Topilmadi' });
  const ids = req.body?.employee_ids;
  if (!Array.isArray(ids) || ids.length > 100 || !ids.every((x) => Number.isInteger(x) && x > 0)) {
    return res.status(400).json({ error: 'Xodimlarni tanlang' });
  }
  try {
    const data = await load();
    const cur = data[kind].settings;
    if (!cur) return res.status(404).json({ error: 'Sozlama topilmadi' });
    const allowed = new Set(data.people.map((p) => p.id));
    const unique = [...new Set(ids)];
    if (!unique.every((x) => allowed.has(x))) return res.status(400).json({ error: 'Faqat faol ishchi yoki brigadir upakovkachi bo\'ladi' });
    const name = (x) => data.people.find((p) => p.id === x)?.name || `#${x}`;
    await pool.query('UPDATE packing_settings SET packer_ids = $2, updated_at = now() WHERE kind = $1', [kind, unique]);
    await audit.log(req.user, 'packing.packers', LABEL[kind], {
      kind, before: cur.packer_ids.map(name), after: unique.map(name),
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('packing/packers xatosi:', err);
    res.status(500).json({ error: 'Saqlashda xatolik' });
  }
});

module.exports = router;
