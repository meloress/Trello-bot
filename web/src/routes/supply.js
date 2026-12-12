/**
 * Ta'minot F1 (2026-12-13, docs/superpowers/plans/2026-12-12-taminot-f1-poydevor.md): narx katalogi va ta'minot rollari.
 * O'qish — to'g'ridan-to'g'ri SQL; yozish — botning o'z servisi orqali (`/api/internal/supply/*` → supply_service):
 * narx tarixi va o'chirib bo'lmaydigan audit (supply_audit) o'sha yerda yoziladi. Huquqlar — access.js.
 */
const express = require('express');
const pool = require('../config/db');
const audit = require('../audit');
const { callBot } = require('./manage');

const router = express.Router();
const bot = (method, path, body) => callBot('trello', method, path, body);

// bot/services/supply_logic.py bilan bir xil (bot baribir o'zi tekshiradi — bu faqat ko'rsatish uchun)
const KINDS = { furnitura: 'Furnitura (zapchast)', laminat_akril: 'Laminat va akril', mdf_shpon: 'MDF va shpon',
  kromka: 'Kromka', xizmat: 'Xizmat (raspil, kromka, teshik)', boshqa: 'Boshqa' };
const UNITS = ['dona', 'm2', 'm', 'list', 'kg', 'litr', 'komplekt'];
const ROLES = { seller: 'Sotuvchi', buyer: 'Bozorchi (snabjenis)', kroychi: 'Kroychi', finance: 'Moliyachi',
  accountant: 'Buxgalter', laminat: 'Laminatchi', big_supply: 'Katta snabjenis', installer: 'Ustanovkachi',
  warehouse: 'Omborchi' };

const FIELD = { kind: 'tur', code: 'kod', name: 'nomi', unit: 'birlik', price: 'narx', supplier: 'kimdan olinadi', is_active: 'faol', note: 'izoh' };

const fail = (res, where, err) => {
  if (err.code === '42P01') return res.json({ ready: false }); // migratsiya hali qo'llanmagan
  console.error(`supply/${where} xatosi:`, err);
  return res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
};
const send = (res, r) => res.status(r.status).json(r.status < 300 ? r.data : { error: r.data.error || `Bot xatosi (${r.status})` });

router.get('/catalog', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT i.id, i.kind, i.code, i.name, i.unit, i.price::text AS price, i.supplier, i.is_active,
        i.note, i.updated_at, (SELECT max(h.created_at) FROM catalog_price_history h WHERE h.item_id = i.id) AS price_changed_at
      FROM catalog_items i ORDER BY i.kind, i.name`);
    res.json({ ready: true, items: rows, kinds: KINDS, units: UNITS });
  } catch (err) {
    fail(res, 'catalog', err);
  }
});

router.get('/catalog/:id/history', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT old_price::text, new_price::text, actor_label, created_at
      FROM catalog_price_history WHERE item_id = $1 ORDER BY created_at DESC LIMIT 100`, [Number(req.params.id)]);
    res.json(rows);
  } catch (err) {
    fail(res, 'history', err);
  }
});

async function saveItem(req, res) {
  const id = req.params.id ? Number(req.params.id) : null;
  const r = await bot('POST', id ? `/supply/catalog/${id}` : '/supply/catalog', { ...req.body, actor_label: req.user.login });
  if (r.status < 300) await audit.log(req.user, 'catalog.edit', r.data.name, { item_id: r.data.id, created: !id, fields: Object.keys(req.body || {}).map((k) => FIELD[k]).filter(Boolean) });
  send(res, r);
}
router.post('/catalog', saveItem);
router.post('/catalog/import', async (req, res) => {
  const r = await bot('POST', '/supply/catalog/import', { text: req.body?.text, actor_label: req.user.login });
  if (r.status < 300) await audit.log(req.user, 'catalog.import', 'CSV', { added: r.data.added, updated: r.data.updated, errors: r.data.errors.length });
  send(res, r);
});
router.post('/catalog/:id', saveItem);

router.get('/roles', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT e.id, e.full_name, e.role, d.name AS department,
        COALESCE(array_agg(r.role ORDER BY r.role) FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
      FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN supply_roles r ON r.employee_id = e.id
      WHERE e.is_active AND (d.module IS NULL OR d.module <> 'mebel')
      GROUP BY e.id, d.name ORDER BY e.full_name`);
    res.json({ ready: true, people: rows, roles: ROLES });
  } catch (err) {
    fail(res, 'roles', err);
  }
});

router.post('/roles/:id', async (req, res) => {
  const id = Number(req.params.id);
  const before = await pool.query('SELECT e.full_name, COALESCE(array_agg(r.role) FILTER (WHERE r.role IS NOT NULL), \'{}\') AS roles '
    + 'FROM employees e LEFT JOIN supply_roles r ON r.employee_id = e.id WHERE e.id = $1 GROUP BY e.id', [id]).then((q) => q.rows[0]);
  if (!before) return res.status(404).json({ error: 'Xodim topilmadi' });
  const r = await bot('POST', `/supply/roles/${id}`, { roles: req.body?.roles, actor_label: req.user.login });
  if (r.status < 300) {
    await audit.log(req.user, 'supply.roles', before.full_name, { employee_id: id, before: before.roles.map((x) => ROLES[x] || x), after: r.data.roles.map((x) => ROLES[x] || x) });
  }
  send(res, r);
});

module.exports = router;
