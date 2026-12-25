/**
 * Panel loginlari (2026-12-07): o'z profili (/api/me*), loginlarni boshqarish (/api/users*, `users.manage`)
 * va "kim nima qildi" jurnali (/api/audit). Ruxsat — server.js'dagi guard + canManage (o'zida yo'q ruxsatni bera olmaydi).
 */
const express = require('express');
const pool = require('../config/db');
const audit = require('../audit');
const { setSession, publicUser, USER_SQL, COOKIE_NAME, needs2fa, backupLeft, replaceBackupCodes, stepUp, notifyOwner, lockLeft, recordFail, refundFail, setTrust, requireSudo, startSudo } = require('../auth');
const { PAGES, ACTIONS, TEMPLATES, rightsOf, can, canManage, normLogin, hashPassword, verifyPassword, passwordProblem } = require('../access');
const { cleanName, parsePhoto, seesOthers } = require('../face');
const { parseRange } = require('./analytics');

const router = express.Router();
const known = (list, all) => [...new Set((Array.isArray(list) ? list : []).filter((x) => all.some((k) => k.id === x)))];
const badPassword = (pw, who) => passwordProblem(pw, who);
const wrap = (name, fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    console.error(`${name} xatosi:`, err);
    res.status(500).json({ error: 'Xatolik yuz berdi. Qayta urinib ko\'ring.' });
  }
};

/* ---------- O'z profili ---------- */

const departmentNames = async () => Object.fromEntries((await pool.query('SELECT id, name FROM departments')).rows.map((d) => [d.id, d.name]));
/** Login nima qildi (30) va qachon kirdi (10). id yo'q — zaxira kirish (jurnalda user_id NULL, login 'admin'). */
async function ownHistory(userId) {
  const [where, args] = userId ? ['a.user_id = $1', [userId]] : ["a.user_id IS NULL AND a.login = 'admin'", []];
  const [did, logins] = await Promise.all([
    pool.query(`SELECT a.id, a.at, a.action, a.target, a.details FROM web_audit_log a
                WHERE ${where} AND a.action NOT IN ('login', 'login.fail') ORDER BY a.at DESC LIMIT 30`, args),
    pool.query(`SELECT a.id, a.at, a.action, a.details FROM web_audit_log a
                WHERE ${where} AND a.action = 'login' ORDER BY a.at DESC LIMIT 10`, args),
  ]);
  return { did: did.rows, logins: logins.rows };
}

router.get('/me', wrap('me', async (req, res) => {
  const [history, departments] = await Promise.all([ownHistory(req.user.id), departmentNames()]);
  const me = { ...publicUser(req.user), catalog: { pages: PAGES, actions: ACTIONS }, history, departments }; // profilda nomlari bilan
  me.two_factor = needs2fa(req.user);
  me.backup_codes_left = me.two_factor ? await backupLeft(req.user.id) : null; // null — jadval hali yo'q
  const { rows: [r] } = await pool.query(
    `SELECT w.last_login_at, e.id AS emp_id, e.full_name AS emp_name, e.role AS emp_role
     FROM web_users w LEFT JOIN employees e ON e.id = w.employee_id WHERE w.id = $1`, [req.user.id]
  );
  res.json({ ...me, last_login_at: r?.last_login_at || null, employee: r?.emp_id ? { id: r.emp_id, full_name: r.emp_name, role: r.emp_role } : null });
}));

/** O'ziga ism va/yoki rasm qo'yish (faqat o'ziga). null — asl ismga qaytish / rasmni o'chirish. Login va full_name tegilmaydi. */
router.post('/me/profile', wrap('me/profile', async (req, res) => {
  const b = req.body || {};
  const sets = [];
  const vals = [req.user.id];
  const changed = {};
  if ('display_name' in b) {
    const n = cleanName(b.display_name);
    if (n.error) return res.status(400).json({ error: n.error, field: 'display_name' });
    const value = n.value === req.user.full_name ? null : n.value;
    if (value !== (req.user.display_name || null)) {
      vals.push(value);
      sets.push(`display_name = $${vals.length}`);
      changed.display_name = [req.user.display_name || null, value];
    }
  }
  if ('photo' in b) {
    const p = parsePhoto(b.photo);
    if (p.error) return res.status(400).json({ error: p.error, field: 'photo' });
    vals.push(p.value);
    sets.push(`photo = $${vals.length}`, `photo_at = ${p.value ? 'now()' : 'NULL'}`);
    changed.photo = p.value ? 'set' : 'removed';
  }
  if (!sets.length) return res.json({ ok: true }); // o'sha ism — yozadigan narsa yo'q
  await pool.query(`UPDATE web_users SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, vals);
  await audit.log(req.user, 'profile.edit', '', changed);
  res.json({ ok: true });
}));

/** Kimning rasmi/qo'ygan ismi bor. `v` rasm almashganda o'zgaradi — brauzer eskisini keshdan ko'rsatmaydi. */
router.get('/faces', wrap('faces', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT w.id, w.full_name, e.full_name AS employee_name, w.display_name, floor(extract(epoch FROM w.photo_at))::int AS v
     FROM web_users w LEFT JOIN employees e ON e.id = w.employee_id
     WHERE w.is_active AND (w.photo_at IS NOT NULL OR w.display_name IS NOT NULL) AND ($1 OR w.id = $2)`,
    [seesOthers(req.user.rights), req.user.id]
  );
  res.json(rows);
}));
router.get('/faces/:id', wrap('faces/photo', async (req, res) => {
  const id = Number(req.params.id);
  const { rows: [r] } = id === req.user.id || seesOthers(req.user.rights)
    ? await pool.query('SELECT photo FROM web_users WHERE id = $1 AND is_active', [id]) : { rows: [] };
  if (!r?.photo) return res.status(404).json({ error: "Rasm yo'q" });
  res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' }).send(r.photo);
}));

/** Ruxsat bera oladiganlar (users.manage) — yopiq sahifada "shularga ayting". Faqat ismlar; zaxira admin odam emas. */
router.get('/me/admins', wrap('me/admins', async (req, res) => {
  const { rows } = await pool.query(`${USER_SQL} WHERE w.is_active AND e.is_active IS NOT FALSE ORDER BY w.full_name`);
  res.json({ admins: rows.filter((r) => can(rightsOf(r), 'users.manage')).map((r) => r.full_name) });
}));

/** Hozirgi parolni tekshirish: 15 daqiqada 5 ta xato — blok (ochiq qolgan sessiyada parolni terib topmasin). true — to'g'ri. */
const PW_WAIT = "Parol ko'p marta noto'g'ri yozildi. Birozdan keyin qayta urinib ko'ring.";
async function currentPasswordOk(req, res, given, field) {
  const key = `pw:${req.user.id}`;
  const wait = lockLeft(key);
  if (wait) { res.status(429).json({ error: PW_WAIT, retry_after: wait }); return false; }
  const left = recordFail(key); // tekshirishdan oldin (auth.refundFail izohi); to'g'ri chiqsa qaytariladi
  const { rows: [row] } = await pool.query('SELECT password_hash FROM web_users WHERE id = $1', [req.user.id]);
  if (await verifyPassword(given, row?.password_hash)) { refundFail(key); return true; }
  await audit.log(req.user, 'password.fail', '', { ip: req.headers['x-real-ip'] || '' });
  res.status(left > 0 ? 400 : 429).json(left > 0 ? { error: "Hozirgi parol noto'g'ri", field } : { error: PW_WAIT, retry_after: lockLeft(key) });
  return false;
}

router.post('/me/password', wrap('me/password', async (req, res) => {
  const { old_password: oldPw, new_password: newPw } = req.body || {};
  const bad = badPassword(newPw, req.user);
  if (bad) return res.status(400).json({ error: bad, field: 'new_password' });
  if (!(await currentPasswordOk(req, res, oldPw, 'old_password'))) return;
  if (oldPw === newPw) return res.status(400).json({ error: 'Yangi parol eskisidan farq qilsin', field: 'new_password' });
  if (!(await stepUp(req, res, 'password'))) return; // Telegram kodi (ochiq qolgan kompyuterda brauzer eski parolni o'zi qo'yadi)
  const { rows: [u] } = await pool.query(
    `UPDATE web_users SET password_hash = $2, must_change_password = false, token_version = token_version + 1, updated_at = now()
     WHERE id = $1 RETURNING token_version`, [req.user.id, await hashPassword(newPw)]
  );
  await audit.log(req.user, 'password.change', '');
  setSession(req, res, req.user.id, u.token_version); // shu qurilmada qoladi, boshqalaridan chiqadi
  if (needs2fa(req.user)) setTrust(req, res, req.user.id, u.token_version); // shu brauzerga ishonch qoladi, boshqalariga yo'q
  if (!req.user.must_change_password) notifyOwner(req.user.employee_id, `«${req.user.login}» loginining paroli almashtirildi. Boshqa qurilmalardagi kirishlar yopildi`, req, req.user.id);
  res.json({ ok: true });
}));

/** Zaxira kodlar (2FA, audit M-1): hozirgi parol bilan; eskilari o'chadi, yangilari faqat shu javobda ko'rinadi. */
router.post('/me/backup-codes', wrap('me/backup-codes', async (req, res) => {
  if (!needs2fa(req.user)) return res.status(400).json({ error: 'Zaxira kodlar faqat ikki bosqichli kirishi bor loginga kerak' });
  if (!(await currentPasswordOk(req, res, req.body?.password, 'password'))) return;
  if ((await backupLeft(req.user.id)) === null) return res.status(503).json({ error: "Zaxira kodlar hali yoqilmagan (baza yangilanishi kutilmoqda)" });
  if (!(await stepUp(req, res, 'backup_codes'))) return; // kodlar Telegram kodini chetlab o'tadi — shuning uchun ular ham kod bilan
  const codes = await replaceBackupCodes(req.user.id);
  await audit.log(req.user, 'backup_codes.create', '');
  notifyOwner(req.user.employee_id, 'yangi zaxira kodlar yaratildi, eskilari endi ishlamaydi', req, req.user.id);
  res.json({ codes });
}));

router.post('/me/sudo', wrap('me/sudo', startSudo));

router.post('/me/logout-all', wrap('me/logout-all', async (req, res) => {
  await pool.query('UPDATE web_users SET token_version = token_version + 1, updated_at = now() WHERE id = $1', [req.user.id]);
  await audit.log(req.user, 'logout.all', '');
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
}));

/* ---------- Loginlar ---------- */

const LIST_SQL = `
  SELECT w.id, w.login, w.full_name, w.employee_id, w.is_active, w.pages, w.actions, w.last_login_at, w.created_at,
         w.must_change_password, e.full_name AS employee_name, e.role AS employee_role, e.is_active AS employee_active,
         COALESCE(c.full_name, 'Admin (zaxira kirish)') AS created_by_name
  FROM web_users w LEFT JOIN employees e ON e.id = w.employee_id LEFT JOIN web_users c ON c.id = w.created_by ORDER BY w.is_active DESC, lower(w.full_name)`;

router.get('/users', wrap('users', async (req, res) => {
  const [users, employees] = await Promise.all([
    pool.query(LIST_SQL),
    pool.query(`SELECT e.id, e.full_name, e.role, EXISTS (SELECT 1 FROM web_users w WHERE w.employee_id = e.id) AS has_login
                FROM employees e WHERE e.is_active ORDER BY lower(e.full_name)`),
  ]);
  res.json({
    users: users.rows.map((u) => {
      const r = rightsOf(u);
      return { ...u, full: r.full, pages: r.pages, actions: r.actions };
    }),
    employees: employees.rows,
    pages: PAGES, actions: ACTIONS, templates: TEMPLATES,
  });
}));

/** Unique buzilishi -> qaysi maydon. */
function duplicate(err) {
  if (err.code !== '23505') return null;
  if (String(err.constraint).includes('employee')) return { error: 'Bu xodimga login allaqachon ochilgan', field: 'employee_id' };
  return { error: 'Bu login band — boshqasini tanlang', field: 'login' };
}

router.post('/users', requireSudo, wrap('users/create', async (req, res) => {
  const b = req.body || {};
  const login = normLogin(b.login);
  if (!login) return res.status(400).json({ error: "Login 3–32 ta lotin harfi/raqam bo'lsin (. _ - ham mumkin), \"admin\" emas", field: 'login' });
  const bad = badPassword(b.password, { login: b.login, full_name: b.full_name });
  if (bad) return res.status(400).json({ error: bad, field: 'password' });

  let employee = null;
  // Xodimga bog'langan login o'sha xodim nomidan ish qiladi (Vazifa beradi) — bog'lashni faqat admin/rahbar qiladi
  if (b.employee_id && !req.user.rights.full) return res.status(403).json({ error: "Loginni xodimga faqat admin yoki rahbar bog'laydi", field: 'employee_id' });
  if (b.employee_id) {
    ({ rows: [employee] } = await pool.query('SELECT id, full_name, role FROM employees WHERE id = $1 AND is_active', [Number(b.employee_id)]));
    if (!employee) return res.status(400).json({ error: 'Xodim topilmadi yoki ishdan bo\'shagan', field: 'employee_id' });
  }
  const fullName = employee ? employee.full_name : String(b.full_name || '').trim();
  if (fullName.length < 2) return res.status(400).json({ error: 'Ismni yozing', field: 'full_name' });

  const targetFull = rightsOf({ employee_role: employee?.role }).full;
  const rights = { pages: known(b.pages, PAGES), actions: known(b.actions, ACTIONS) };
  const denied = canManage(req.user.rights, req.user.id, { id: -1, full: targetFull }, rights);
  if (denied) return res.status(403).json({ error: denied });

  try {
    const { rows: [u] } = await pool.query(
      `INSERT INTO web_users (login, password_hash, full_name, employee_id, pages, actions, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [login, await hashPassword(b.password), fullName, employee?.id || null,
        JSON.stringify(targetFull ? [] : rights.pages), JSON.stringify(targetFull ? [] : rights.actions), req.user.id || null]
    );
    await audit.log(req.user, 'user.create', `${login} (${fullName})`, { user_id: u.id, ...(targetFull ? { full: true } : rights) });
    res.status(201).json({ id: u.id });
  } catch (err) {
    const dup = duplicate(err);
    if (dup) return res.status(409).json(dup);
    throw err;
  }
}));

async function target(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const { rows: [row] } = await pool.query(`${USER_SQL} WHERE w.id = $1`, [id]);
  return row ? { ...row, full: rightsOf(row).full } : null;
}

router.post('/users/:id', requireSudo, wrap('users/edit', async (req, res) => {
  const t = await target(req);
  if (!t) return res.status(404).json({ error: 'Login topilmadi' });
  const b = req.body || {};
  const touchesRights = Array.isArray(b.pages) || Array.isArray(b.actions);
  const rights = touchesRights
    ? { pages: Array.isArray(b.pages) ? known(b.pages, PAGES) : t.pages, actions: Array.isArray(b.actions) ? known(b.actions, ACTIONS) : t.actions }
    : null;
  const denied = canManage(req.user.rights, req.user.id, t, rights);
  if (denied) return res.status(403).json({ error: denied });

  const sets = [];
  const vals = [t.id];
  const changed = {};
  const put = (col, val) => { vals.push(val); sets.push(`${col} = $${vals.length}`); };
  if (rights && !t.full) {
    put('pages', JSON.stringify(rights.pages)); put('actions', JSON.stringify(rights.actions));
    Object.assign(changed, rights);
  }
  if (typeof b.is_active === 'boolean' && b.is_active !== t.is_active) { put('is_active', b.is_active); changed.is_active = b.is_active; }
  if (typeof b.full_name === 'string' && !t.employee_id) {
    const name = b.full_name.trim();
    if (name.length < 2) return res.status(400).json({ error: 'Ismni yozing', field: 'full_name' });
    if (name !== t.full_name) { put('full_name', name); changed.full_name = name; }
  }
  if (!sets.length) return res.status(400).json({ error: "Hech narsa o'zgarmagan" });
  await pool.query(`UPDATE web_users SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, vals);
  const action = Object.keys(changed).length === 1 && 'is_active' in changed ? (changed.is_active ? 'user.enable' : 'user.disable') : 'user.edit';
  const before = rights && !t.full ? { before: { pages: t.pages, actions: t.actions } } : {}; // jurnalda +/− ko'rsatish uchun
  await audit.log(req.user, action, `${t.login} (${t.full_name})`, { user_id: t.id, ...before, ...changed });
  res.json({ ok: true });
}));

router.post('/users/:id/password', requireSudo, wrap('users/password', async (req, res) => {
  const t = await target(req);
  if (!t) return res.status(404).json({ error: 'Login topilmadi' });
  const denied = canManage(req.user.rights, req.user.id, t, null);
  if (denied) return res.status(403).json({ error: denied });
  // Xodimga bog'langan login o'sha odam nomidan ishlaydi va uning balini ko'rsatadi — paroli faqat admin/rahbarda (bog'lash kabi)
  if (t.employee_id && !req.user.rights.full) return res.status(403).json({ error: "Xodimga bog'langan loginning parolini faqat admin yoki rahbar almashtiradi" });
  const bad = badPassword(req.body?.password, t);
  if (bad) return res.status(400).json({ error: bad, field: 'password' });
  await pool.query(
    `UPDATE web_users SET password_hash = $2, must_change_password = true, token_version = token_version + 1, updated_at = now() WHERE id = $1`,
    [t.id, await hashPassword(req.body.password)]
  );
  await audit.log(req.user, 'user.password_reset', `${t.login} (${t.full_name})`, { user_id: t.id });
  notifyOwner(t.employee_id, `${req.user.full_name} «${t.login}» loginingizga yangi vaqtinchalik parol berdi. Ochiq sessiyalaringiz yopildi`, req);
  res.json({ ok: true });
}));

/** Bitta login kartasi uchun: o'zi nima qildi, oxirgi kirishlari va bu login bilan kim nima qildi. */
router.get('/users/:id/history', wrap('users/history', async (req, res) => {
  const t = await target(req);
  if (!t) return res.status(404).json({ error: 'Login topilmadi' });
  const who = `COALESCE(w.full_name, CASE WHEN a.login = 'admin' THEN 'Admin (zaxira kirish)' END, a.login)`;
  const [own, about, departments] = await Promise.all([
    ownHistory(t.id),
    // target = "login (Ism)" — audit.log shunday yozadi (yuqoridagi user.* amallari)
    pool.query(`SELECT a.id, a.at, a.action, a.details, ${who} AS who FROM web_audit_log a LEFT JOIN web_users w ON w.id = a.user_id
                WHERE a.action LIKE 'user.%' AND left(a.target, length($1) + 2) = $1 || ' (' ORDER BY a.at DESC LIMIT 20`, [t.login]),
    departmentNames(),
  ]);
  res.json({ ...own, about: about.rows, pages: PAGES, actions: ACTIONS, departments }); // pages/actions/departments — auditLines uchun
}));

/* ---------- Kim nima qildi ---------- */

router.get('/audit', wrap('audit', async (req, res) => {
  const range = parseRange(req.query);
  // Havolalar uchun: kimga tegishli. Yangi yozuvlarda details'da id bor; eskilarida — nomidan topiladi
  // (xodim ismi takrorlanmaydi — employees.js; user.* target = "login (Ism)").
  const [{ rows }, departments] = await Promise.all([pool.query(
    `SELECT a.id, a.at, a.user_id, a.login, COALESCE(w.full_name, CASE WHEN a.login = 'admin' THEN 'Admin (zaxira kirish)' END, a.login) AS who,
            a.action, a.target, a.details,
            CASE WHEN a.action LIKE 'employee.%' OR a.action = 'penalty.cancel' THEN COALESCE((a.details->>'employee_id')::int,
              (SELECT e.id FROM employees e WHERE lower(e.full_name) = lower(a.target) LIMIT 1)) END AS employee_id,
            CASE WHEN a.action LIKE 'user.%' THEN COALESCE((a.details->>'user_id')::int,
              (SELECT u.id FROM web_users u WHERE left(a.target, length(u.login) + 2) = u.login || ' (' LIMIT 1)) END AS target_user_id
     FROM web_audit_log a LEFT JOIN web_users w ON w.id = a.user_id
     WHERE a.at >= ($1::date::timestamp AT TIME ZONE 'Asia/Tashkent') AND a.at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Tashkent')
     ORDER BY a.at DESC LIMIT 1000`, [range.from, range.to]),
  departmentNames(), // eski employee.add yozuvlarida department_id bor
  ]);
  res.json({ range, rows, pages: PAGES, actions: ACTIONS, departments });
}));

module.exports = router;
