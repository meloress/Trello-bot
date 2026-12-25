/**
 * Xodim qo'shish — web paneldagi yagona yozish yo'li. Qoidalar botdagi bilan bir xil
 * (CLAUDE.md: web/ Python kodini import qila olmaydi, mantiq qo'lda takrorlanadi):
 *  - `miniapp/api/admin.create_employee`: ism, telefon, rol majburiy;
 *  - `employee_service.create_employee`: ism (registrsiz) va telefon dublikati;
 *    telefon esa oxirgi 9 raqam bo'yicha (`find_by_normalized_phone` — ro'yxatdan o'tishda
 *    bot aynan shunday taniydi, "+998 90…" va "90…" ikki xodimga tushib qolmasin);
 *  - `employee_service.sync_brigade_links` (yaratish holati): brigadir -> bo'lim brigadasi
 *    (brigadirsizini oladi yoki yaratadi) + bo'limdagi brigadasiz ishchilar unga ulanadi;
 *    ishchi -> bo'limda bitta brigada bo'lsa o'shanga.
 * Bot o'zgarsa — shu fayl ham o'zgaradi. Tekshiruv: tests/test_employee_add.js (pure qism).
 */
const express = require('express');
const pool = require('../config/db');
const { getMemberId, boardMembers, TrelloLookupError } = require('../trello');

const audit = require('../audit');
const { checkTitle, titleError, TITLES_SQL, setTitle } = require('../titles');
const { employeeDenied, roleNeedsSudo } = require('../access');
const { sudoValid, SUDO_NEEDED } = require('../auth');

const router = express.Router();

const VALID_ROLES = ['worker', 'brigadier', 'seller', 'observer', 'supervisor', 'admin'];
const PHONE_RE = /^\+?\d{7,15}$/;

const normalizePhone = (raw) => {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : digits;
};

/** Pure: forma maydonlarini tekshiradi -> { value } yoki { error, field }. */
function validate(body, departments) {
  const fullName = String(body?.full_name || '').trim().replace(/\s+/g, ' ');
  const phone = String(body?.phone_number || '').trim().replace(/[\s()-]/g, '');
  const role = String(body?.role || '').trim();
  const departmentId = body?.department_id ? Number(body.department_id) : null;
  const brigadeId = body?.brigade_id ? Number(body.brigade_id) : null;
  const trello = String(body?.trello_username || '').trim().replace(/^@/, '');
  const titleId = body?.title_id ? Number(body.title_id) : null;

  if (!fullName) return { error: 'Ism-familiyani kiriting', field: 'full_name' };
  if (fullName.length > 150) return { error: 'Ism juda uzun', field: 'full_name' }; // employees.full_name VARCHAR(150)
  if (!phone) return { error: 'Telefon raqam kerak — xodim botga shu raqam orqali kiradi', field: 'phone_number' };
  if (!PHONE_RE.test(phone) || normalizePhone(phone).length < 9) return { error: "Telefon formati noto'g'ri (masalan: +998901234567)", field: 'phone_number' };
  if (!VALID_ROLES.includes(role)) return { error: 'Rolni tanlang', field: 'role' };
  if (departmentId !== null && !departments.some((d) => d.id === departmentId)) return { error: "Bo'lim topilmadi", field: 'department_id' };
  // Ishchi bo'limsiz bo'lishi mumkin (ofis xodimi, haydovchi — Checklist/Vazifada ishlaydi, Trello ishi hisoblanmaydi).
  if (role === 'brigadier' && departmentId === null) return { error: "Brigadirga bo'lim kerak — brigada bo'lim bo'yicha tuziladi", field: 'department_id' };
  // O'zbek raqami bazada bitta ko'rinishda (+998XXXXXXXXX) — botlar oxirgi 9 raqam bo'yicha topadi, bu panel/hisobot uchun
  const d = phone.replace(/\D/g, '');
  const uz = d.length === 9 || (d.length === 12 && d.startsWith('998')) || (d.length === 10 && d.startsWith('8'));
  return { value: { fullName, phone: uz ? `+998${d.slice(-9)}` : phone, role, departmentId, brigadeId: role === 'worker' ? brigadeId : null, trello, titleId } };
}

/**
 * Pure: `sync_brigade_links`ning yaratish holati.
 * -> { brigade: {id}|{create:name}|{adopt:id}|null, linkWorkers: bool }
 */
function planBrigade({ role, departmentId, brigadeId, fullName }, department, brigades) {
  if (departmentId === null) return { brigade: null, linkWorkers: false };
  if (role === 'brigadier') {
    const orphan = brigades.find((b) => b.brigadier_id === null);
    return { brigade: orphan ? { adopt: orphan.id } : { create: `${department.name} — ${fullName}` }, linkWorkers: true };
  }
  if (role === 'worker') {
    if (brigadeId && brigades.some((b) => b.id === brigadeId)) return { brigade: { id: brigadeId }, linkWorkers: false };
    return { brigade: brigades.length === 1 ? { id: brigades[0].id } : null, linkWorkers: false };
  }
  return { brigade: null, linkWorkers: false };
}

const DEPARTMENTS_SQL = `
  SELECT d.id, d.name, d.trello_label, d.trello_start_list,
         (SELECT count(*)::int FROM employees e WHERE e.department_id = d.id AND e.is_active) AS staff,
         COALESCE((SELECT json_agg(json_build_object('id', b.id, 'name', b.name, 'brigadier_id', b.brigadier_id,
                     'brigadier', (SELECT full_name FROM employees WHERE id = b.brigadier_id)) ORDER BY b.name)
                   FROM brigades b WHERE b.department_id = d.id), '[]') AS brigades
  FROM departments d
  WHERE d.module <> 'mebel' AND NOT d.is_hidden
  ORDER BY d.name`;

router.get('/departments', async (req, res) => {
  try {
    // Faqat Nazorat Trello'ning ko'rinadigan bo'limlari: mebel ("Fasad seh") o'chirilgan (MEBEL_ENABLED=False).
    res.json((await pool.query(DEPARTMENTS_SQL)).rows);
  } catch (err) {
    console.error('employees/departments xatosi:', err);
    res.status(500).json({ error: "Bo'limlar ro'yxatini olishda xatolik" });
  }
});

/** Nazorat Trello doskasi a'zolari + kim allaqachon bog'langan (noto'g'ri odamni bog'lab qo'ymaslik uchun ro'yxatdan tanlanadi). */
router.get('/trello-members', async (req, res) => {
  try {
    const { rows: [dep] } = await pool.query(
      "SELECT trello_list_id FROM departments WHERE module = 'fasad_sex' AND trello_list_id IS NOT NULL LIMIT 1"
    );
    if (!dep) {
      res.json({ members: null, reason: "Nazorat Trello bo'limlarida Trello ro'yxati yo'q" });
      return;
    }
    const members = await boardMembers(dep.trello_list_id);
    const { rows } = await pool.query(
      'SELECT trello_member_id, full_name, is_active FROM employees WHERE trello_member_id = ANY($1)',
      [members.map((m) => m.id)]
    );
    const linked = new Map(rows.map((r) => [r.trello_member_id, r]));
    res.json({
      members: members.map((m) => ({
        id: m.id, username: m.username, full_name: m.fullName,
        linked_to: linked.get(m.id)?.full_name || null,
      })).sort((a, b) => (a.linked_to ? 1 : 0) - (b.linked_to ? 1 : 0) || a.full_name.localeCompare(b.full_name)),
    });
  } catch (err) {
    console.error('employees/trello-members xatosi:', err);
    res.json({ members: null, reason: "Trello javob bermadi — username'ni qo'lda yozing" });
  }
});

/* ---- Lavozimlar: ro'yxat (forma uchun), qo'shish va o'chirish (settings.manage) ---- */
router.get('/titles', async (req, res) => {
  try {
    res.json((await pool.query(TITLES_SQL)).rows);
  } catch (err) {
    console.error('employees/titles xatosi:', err);
    res.status(500).json({ error: "Lavozimlar ro'yxatini olishda xatolik" });
  }
});

router.post('/titles', async (req, res) => {
  try {
    const checked = checkTitle(req.body, (await pool.query(TITLES_SQL)).rows);
    if (checked.error) return res.status(400).json(checked);
    const { name, role } = checked.value;
    const { rows: [t] } = await pool.query('INSERT INTO web_titles (name, role) VALUES ($1, $2) RETURNING id, name, role', [name, role]);
    await audit.log(req.user, 'settings.edit', name, { section: 'title.add', role });
    res.status(201).json({ ...t, staff: 0 });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Bu lavozim allaqachon bor', field: 'name' });
    console.error('employees/titles.add xatosi:', err);
    res.status(500).json({ error: 'Saqlashda xatolik' });
  }
});

// O'chirilsa xodimlar o'z rolida qoladi, faqat lavozim nomi yo'qoladi (CASCADE web_employee_titles'ni tozalaydi)
router.delete('/titles/:id', async (req, res) => {
  try {
    const { rows: [t] } = await pool.query(`${TITLES_SQL.replace('ORDER BY t.name', 'WHERE t.id = $1')}`, [Number(req.params.id) || 0]);
    if (!t) return res.status(404).json({ error: 'Lavozim topilmadi' });
    await pool.query('DELETE FROM web_titles WHERE id = $1', [t.id]);
    await audit.log(req.user, 'settings.edit', t.name, { section: 'title.delete', role: t.role, staff: t.staff });
    res.json({ ok: true });
  } catch (err) {
    console.error('employees/titles.delete xatosi:', err);
    res.status(500).json({ error: "O'chirishda xatolik" });
  }
});

router.post('/', async (req, res) => {
  const departments = (await pool.query(DEPARTMENTS_SQL).catch(() => ({ rows: [] }))).rows;
  const checked = validate(req.body, departments);
  if (checked.error) {
    res.status(400).json(checked);
    return;
  }
  const v = checked.value;
  const denied = employeeDenied(req.user, null, v.role);
  if (denied) return res.status(403).json({ error: denied });
  if (roleNeedsSudo(null, v.role) && !sudoValid(req)) return res.status(403).json(SUDO_NEEDED); // yangi admin/rahbar
  let titles;
  try {
    titles = v.titleId === null ? [] : (await pool.query(TITLES_SQL)).rows;
  } catch (err) {
    console.error('employees/create titles xatosi:', err);
    return res.status(500).json({ error: "Saqlashda xatolik" });
  }
  const badTitle = titleError(v.titleId, v.role, titles);
  if (badTitle) return res.status(400).json(badTitle);

  let trelloMemberId = null;
  if (v.trello) {
    try {
      trelloMemberId = await getMemberId(v.trello);
    } catch (err) {
      if (err instanceof TrelloLookupError && err.status === 404) {
        res.status(400).json({ error: 'Bunday Trello username topilmadi', field: 'trello_username' });
        return;
      }
      console.error('Trello lookup xatosi:', err);
      res.status(502).json({ error: "Trello bilan bog'lanib bo'lmadi. Birozdan keyin qayta urinib ko'ring yoki Trello'siz saqlang.", field: 'trello_username' });
      return;
    }
  }

  let client;
  try {
    client = await pool.connect();
  } catch (err) {
    console.error('employees/create ulanish xatosi:', err);
    return res.status(500).json({ error: "Saqlashda xatolik" });
  }
  let failed;
  try {
    await client.query('BEGIN');
    const result = await insertEmployee(client, v, trelloMemberId, departments);
    if (result.error) {
      await client.query('ROLLBACK');
      res.status(409).json(result);
      return;
    }
    if (v.titleId !== null) await setTitle(client, result.id, v.titleId);
    await client.query('COMMIT');
    const department = departments.find((d) => d.id === v.departmentId)?.name || null;
    const title = titles.find((t) => t.id === v.titleId)?.name;
    await audit.log(req.user, 'employee.add', v.fullName, { employee_id: result.id, role: v.role, department, title });
    res.status(201).json(result);
  } catch (err) {
    failed = err;
    await client.query('ROLLBACK').catch(() => {});
    console.error('employees/create xatosi:', err);
    res.status(500).json({ error: "Xodim qo'shishda xatolik" });
  } finally {
    client.release(failed); // xatodan keyin ulanish yopiladi: ochiq tranzaksiyali ulanish boshqa so'rovga tushmasin
  }
});

/** Ism, telefon (oxirgi 9 raqam) yoki Trello akkaunt boshqa xodimda bormi. excludeId — tahrirlanayotgan xodimning o'zi. */
async function conflicts(client, { fullName, phone }, trelloMemberId, excludeId = 0) {
  const dupName = await client.query('SELECT full_name FROM employees WHERE lower(full_name) = lower($1) AND id <> $2', [fullName, excludeId]);
  if (dupName.rows.length) return { error: `"${dupName.rows[0].full_name}" ismli xodim allaqachon bor`, field: 'full_name' };

  const dupPhone = await client.query(
    "SELECT full_name FROM employees WHERE right(regexp_replace(coalesce(phone_number, ''), '\\D', '', 'g'), 9) = $1 AND id <> $2",
    [normalizePhone(phone), excludeId]
  );
  if (dupPhone.rows.length) return { error: `Bu raqam ${dupPhone.rows[0].full_name}ga yozilgan`, field: 'phone_number' };

  if (trelloMemberId) {
    const dupTrello = await client.query('SELECT full_name FROM employees WHERE trello_member_id = $1 AND id <> $2', [trelloMemberId, excludeId]);
    if (dupTrello.rows.length) return { error: `Bu Trello akkaunt ${dupTrello.rows[0].full_name}ga bog'langan`, field: 'trello_username' };
  }
  return null;
}

/**
 * Pure: tahrirlash formasidan (validate() qiymati) botga yuboriladigan maydonlar — faqat o'zgarganlari,
 * chunki botning update_employee berilgan har bir maydonga ta'sir qiladi (bo'lim berilsa brigada qayta bog'lanadi).
 */
function editFields(cur, v) {
  const digits = (x) => String(x || '').replace(/\D/g, '');
  const f = {};
  if (v.fullName !== cur.full_name) f.full_name = v.fullName;
  if (digits(v.phone) !== digits(cur.phone_number)) f.phone_number = v.phone;
  if (v.role !== cur.role) f.role = v.role;
  if (v.departmentId !== cur.department_id) f.department_id = v.departmentId;
  if (v.brigadeId && v.brigadeId !== cur.brigade_id) f.brigade_id = v.brigadeId;
  if (v.trello.toLowerCase() !== String(cur.trello_username || '').toLowerCase()) f.trello_username = v.trello || null;
  return f;
}

/** Jurnal uchun: editFields natijasi -> { maydon: [eski, yangi] }; bo'lim/brigada id emas, nomi bilan. */
function changeLog(cur, fields, departments) {
  const brigades = departments.flatMap((d) => d.brigades || []);
  const name = (list, id) => list.find((x) => x.id === id)?.name || null;
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'department_id') out.department = [cur.department || null, name(departments, v)];
    else if (k === 'brigade_id') out.brigade = [name(brigades, cur.brigade_id), name(brigades, v)];
    else out[k] = [cur[k] ?? null, v];
  }
  return out;
}

/** Tranzaksiya ichida: dublikatlar, INSERT, brigada. Chaqiruvchi COMMIT/ROLLBACK qiladi. */
async function insertEmployee(client, v, trelloMemberId, departments) {
  const conflict = await conflicts(client, v, trelloMemberId);
  if (conflict) return conflict;

  const department = departments.find((d) => d.id === v.departmentId) || null;
  const plan = planBrigade(v, department, department?.brigades || []);

  const now = new Date();
  const nextPayment = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15)); // Python modeli defaulti, DB'da emas
  const { rows: [emp] } = await client.query(
    `INSERT INTO employees (full_name, phone_number, role, department_id, trello_username, trello_member_id, next_payment_date, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, true) RETURNING id`,
    [v.fullName, v.phone, v.role, v.departmentId, trelloMemberId ? v.trello : null, trelloMemberId, nextPayment]
  );

  let brigadeId = plan.brigade?.id || null;
  if (plan.brigade?.adopt) {
    brigadeId = plan.brigade.adopt;
    await client.query('UPDATE brigades SET brigadier_id = $1, updated_at = now() WHERE id = $2', [emp.id, brigadeId]);
  } else if (plan.brigade?.create) {
    ({ rows: [{ id: brigadeId }] } = await client.query(
      'INSERT INTO brigades (name, department_id, brigadier_id) VALUES ($1, $2, $3) RETURNING id',
      [plan.brigade.create, v.departmentId, emp.id]
    ));
  }
  let linked = 0;
  if (plan.linkWorkers) {
    linked = (await client.query(
      "UPDATE employees SET brigade_id = $1, updated_at = now() WHERE department_id = $2 AND role = 'worker' AND brigade_id IS NULL",
      [brigadeId, v.departmentId]
    )).rowCount;
  }
  if (brigadeId) await client.query('UPDATE employees SET brigade_id = $1 WHERE id = $2', [brigadeId, emp.id]);

  const brigade = brigadeId ? (await client.query('SELECT name FROM brigades WHERE id = $1', [brigadeId])).rows[0].name : null;
  return { id: emp.id, full_name: v.fullName, brigade, brigade_created: Boolean(plan.brigade?.create), workers_linked: linked };
}

module.exports = router;
module.exports.validate = validate;
module.exports.planBrigade = planBrigade;
module.exports.normalizePhone = normalizePhone;
module.exports.insertEmployee = insertEmployee;
module.exports.conflicts = conflicts;
module.exports.editFields = editFields;
module.exports.changeLog = changeLog;
module.exports.DEPARTMENTS_SQL = DEPARTMENTS_SQL;
