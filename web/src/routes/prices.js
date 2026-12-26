/**
 * «Narxlar» sahifasi (2026-12-26): narx bazasini paneldan boshqarish. Baza alohida (config/narxDb.js), jadvallari —
 * `bazis bot/narx_baza/baza.sql`: bolim, detal (narx USD, bo'sh = noma'lum), kvadrat_material, boglash (Bazis nomi -> 1C nomlari),
 * narx_tarix (o'zi yoziladi: trigger, kim — `app.kim`).
 * Huquq: ko'rish — prices, o'zgartirish — prices.manage (access.js).
 */
const express = require('express');
const db = require('../config/narxDb');
const audit = require('../audit');
const { item, section, material, link, groups, linkLog, diff } = require('../prices');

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

// Ro'yxatdagi detal: oldingi — oxirgi o'zgarishdagi eski narx (birinchi yozuvda yo'q)
const LIST = `SELECT d.id, d.nom, d.bolim, s.nom AS bolim_nomi, d.narx::float8 AS narx, d.faol, d.ozgardi::text AS ozgardi,
    h.eski::float8 AS oldingi, h.vaqt AS narx_vaqti, h.kim, (SELECT count(*)::int FROM boglash b WHERE b.plan = d.nom) AS boglangan
  FROM detal d JOIN bolim s ON s.kod = d.bolim LEFT JOIN LATERAL (SELECT eski, vaqt, kim FROM narx_tarix t WHERE t.detal_id = d.id ORDER BY t.id DESC LIMIT 1) h ON true`;

router.get('/', run(async (c) => ({
  sections: (await c.query('SELECT kod AS id, nom AS label, izoh AS hint FROM bolim ORDER BY tartib')).rows,
  items: (await c.query(`${LIST} ORDER BY d.nom`)).rows,
  materials: (await c.query(`SELECT m.nom AS id, m.nom, (SELECT count(DISTINCT b.bazis)::int FROM boglash b WHERE b.kvadrat = m.nom) AS boglangan
    FROM kvadrat_material m ORDER BY m.nom`)).rows,
  links: groups((await c.query(`SELECT ${LINK} FROM boglash ORDER BY bazis, id`)).rows),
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
/** Bo'limning ekrandagi nomi — jurnalga kod emas, shu yoziladi. */
async function sectionName(c, kod) {
  const s = await one(c, 'SELECT nom FROM bolim WHERE kod = $1', [kod]);
  if (!s) throw new Refuse(400, "Bu bo'lim o'chirilgan. Boshqasini tanlang", 'bolim');
  return s.nom;
}
async function getItem(c, id) {
  const cur = await one(c, `SELECT ${ITEM} FROM detal WHERE id = $1 FOR UPDATE`, [id]);
  if (!cur) throw new Refuse(404, "Bu detal bazada yo'q. Sahifani yangilang");
  return cur;
}

router.post('/items', run(async (c, req) => {
  const v = checked(item(req.body));
  await freeName(c, v.nom);
  const bolim = await sectionName(c, v.bolim);
  const { id } = await one(c, 'INSERT INTO detal (nom, bolim, narx) VALUES ($1, $2, $3) RETURNING id', [v.nom, v.bolim, v.narx]);
  return { id, log: ['price.add', v.nom, { section: 'item', id, ...v, bolim }] };
}));

router.put('/items/:id(\\d+)', run(async (c, req) => {
  const v = checked(item(req.body));
  const cur = await getItem(c, req.params.id);
  // Oyna ochiq turganda boshqa odam o'zgartirgan bo'lsa, uning narxi bilinmay bosilib ketmasin
  if (req.body.ozgardi !== cur.ozgardi) throw new Refuse(409, "Bu detalni hozirgina boshqa odam o'zgartirdi. Yangi narxini ko'rib, qaytadan yozing");
  await freeName(c, v.nom, cur.id);
  const changes = diff({ nom: cur.nom, bolim: cur.bolim, narx: cur.narx }, v);
  const changed = Object.keys(changes).length > 0;
  if (changes.bolim) changes.bolim = [await sectionName(c, cur.bolim), await sectionName(c, v.bolim)];
  if (changed) await c.query('UPDATE detal SET nom = $2, bolim = $3, narx = $4 WHERE id = $1', [cur.id, v.nom, v.bolim, v.narx]);
  // yangilangan qator qaytadi: ro'yxatda joyida yozilganda sahifa hamma narxni qayta so'ramaydi
  return { item: await one(c, `${LIST} WHERE d.id = $1`, [cur.id]), log: changed && ['price.edit', v.nom, { section: 'item', id: cur.id, changes }] };
}));

// Tarixi bor detal bazadan o'chmaydi (narx_tarix unga bog'langan) — «Ishlatilmaydi»ga o'tadi; hech qachon narxi bo'lmagani o'chadi.
router.delete('/items/:id(\\d+)', run(async (c, req) => {
  const cur = await getItem(c, req.params.id);
  const used = (await c.query('SELECT DISTINCT bazis FROM boglash WHERE plan = $1', [cur.nom])).rows.map((r) => `«${r.bazis}»`);
  if (used.length) throw new Refuse(409, `Avval bog'lashni o'zgartiring: bu detalga ${used.join(', ')} bog'langan`);
  const gone = await c.query('DELETE FROM detal d WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM narx_tarix h WHERE h.detal_id = d.id)', [cur.id]);
  if (!gone.rowCount) await c.query('UPDATE detal SET faol = false WHERE id = $1', [cur.id]);
  const kept = !gone.rowCount; // «Ishlatilmaydi»da qoldi — sahifa «Qaytarish»ni ko'rsatadi
  return { kept, log: ['price.delete', cur.nom, { section: 'item', id: cur.id, narx: cur.narx, kept }] };
}));

router.post('/items/:id(\\d+)/restore', run(async (c, req) => {
  const cur = await getItem(c, req.params.id);
  await c.query('UPDATE detal SET faol = true WHERE id = $1', [cur.id]);
  return { ok: true, log: ['price.restore', cur.nom, { section: 'item', id: cur.id }] };
}));

/* ---------- Bo'limlar: faqat shu bazada, 1C ga tegmaydi. Nomi almashsa detallarga tegilmaydi — ular kod bilan bog'langan ---------- */

async function getSection(c, id) {
  const cur = await one(c, 'SELECT kod, nom, izoh FROM bolim WHERE kod = $1 FOR UPDATE', [String(id || '')]);
  if (!cur) throw new Refuse(404, "Bu bo'lim endi yo'q. Sahifani yangilang");
  return cur;
}
async function freeSection(c, nom, kod = '') {
  const same = await one(c, 'SELECT nom FROM bolim WHERE lower(nom) = lower($1) AND kod <> $2', [nom, kod]);
  if (same) throw new Refuse(409, `«${same.nom}» bo'limi bor`, 'nom');
}

router.post('/sections', run(async (c, req) => {
  const v = checked(section(req.body));
  await freeSection(c, v.nom);
  const { id } = await one(c, 'INSERT INTO bolim (nom, izoh) VALUES ($1, $2) RETURNING kod AS id', [v.nom, v.izoh]);
  return { id, log: ['price.add', v.nom, { section: 'bolim', izoh: v.izoh }] };
}));

router.put('/sections', run(async (c, req) => {
  const v = checked(section(req.body));
  const cur = await getSection(c, req.body.id);
  await freeSection(c, v.nom, cur.kod);
  const changes = diff({ nom: cur.nom, izoh: cur.izoh }, v);
  if (!Object.keys(changes).length) return { id: cur.kod };
  await c.query('UPDATE bolim SET nom = $2, izoh = $3 WHERE kod = $1', [cur.kod, v.nom, v.izoh]);
  return { id: cur.kod, log: ['price.edit', v.nom, { section: 'bolim', changes }] };
}));

// Ichida ishlatiladigan detal bo'lsa o'chmaydi. «Ishlatilmaydi»dagilari tarixi bilan qoladi, ularga ham bo'lim kerak — birinchisiga o'tadi.
router.delete('/sections', run(async (c, req) => {
  const cur = await getSection(c, req.query.id);
  const { n } = await one(c, 'SELECT count(*)::int AS n FROM detal WHERE bolim = $1 AND faol', [cur.kod]);
  if (n) throw new Refuse(409, `Bu bo'limda ${n} ta detal bor. Avval ularni boshqa bo'limga o'tkazing`);
  const moved = await c.query('UPDATE detal SET bolim = (SELECT kod FROM bolim WHERE kod <> $1 ORDER BY tartib LIMIT 1) WHERE bolim = $1', [cur.kod]);
  await c.query('DELETE FROM bolim WHERE kod = $1', [cur.kod]);
  return { ok: true, log: ['price.delete', cur.nom, { section: 'bolim', moved: moved.rowCount }] };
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

/* ---------- Bog'lash: bitta Bazis nomi -> 1C'dagi bir yoki bir nechta detal. Saqlash shu nomning qatorlarini yangidan yozadi ---------- */

const LINK_COLS = ['bazis', 'kvadrat', 'plan', 'plan_kerakmas', 'birlik', 'list_m2', 'izoh'];
async function getLink(c, bazis) {
  const { rows } = await c.query(`SELECT ${LINK} FROM boglash WHERE bazis = $1 ORDER BY id FOR UPDATE`, [String(bazis || '')]);
  if (!rows.length) throw new Refuse(404, "Bu nom ro'yxatda yo'q. Sahifani yangilang");
  return groups(rows)[0];
}
async function freeBazis(c, bazis) {
  if (await one(c, 'SELECT 1 FROM boglash WHERE bazis = $1', [bazis])) throw new Refuse(409, "Bu nom ro'yxatda bor, o'shani oching", 'bazis');
}
async function writeLink(c, rows) {
  if (rows[0].kvadrat && !(await one(c, 'SELECT 1 FROM kvadrat_material WHERE nom = $1', [rows[0].kvadrat]))) throw new Refuse(400, "Bunday material yo'q. Ro'yxatdan tanlang", 'kvadrat');
  for (const [i, v] of rows.entries()) {
    if (v.plan && !(await one(c, 'SELECT 1 FROM detal WHERE nom = $1 AND faol', [v.plan]))) throw new Refuse(400, "Bunday detal yo'q. Ro'yxatdan tanlang", `plan.${i}`);
    await c.query(`INSERT INTO boglash (${LINK_COLS}) VALUES ($1, $2, $3, $4, $5, $6, $7)`, LINK_COLS.map((k) => v[k]));
  }
}

router.post('/links', run(async (c, req) => {
  const rows = checked(link(req.body));
  await freeBazis(c, rows[0].bazis);
  await writeLink(c, rows);
  return { ok: true, log: ['price.add', rows[0].bazis, { section: 'link', ...linkLog(groups(rows)[0]) }] };
}));

router.put('/links', run(async (c, req) => {
  const rows = checked(link(req.body));
  const { bazis } = rows[0];
  const cur = await getLink(c, req.body.was);
  // Har saqlashda id'lar yangilanadi: eskisi mos kelsa, oyna ochilgandan beri hech kim tegmagan
  if (String(cur.ids) !== String(req.body.ids)) throw new Refuse(409, "Bu nomni hozirgina boshqa odam o'zgartirdi. Oynani yopib, qayta oching");
  if (bazis !== cur.bazis) await freeBazis(c, bazis);
  const changes = diff(linkLog(cur), linkLog(groups(rows)[0]));
  if (!Object.keys(changes).length) return { ok: true };
  await c.query('DELETE FROM boglash WHERE bazis = $1', [cur.bazis]);
  await writeLink(c, rows);
  return { ok: true, log: ['price.edit', bazis, { section: 'link', changes }] };
}));

router.delete('/links', run(async (c, req) => {
  const cur = await getLink(c, req.query.bazis);
  await c.query('DELETE FROM boglash WHERE bazis = $1', [cur.bazis]);
  return { ok: true, log: ['price.delete', cur.bazis, { section: 'link', ...linkLog(cur) }] };
}));

module.exports = router;
