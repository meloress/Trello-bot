/**
 * Web panelga kirish (2026-12-07): har kimning o'z logini (`web_users`), ruxsatlar `access.js`da.
 * Zaxira kirish: login `admin` + WEB_ADMIN_PASSWORD (bazada yozuvi yo'q, id 0) — hech kim qulflanib qolmasin.
 *
 * Sessiya stateless imzolangan cookie: `userId.tokenVersion.muddat.HMAC(WEB_SESSION_SECRET)`. Har so'rovda
 * login bazadan o'qiladi (sessionUser) — o'chirish, ruxsat o'zgarishi, "hamma qurilmadan chiqish"
 * (token_version+1) darhol ishlaydi. ponytail: so'rov boshiga bitta kichik SELECT; sekinlik sezilsa 15 s kesh.
 */
const crypto = require('crypto');
const pool = require('./config/db');
const { rightsOf, rightFor, can, verifyPassword, hashPassword } = require('./access');
const audit = require('./audit');
const { myOrders } = require('./seller');

const COOKIE_NAME = 'session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 soat

function sign(payload) {
  return crypto.createHmac('sha256', process.env.WEB_SESSION_SECRET).update(payload).digest('hex');
}

function issueToken(userId, tv, now = Date.now()) {
  const payload = `${userId}.${tv}.${now + SESSION_TTL_MS}`;
  return `${payload}.${sign(payload)}`;
}

/** -> { userId, tv } | null (imzo/muddat/format noto'g'ri; eski umumiy-parol cookie'si ham). */
function parseToken(token, now = Date.now()) {
  const parts = String(token || '').split('.');
  if (parts.length !== 4 || !parts.slice(0, 3).every((x) => /^\d+$/.test(x)) || !/^[0-9a-f]{64}$/.test(parts[3])) return null;
  const payload = parts.slice(0, 3).join('.');
  if (!crypto.timingSafeEqual(Buffer.from(parts[3], 'hex'), Buffer.from(sign(payload), 'hex'))) return null;
  if (Number(parts[2]) <= now) return null;
  return { userId: Number(parts[0]), tv: Number(parts[1]) };
}

const USER_SQL = `
  SELECT w.id, w.login, w.full_name, w.employee_id, w.is_active, w.token_version, w.pages, w.actions,
         w.must_change_password, w.password_hash, w.last_login_at, e.role AS employee_role, e.full_name AS employee_name, e.is_active AS employee_active
  FROM web_users w LEFT JOIN employees e ON e.id = w.employee_id`;

/** Bazadagi qator -> sessiya foydalanuvchisi, yoki null (login o'chgan, xodim bo'shatilgan, token eskirgan). */
function sessionUser(row, tv) {
  if (!row || !row.is_active || row.employee_active === false || row.token_version !== tv) return null;
  return {
    id: row.id, login: row.login, full_name: row.full_name, employee_id: row.employee_id,
    employee_role: row.employee_role, employee_name: row.employee_name,
    must_change_password: row.must_change_password, rights: rightsOf(row),
  };
}

// Zaxira admin: token versiyasi parolning o'zidan — Railway'da parol almashsa eski sessiyalar tugaydi.
const backupTv = () => parseInt(crypto.createHash('sha256').update(process.env.WEB_ADMIN_PASSWORD || '').digest('hex').slice(0, 8), 16);
const BACKUP_ADMIN = { id: 0, login: 'admin', full_name: 'Admin', employee_id: null, must_change_password: false, rights: rightsOf({ full: true }) };

async function loadUser(userId, tv) {
  if (userId === 0) return tv === backupTv() ? BACKUP_ADMIN : null;
  const { rows: [row] } = await pool.query(`${USER_SQL} WHERE w.id = $1`, [userId]);
  return sessionUser(row, tv);
}

function parseCookies(req) {
  const header = req.headers.cookie;
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    cookies[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return cookies;
}

async function requireAuth(req, res, next) {
  const t = parseToken(parseCookies(req)[COOKIE_NAME]);
  try {
    req.user = t && await loadUser(t.userId, t.tv);
  } catch (err) {
    console.error('sessiya xatosi:', err);
    return res.status(503).json({ error: "Baza bilan aloqa yo'q. Birozdan keyin qayta urinib ko'ring." });
  }
  if (!req.user) return res.status(401).json({ error: 'Avtorizatsiya talab qilinadi' });
  next();
}

/** Har /api yo'li: access.rightFor xaritasi bo'yicha. Xaritada yo'q yo'l — rad. */
function guard(req, res, next) {
  const path = req.originalUrl.split('?')[0];
  if (req.user.must_change_password && !path.startsWith('/api/me')) {
    return res.status(403).json({ error: 'Avval parolingizni almashtiring', must_change_password: true });
  }
  const need = rightFor(req.method, path);
  if (need === 'any' || (need && need.some((r) => can(req.user.rights, r)))) return next();
  res.status(403).json({ error: "Bu yerga ruxsatingiz yo'q" });
}

function setSession(req, res, userId, tv) {
  res.cookie(COOKIE_NAME, issueToken(userId, tv), {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure || req.headers['x-forwarded-proto'] === 'https', // Railway HTTPS; localhost'da http
    maxAge: SESSION_TTL_MS,
  });
}

// Parolni terib topishga qarshi: bir IP'dan 15 daqiqada 5 ta noto'g'ri urinish -> qolgan vaqtga blok.
// ponytail: xotirada (server qayta ishga tushsa nollanadi, bitta instans) — ko'p instansga o'tilsa Postgres'ga.
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const fails = new Map(); // ip -> { count, first }

function lockLeft(ip, now = Date.now()) {
  const f = fails.get(ip);
  if (!f || now - f.first >= WINDOW_MS) return 0;
  return f.count >= MAX_FAILS ? Math.ceil((f.first + WINDOW_MS - now) / 1000) : 0;
}
function recordFail(ip, now = Date.now()) {
  const f = fails.get(ip);
  const next = !f || now - f.first >= WINDOW_MS ? { count: 1, first: now } : { count: f.count + 1, first: f.first };
  fails.set(ip, next);
  if (fails.size > 10000) { // xotira to'lib ketmasin — faqat muddati o'tganlar (clear() hamma blokni ochib yuborardi)
    for (const [k, f] of fails) if (now - f.first >= WINDOW_MS) fails.delete(k);
  }
  return MAX_FAILS - next.count;
}
// Railway proksisi haqiqiy manzilni X-Real-IP'ga yozadi; X-Forwarded-For'ning birinchisini mijoz o'zi yozishi mumkin.
const clientIp = (req) => req.headers['x-real-ip']
  || String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()
  || req.socket.remoteAddress || '';

// Noma'lum loginda ham bir xil vaqt ketsin (login borligini vaqtdan bilib bo'lmasin)
const DUMMY_HASH = hashPassword('dummy-password');
const WRONG = 'Login yoki parol noto\'g\'ri';
const TOO_MANY = "Juda ko'p noto'g'ri urinish. Birozdan keyin qayta urinib ko'ring.";

async function login(req, res) {
  const ip = clientIp(req);
  const locked = lockLeft(ip);
  if (locked) return res.status(429).json({ error: TOO_MANY, retry_after: locked });

  const name = String(req.body?.login || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  let user = null;
  let tv = 0;
  try {
    if (name === 'admin') {
      const a = crypto.createHash('sha256').update(password).digest();
      const b = crypto.createHash('sha256').update(process.env.WEB_ADMIN_PASSWORD || '').digest();
      if (process.env.WEB_ADMIN_PASSWORD && crypto.timingSafeEqual(a, b)) { user = BACKUP_ADMIN; tv = backupTv(); }
    } else {
      const { rows: [row] } = name ? await pool.query(`${USER_SQL} WHERE lower(w.login) = $1`, [name]) : { rows: [] };
      const ok = await verifyPassword(password, row ? row.password_hash : await DUMMY_HASH);
      if (row && ok) {
        if (!row.is_active || row.employee_active === false) {
          fails.delete(ip);
          return res.status(403).json({ error: "Bu login o'chirib qo'yilgan. Adminga murojaat qiling." });
        }
        user = sessionUser(row, row.token_version);
        tv = row.token_version;
      }
    }
  } catch (err) {
    console.error('login xatosi:', err);
    return res.status(503).json({ error: "Baza bilan aloqa yo'q. Birozdan keyin qayta urinib ko'ring." });
  }

  if (!user) {
    const left = recordFail(ip);
    if (left <= 0) return res.status(429).json({ error: TOO_MANY, retry_after: lockLeft(ip) });
    return res.status(401).json({ error: WRONG, attempts_left: left });
  }
  fails.delete(ip);
  if (user.id) await pool.query('UPDATE web_users SET last_login_at = now() WHERE id = $1', [user.id]).catch(() => {});
  await audit.log(user, 'login', '', { ip, ua: String(req.headers['user-agent'] || '').slice(0, 300) }); // qurilma — client lib.deviceName
  setSession(req, res, user.id, tv);
  res.json({ ok: true, user: await sessionInfo(user) });
}

const publicUser = (u) => ({
  id: u.id, login: u.login, full_name: u.full_name, employee_id: u.employee_id,
  must_change_password: u.must_change_password, rights: u.rights,
});

/** publicUser + seller: kartalardagi o'z nomi(lar)i — bor bo'lsa panel tepasida «Mening zakazlarim / Hammasi». */
async function sessionInfo(u) {
  const mine = await myOrders(u).catch((err) => { console.error('sotuvchi aniqlash xatosi:', err); return null; });
  return { ...publicUser(u), seller: mine ? mine.names : [] };
}

function logout(req, res) {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
}

module.exports = {
  requireAuth, guard, login, logout, setSession, publicUser, sessionInfo, issueToken, parseToken, sessionUser, USER_SQL, COOKIE_NAME,
  lockLeft, recordFail, MAX_FAILS, WINDOW_MS,
};
