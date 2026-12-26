/**
 * «Narxlar» sahifasi (2026-12-26): narx bazasini paneldan boshqarish. Baza alohida (config/narxDb.js), jadvallari —
 * `bazis bot/narx_baza/baza.sql`: detal (narx USD, bo'sh = noma'lum), kvadrat_material, boglash (Bazis nomi -> 1C nomlari),
 * narx_tarix (o'zi yoziladi: trigger, kim — `app.kim`).
 * Huquq: ko'rish — prices, o'zgartirish — prices.manage (access.js).
 */
const express = require('express');
const db = require('../config/narxDb');
const audit = require('../audit');
const { BOLIM, item, material, link, diff } = require('../prices');

const router = express.Router();

class Refuse extends Error {
  constructor(status, message, field) { super(message); Object.assign(this, { status, field }); }
}
const DB_TEXT = {
  23505: [409, 'Bunday yozuv bazada bor'],
  23503: [409, "Tanlangan nom bazada yo'q yoki u boshqa joyda ishlatilgan. Sahifani yangilang"],
  23514: [400, "Qiymat noto'g'ri"],
};

/** Yo'l: bitta tranzaksiya; fn(client, req) javobni qaytaradi. Trigger tarixga kim o'zgartirganini `app.kim`dan oladi. */
const run = (fn) => async (req, res) => {
  if (!db) return res.status(503).json({ error: 'Narx bazasi panelga ulanmagan (NARX_DATABASE_URL)' });
  let c;
  let broken;
  try {
    c = await db.connect();
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.kim', $1, true)", [`${req.user.full_name || req.user.login} (panel)`]);
    const { log, ...out } = await fn(c, req);
    await c.query('COMMIT');
    if (log) await audit.log(req.user, ...log);
    return res.json(out);
  } catch (err) {
    await c?.query('ROLLBACK').catch((e) => { broken = e; });
    if (err instanceof Refuse) return res.status(err.status).json({ error: err.message, field: err.field });
    const known = DB_TEXT[err.code];
    if (known) return res.status(known[0]).json({ error: known[1] });
    console.error('prices xatosi:', err);
    return res.status(500).json({ error: "Narx bazasi javob bermadi. Qayta urinib ko'ring" });
  } finally {
    c?.release(broken);
  }
};
const checked = ({ value, error, field }) => { if (error) throw new Refuse(400, error, field); return value; };
const one = async (c, sql, args) => (await c.query(sql, args)).rows[0];

const ITEM = 'id, nom, bolim, narx::float8 AS narx, faol, ozgardi::text AS ozgardi';
const LINK = 'id, bazis, kvadrat, plan, plan_kerakmas, birlik, list_m2::float8 AS list_m2, izoh';

router.get('/', run(async (c) => ({
  bolimlar: BOLIM,
  // oldingi — oxirgi o'zgarishdagi eski narx (birinchi yozuvda yo'q)
  items: (await c.query(`SELECT d.id, d.nom, d.bolim, d.narx::float8 AS narx, d.faol, d.ozgardi::text AS ozgardi,
      h.eski::float8 AS oldingi, h.vaqt AS narx_vaqti, h.kim, (SELECT count(*)::int FROM boglash b WHERE b.plan = d.nom) AS boglangan
    FROM detal d LEFT JOIN LATERAL (SELECT eski, vaqt, kim FROM narx_tarix t WHERE t.detal_id = d.id ORDER BY t.id DESC LIMIT 1) h ON true
    ORDER BY d.nom`)).rows,
  materials: (await c.query(`SELECT m.nom AS id, m.nom, (SELECT count(*)::int FROM boglash b WHERE b.kvadrat = m.nom) AS boglangan
    FROM kvadrat_material m ORDER BY m.nom`)).rows,
  links: (await c.query(`SELECT ${LINK} FROM boglash ORDER BY bazis, id`)).rows,
})));

router.get('/history', run(async (c, req) => {
  const id = /^\d{1,9}$/.test(req.query.item || '') ? Number(req.query.item) : null;
  return { rows: (await c.query(`SELECT h.id, h.detal_id, d.nom, h.eski::float8 AS eski, h.yangi::float8 AS yangi, h.kim, h.vaqt
    FROM narx_tarix h JOIN detal d ON d.id = h.detal_id WHERE $1::int IS NULL OR h.detal_id = $1 ORDER BY h.id DESC LIMIT 1000`, [id])).rows };
}));

/* ---------- Detallar ---------- */

async function freeName(c, nom, id = 0) {
  const same = await one(c, 'SELECT nom, faol FROM detal WHERE lower(nom) = lower($1) AND id <> $2', [nom, id]);
  if (same) throw new Refuse(409, same.faol ? `«${same.nom}» bazada bor` : `«${same.nom}» bazada bor, u «Ishlatilmaydi» ro'yxatida. O'shani qaytaring`, 'nom');
}
async function getItem(c, id) {
  const cur = await one(c, `SELECT ${ITEM} FROM detal WHERE id = $1 FOR UPDATE`, [id]);
  if (!cur) throw new Refuse(404, "Bu detal bazada yo'q. Sahifani yangilang");
  return cur;
}

router.post('/items', run(async (c, req) => {
  const v = checked(item(req.body));
  await freeName(c, v.nom);
  const { id } = await one(c, 'INSERT INTO detal (nom, bolim, narx) VALUES ($1, $2, $3) RETURNING id', [v.nom, v.bolim, v.narx]);
  return { id, log: ['price.add', v.nom, { section: 'item', id, ...v }] };
}));

router.put('/items/:id(\\d+)', run(async (c, req) => {
  const v = checked(item(req.body));
  const cur = await getItem(c, req.params.id);
  // Oyna ochiq turganda boshqa odam o'zgartirgan bo'lsa, uning narxi bilinmay bosilib ketmasin
  if (req.body.ozgardi !== cur.ozgardi) throw new Refuse(409, "Bu detalni hozirgina boshqa odam o'zgartirdi. Oynani yopib, qayta oching");
  await freeName(c, v.nom, cur.id);
  const changes = diff({ nom: cur.nom, bolim: cur.bolim, narx: cur.narx }, v);
  if (!Object.keys(changes).length) return { ok: true };
  await c.query('UPDATE detal SET nom = $2, bolim = $3, narx = $4 WHERE id = $1', [cur.id, v.nom, v.bolim, v.narx]);
  return { ok: true, log: ['price.edit', v.nom, { section: 'item', id: cur.id, changes }] };
}));

// Tarixi bor detal bazadan o'chmaydi (narx_tarix unga bog'langan) — «Ishlatilmaydi»ga o'tadi; hech qachon narxi bo'lmagani o'chadi.
router.delete('/items/:id(\\d+)', run(async (c, req) => {
  const cur = await getItem(c, req.params.id);
  const used = (await c.query('SELECT DISTINCT bazis FROM boglash WHERE plan = $1', [cur.nom])).rows.map((r) => `«${r.bazis}»`);
  if (used.length) throw new Refuse(409, `Avval bog'lashni o'zgartiring: bu detalga ${used.join(', ')} bog'langan`);
  const gone = await c.query('DELETE FROM detal d WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM narx_tarix h WHERE h.detal_id = d.id)', [cur.id]);
  if (!gone.rowCount) await c.query('UPDATE detal SET faol = false WHERE id = $1', [cur.id]);
  return { ok: true, log: ['price.delete', cur.nom, { section: 'item', id: cur.id, narx: cur.narx, kept: !gone.rowCount }] };
}));

router.post('/items/:id(\\d+)/restore', run(async (c, req) => {
  const cur = await getItem(c, req.params.id);
  await c.query('UPDATE detal SET faol = true WHERE id = $1', [cur.id]);
  return { ok: true, log: ['price.restore', cur.nom, { section: 'item', id: cur.id }] };
}));

/* ---------- Kvadrat materiallar (kaliti — nomi; nom almashsa bog'lashlarda ham almashadi) ---------- */

async function freeMaterial(c, nom, was = '') {
  const same = await one(c, 'SELECT nom FROM kvadrat_material WHERE lower(nom) = lower($1) AND nom <> $2', [nom, was]);
  if (same) throw new Refuse(409, `«${same.nom}» bazada bor`, 'nom');
}

router.post('/materials', run(async (c, req) => {
  const { nom } = checked(material(req.body));
  await freeMaterial(c, nom);
  await c.query('INSERT INTO kvadrat_material (nom) VALUES ($1)', [nom]);
  return { ok: true, log: ['price.add', nom, { section: 'material' }] };
}));

router.put('/materials', run(async (c, req) => {
  const { nom } = checked(material(req.body));
  const was = String(req.body.was || '');
  await freeMaterial(c, nom, was);
  const r = await c.query('UPDATE kvadrat_material SET nom = $2 WHERE nom = $1', [was, nom]);
  if (!r.rowCount) throw new Refuse(404, "Bu material bazada yo'q. Sahifani yangilang");
  return { ok: true, log: was === nom ? null : ['price.edit', nom, { section: 'material', changes: { nom: [was, nom] } }] };
}));

router.delete('/materials', run(async (c, req) => {
  const nom = String(req.query.nom || '');
  const used = (await c.query('SELECT DISTINCT bazis FROM boglash WHERE kvadrat = $1', [nom])).rows.map((r) => `«${r.bazis}»`);
  if (used.length) throw new Refuse(409, `Avval bog'lashni o'zgartiring: bu materialga ${used.join(', ')} bog'langan`);
  const r = await c.query('DELETE FROM kvadrat_material WHERE nom = $1', [nom]);
  if (!r.rowCount) throw new Refuse(404, "Bu material bazada yo'q. Sahifani yangilang");
  return { ok: true, log: ['price.delete', nom, { section: 'material' }] };
}));

/* ---------- Bog'lash: Bazisdagi nom -> 1C nomlari ---------- */

const LINK_COLS = ['bazis', 'kvadrat', 'plan', 'plan_kerakmas', 'birlik', 'list_m2', 'izoh'];
async function checkLink(c, v, id = 0) {
  if (v.plan && !(await one(c, 'SELECT 1 FROM detal WHERE nom = $1 AND faol', [v.plan]))) throw new Refuse(400, "Bunday detal yo'q. Ro'yxatdan tanlang", 'plan');
  if (v.kvadrat && !(await one(c, 'SELECT 1 FROM kvadrat_material WHERE nom = $1', [v.kvadrat]))) throw new Refuse(400, "Bunday material yo'q. Ro'yxatdan tanlang", 'kvadrat');
  if (await one(c, 'SELECT 1 FROM boglash WHERE bazis = $1 AND plan IS NOT DISTINCT FROM $2 AND id <> $3', [v.bazis, v.plan, id])) {
    throw new Refuse(409, "Bu nom shu detalga allaqachon bog'langan", 'plan');
  }
}

router.post('/links', run(async (c, req) => {
  const v = checked(link(req.body));
  await checkLink(c, v);
  const { id } = await one(c, `INSERT INTO boglash (${LINK_COLS}) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, LINK_COLS.map((k) => v[k]));
  return { id, log: ['price.add', v.bazis, { section: 'link', id, ...v }] };
}));

router.put('/links/:id(\\d+)', run(async (c, req) => {
  const v = checked(link(req.body));
  const cur = await one(c, `SELECT ${LINK} FROM boglash WHERE id = $1 FOR UPDATE`, [req.params.id]);
  if (!cur) throw new Refuse(404, "Bu bog'lash bazada yo'q. Sahifani yangilang");
  const changes = diff(cur, v);
  if (!Object.keys(changes).length) return { ok: true };
  await checkLink(c, v, cur.id);
  await c.query(`UPDATE boglash SET ${LINK_COLS.map((k, i) => `${k} = $${i + 2}`)} WHERE id = $1`, [cur.id, ...LINK_COLS.map((k) => v[k])]);
  return { ok: true, log: ['price.edit', v.bazis, { section: 'link', id: cur.id, changes }] };
}));

router.delete('/links/:id(\\d+)', run(async (c, req) => {
  const cur = await one(c, `DELETE FROM boglash WHERE id = $1 RETURNING ${LINK}`, [req.params.id]);
  if (!cur) throw new Refuse(404, "Bu bog'lash bazada yo'q. Sahifani yangilang");
  return { ok: true, log: ['price.delete', cur.bazis, { section: 'link', ...cur }] };
}));

module.exports = router;
