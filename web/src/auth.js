/**
 * Web panelga kirish (2026-12-07): har kimning o'z logini (`web_users`), ruxsatlar `access.js`da.
 * Umumiy (nomsiz) admin kirishi 2026-12-13 olib tashlandi (audit M-4): favqulodda holatga — 2FA zaxira kodlari.
 *
 * Sessiya stateless imzolangan cookie: `userId.tokenVersion.muddat.HMAC(WEB_SESSION_SECRET)`. Har so'rovda
 * login bazadan o'qiladi (sessionUser) — o'chirish, ruxsat o'zgarishi, "hamma qurilmadan chiqish"
 * (token_version+1) darhol ishlaydi. ponytail: so'rov boshiga bitta kichik SELECT; sekinlik sezilsa 15 s kesh.
 */
const crypto = require('crypto');
const pool = require('./config/db');
const { rightsOf, rightFor, can, verifyPassword, hashPassword, passwordProblem } = require('./access');
const audit = require('./audit');
const { myOrders } = require('./seller');

const COOKIE_NAME = 'session';
// «Chiqish» bosilmaguncha (2026-12-13, user: "avtomatik chiqmasin, o'zi chiqmaguncha"): 400 kun (brauzer chegarasi), har
// sahifa ochilishida (/api/session) yangilanadi. Bekor qilish — token_version (chiqish, parol, hamma qurilmalardan chiqish).
const SESSION_TTL_MS = 400 * 24 * 3600e3;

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
  SELECT w.id, w.login, w.full_name, w.display_name, w.employee_id, w.is_active, w.token_version, w.pages, w.actions,
         w.must_change_password, w.password_hash, w.last_login_at, e.role AS employee_role, e.full_name AS employee_name, e.is_active AS employee_active,
         e.telegram_id IS NOT NULL AS has_telegram
  FROM web_users w LEFT JOIN employees e ON e.id = w.employee_id`;

/** Bazadagi qator -> sessiya foydalanuvchisi, yoki null (login o'chgan, xodim bo'shatilgan, token eskirgan). */
function sessionUser(row, tv) {
  if (!row || !row.is_active || row.employee_active === false || row.token_version !== tv) return null;
  return {
    id: row.id, login: row.login, full_name: row.full_name, display_name: row.display_name, employee_id: row.employee_id,
    employee_role: row.employee_role, employee_name: row.employee_name,
    must_change_password: row.must_change_password, rights: rightsOf(row), has_telegram: Boolean(row.has_telegram),
  };
}

async function loadUser(userId, tv) {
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
    try {
      cookies[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch { /* buzilgan %-kod: e'tiborsiz (aks holda async xato so'rovni osiltirib qo'yardi — audit L-2) */ }
  }
  return cookies;
}

async function requireAuth(req, res, next) {
  const t = parseToken(parseCookies(req)[COOKIE_NAME]);
  try {
    req.user = t && await loadUser(t.userId, t.tv);
    req.tv = t && t.tv;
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
  if (path.split('/').some((s) => /^\d+$/.test(s) && Number(s) > 2147483647)) return res.status(404).json({ error: 'Topilmadi' }); // bazadagi id'dan katta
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

/* Ishonchli qurilma (2026-12-13, user: "doimiy eslab qolsin, chiqish bosilsa shundan keyin so'ralsin"): Telegram kodi bilan
 * kirgan brauzerga alohida cookie. Keyingi kirishda shu brauzerdan parol yetadi, kod so'ralmaydi. Cookie token_version'ga
 * bog'langan: «Chiqish», parol almashtirish, «hamma qurilmalardan chiqish» va admin parolni tiklashi uni bekor qiladi.
 * Muddati 400 kun (brauzer
 * chegarasi), har kirishda yangilanadi — amalda doimiy. Parol almashtirish/zaxira kodlarda Telegram kodi baribir so'raladi. */
const TRUST_COOKIE = 'melores_trust';
const TRUST_TTL_MS = 400 * 24 * 3600e3;
const trustSig = (userId, tv) => sign(`trust.${userId}.${tv}`);
function setTrust(req, res, userId, tv) {
  res.cookie(TRUST_COOKIE, `${userId}.${tv}.${trustSig(userId, tv)}`, {
    httpOnly: true, sameSite: 'strict', secure: req.secure || req.headers['x-forwarded-proto'] === 'https', maxAge: TRUST_TTL_MS,
  });
}
function trusted(req, userId, tv) {
  const [u, t, sig] = String(parseCookies(req)[TRUST_COOKIE] || '').split('.');
  if (Number(u) !== userId || Number(t) !== tv || !sig) return false;
  const want = Buffer.from(trustSig(userId, tv));
  const got = Buffer.from(sig);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// Parolni terib topishga qarshi: bir IP'dan 15 daqiqada 5 ta noto'g'ri urinish -> qolgan vaqtga blok, va bitta
// loginga (qaysi IP'dan bo'lmasin) 15 daqiqada 10 ta -> o'sha login bloklanadi (2026-12-13, audit M-3: ko'p IP'dan hujum).
// Narxi: kimdir ataylab adminni 15 daqiqaga qulflab qo'yishi mumkin — shuning uchun chegara IP'nikidan baland.
// IP — Railway yozadigan X-Real-IP (2026-12-13 prod'da sinaldi: mijoz yuborgani ustidan yoziladi).
// ponytail: xotirada (server qayta ishga tushsa nollanadi, bitta instans) — ko'p instansga o'tilsa Postgres'ga.
const MAX_FAILS = 5;
const MAX_ACCOUNT_FAILS = 10;
const WINDOW_MS = 15 * 60 * 1000;
const fails = new Map(); // ip yoki "acct:<login>" -> { count, first }
const acctKey = (name) => `acct:${name}`;

function lockLeft(key, now = Date.now(), max = MAX_FAILS) {
  const f = fails.get(key);
  if (!f || now - f.first >= WINDOW_MS) return 0;
  return f.count >= max ? Math.ceil((f.first + WINDOW_MS - now) / 1000) : 0;
}
function recordFail(key, now = Date.now(), max = MAX_FAILS) {
  const f = fails.get(key);
  const next = !f || now - f.first >= WINDOW_MS ? { count: 1, first: now } : { count: f.count + 1, first: f.first };
  fails.set(key, next);
  if (fails.size > 10000) { // xotira to'lib ketmasin — faqat muddati o'tganlar (clear() hamma blokni ochib yuborardi)
    for (const [k, f] of fails) if (now - f.first >= WINDOW_MS) fails.delete(k);
  }
  return max - next.count;
}
/** Oldindan yozilgan urinishni qaytarib olish. Urinish parol tekshirilishidan OLDIN yoziladi: scrypt ~50 ms ketadi, bir
 * zumda yuborilgan yuzta so'rov hammasi "hali blok yo'q" deb o'tib ketardi (2026-12-25). */
function refundFail(key) {
  const f = fails.get(key);
  if (f && (f.count -= 1) <= 0) fails.delete(key);
}

/* ---------- Ikki bosqichli kirish (2026-12-13, audit M-1): admin/rahbar — parol + Telegram kodi ----------
 * Kod 6 raqam, 5 daqiqa, bir martalik, 5 ta urinish; bitta loginga 15 daqiqada ko'pi bilan 5 ta kod yuboriladi
 * (parolni bilgan odam ham 15 daqiqada 25 tadan ortiq taxmin qila olmaydi). Telegram'ga kira olmasa — zaxira kod
 * (web_backup_codes, har biri bir marta). ponytail: kutilayotgan kodlar xotirada — deploy bo'lsa qayta kiriladi. */
const CODE_TTL_MS = 5 * 60 * 1000;
const CODE_TRIES = 5;
const MAX_CODES = 5;
const challenges = new Map(); // id -> { userId, tv, codeHash, exp, tries, purpose }
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const needs2fa = (user) => Boolean(user.id) && Boolean(user.rights.full);

function newChallenge(userId, tv, now = Date.now(), purpose = 'login') {
  for (const [k, c] of challenges) if (c.userId === userId || c.exp <= now) challenges.delete(k); // bitta loginga bitta kod
  const id = crypto.randomBytes(16).toString('hex');
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  challenges.set(id, { userId, tv, codeHash: sha(`${id}:${code}`), exp: now + CODE_TTL_MS, tries: 0, purpose });
  return { id, code };
}
function liveChallenge(id, now = Date.now()) {
  const c = challenges.get(String(id || ''));
  if (c && c.exp > now && c.tries < CODE_TRIES) return c;
  challenges.delete(String(id || ''));
  return null;
}
const codeMatches = (id, c, code) => /^\d{6}$/.test(code) && crypto.timingSafeEqual(sha(`${id}:${code}`), c.codeHash);
function failTry(id, c) {
  c.tries += 1;
  if (c.tries >= CODE_TRIES) challenges.delete(id);
  return CODE_TRIES - c.tries;
}

// Zaxira kodlar: 10 ta, "abcde-fghjk" (o/0, l/1 yo'q), bazada faqat sha256. Jadval hali yo'q bo'lsa (migratsiya) — o'chiq.
const BACKUP_ABC = 'abcdefghjkmnpqrstuvwxyz23456789';
const normBackup = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function makeBackupCodes(n = 10) {
  return Array.from({ length: n }, () => {
    const s = Array.from(crypto.randomBytes(10), (b) => BACKUP_ABC[b % BACKUP_ABC.length]).join('');
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}
const backupHash = (code) => sha(normBackup(code)).toString('hex');
async function useBackupCode(userId, code) {
  if (normBackup(code).length !== 10) return false;
  try {
    const r = await pool.query('UPDATE web_backup_codes SET used_at = now() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL RETURNING id',
      [userId, backupHash(code)]); // bir vaqtda ikki so'rov — faqat bittasi o'tadi (used_at IS NULL)
    return r.rowCount === 1;
  } catch (err) {
    if (err.code === '42P01') return false;
    throw err;
  }
}
/** Ishlatilmagan zaxira kodlar soni; jadval yo'q bo'lsa null. */
async function backupLeft(userId) {
  try {
    return (await pool.query('SELECT count(*)::int AS n FROM web_backup_codes WHERE user_id = $1 AND used_at IS NULL', [userId])).rows[0].n;
  } catch (err) {
    if (err.code === '42P01') return null;
    throw err;
  }
}
async function replaceBackupCodes(userId) {
  const codes = makeBackupCodes();
  const client = await pool.connect();
  let failed;
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM web_backup_codes WHERE user_id = $1', [userId]);
    for (const c of codes) await client.query('INSERT INTO web_backup_codes (user_id, code_hash) VALUES ($1, $2)', [userId, backupHash(c)]);
    await client.query('COMMIT');
  } catch (err) {
    failed = err;
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release(failed); // xatodan keyin ulanish yopiladi (ochiq tranzaksiya boshqaga o'tmasin)
  }
  return codes;
}

/** Parol to'g'ri, 2FA kerak: kod yuboriladi, cookie hali berilmaydi. */
async function startTwoFactor(req, res, user, tv, row, ip) {
  const key = `code:${user.id}`;
  const left = await backupLeft(user.id); // tekshirish va hisoblash orasida kutish bo'lmasin
  const wait = lockLeft(key, Date.now(), MAX_CODES);
  if (wait) return res.status(429).json({ error: "Juda ko'p kod so'raldi. Birozdan keyin qayta urinib ko'ring.", retry_after: wait });
  if (!row.has_telegram && !left) {
    return res.status(403).json({ error: "Kirish kodi Telegram'ga yuboriladi, lekin sizning Telegram'ingiz botga ulanmagan. Botda /start bosing yoki adminga ayting." });
  }
  recordFail(key, Date.now(), MAX_CODES); // yuborilgan kodlar hisobi (xato emas — shu hisoblagich)
  const { id, code } = newChallenge(user.id, tv);
  let sent = false;
  if (row.has_telegram) {
    const { callBot } = require('./routes/manage');
    const r = await callBot('trello', 'POST', '/security/code', { employee_id: user.employee_id, code, login_id: user.id });
    sent = r.status < 300;
    if (!sent) console.error('2FA kodi yuborilmadi:', r.status, r.data.error);
  }
  res.json({ two_factor: true, challenge: id, sent, backup_left: left, ttl: CODE_TTL_MS / 1000 });
}

/** POST /api/login/verify { challenge, code } — Telegram kodi (6 raqam) yoki zaxira kod. */
async function verifyLogin(req, res) {
  const ip = clientIp(req);
  const locked = lockLeft(ip);
  if (locked) return res.status(429).json({ error: TOO_MANY, retry_after: locked });
  const id = String(req.body?.challenge || '');
  const raw = String(req.body?.code || '').trim().slice(0, 40);
  const c = liveChallenge(id);
  if (!c || c.purpose !== 'login') return res.status(410).json({ error: 'Kod muddati tugadi — login va parolni qaytadan yozing', expired: true });
  const digits = raw.replace(/\s/g, '');
  let via = null;
  try {
    if (/^\d{6}$/.test(digits)) via = codeMatches(id, c, digits) ? 'telegram' : null;
    else via = (await useBackupCode(c.userId, raw)) ? 'backup' : null;
  } catch (err) {
    console.error('2FA xatosi:', err);
    return res.status(503).json({ error: "Baza bilan aloqa yo'q. Birozdan keyin qayta urinib ko'ring." });
  }
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  if (!via) {
    const left = failTry(id, c);
    recordFail(ip);
    const { rows: [u] } = await pool.query('SELECT login FROM web_users WHERE id = $1', [c.userId]).catch(() => ({ rows: [] }));
    await audit.log({ id: null, login: u?.login || '-' }, 'login.fail', '', { ip, ua, step: 'code' });
    if (left <= 0) return res.status(410).json({ error: "Kod 5 marta noto'g'ri yozildi — login va parolni qaytadan yozing", expired: true });
    return res.status(401).json({ error: "Kod noto'g'ri", attempts_left: left });
  }
  challenges.delete(id);
  let user;
  try {
    user = await loadUser(c.userId, c.tv); // kod kutilayotganda login o'chirilgan / parol almashgan bo'lsa — kirmaydi
  } catch (err) {
    console.error('2FA xatosi:', err);
    return res.status(503).json({ error: "Baza bilan aloqa yo'q. Birozdan keyin qayta urinib ko'ring." });
  }
  if (!user) return res.status(401).json({ error: 'Login o\'chirilgan yoki paroli almashgan', expired: true });
  fails.delete(ip);
  fails.delete(acctKey(user.login));
  await pool.query('UPDATE web_users SET last_login_at = now() WHERE id = $1', [user.id]).catch(() => {});
  await audit.log(user, 'login', '', { ip, ua, via });
  if (via === 'backup') {
    const left = await backupLeft(user.id).catch(() => null);
    alertAdmins(`🔑 Web panel: ${user.full_name} (${user.login}) zaxira kod bilan kirdi. Qolgan zaxira kodlar: ${left ?? '?'}. IP: ${ip}`)
      .catch((err) => console.error('ogohlantirish xatosi:', err.message));
  }
  setSession(req, res, user.id, c.tv);
  setTrust(req, res, user.id, c.tv); // shu brauzer endi ishonchli — «Chiqish»gacha kod so'ralmaydi
  res.json({ ok: true, user: await sessionInfo(user) });
}

/* ---------- Muhim amalni tasdiqlash (2026-12-13, user: "parolni yangilash haqiqiy ilovalarnikidek bo'lsin") ----------
 * Parolni almashtirish va zaxira kod yaratish uchun hozirgi parol yetmaydi: ochiq qolgan kompyuterda brauzer uni o'zi
 * qo'yib beradi. Telegram'i ulangan (yoki 2FA'li) loginga xuddi kirishdagidek 6 xonali kod so'raladi; kod faqat shu amal
 * uchun (purpose) — kirish kodi o'rnida ishlamaydi va aksincha. Birinchi kirishdagi majburiy almashtirish — kodsiz (hozirgina
 * kod bilan kirdi). Telegram'i yo'q, zaxira kodi ham yo'q login o'zi almashtira olmaydi — yangi parolni admin beradi
 * (user: "ochiq qolgan kompyuterda begona odam yangi parol yozib ketaveradi" — ikkinchi kanalsiz hech narsa uni to'xtatmaydi). */
const stepUpNeeded = (user) => !user.must_change_password;
const NO_CHANNEL = "Tasdiqlash kodi Telegram'ga keladi, lekin loginingiz Telegram'ga ulanmagan. Yangi parolni admin beradi — unga ayting.";

/** true — tasdiqlandi, davom eting; false — javob yuborildi (kod ketdi yoki xato). Xato kod — 400 (401 sessiyani yopardi). */
async function stepUp(req, res, purpose) {
  const user = req.user;
  if (!stepUpNeeded(user)) return true;
  const id = String(req.body?.challenge || '');
  if (!id) {
    const key = `code:${user.id}`;
    const left = needs2fa(user) ? await backupLeft(user.id) : null;
    const wait = lockLeft(key, Date.now(), MAX_CODES);
    if (wait) { res.status(429).json({ error: "Juda ko'p kod so'raldi. Birozdan keyin qayta urinib ko'ring.", retry_after: wait }); return false; }
    if (!user.has_telegram && !left) { res.status(403).json({ error: NO_CHANNEL, no_channel: true }); return false; }
    recordFail(key, Date.now(), MAX_CODES);
    const { id: cid, code } = newChallenge(user.id, null, Date.now(), purpose);
    let sent = false;
    if (user.has_telegram) {
      const { callBot } = require('./routes/manage');
      const r = await callBot('trello', 'POST', '/security/code', { employee_id: user.employee_id, code, purpose, login_id: user.id });
      sent = r.status < 300;
      if (!sent) console.error('tasdiqlash kodi yuborilmadi:', r.status, r.data.error);
    }
    res.json({ two_factor: true, challenge: cid, sent, backup_left: left, ttl: CODE_TTL_MS / 1000 });
    return false;
  }
  const c = liveChallenge(id);
  if (!c || c.purpose !== purpose || c.userId !== user.id) {
    res.status(400).json({ error: 'Kod muddati tugadi — qaytadan kod oling', field: 'code', expired: true });
    return false;
  }
  const raw = String(req.body?.code || '').trim().slice(0, 40);
  const digits = raw.replace(/\s/g, '');
  const ok = /^\d{6}$/.test(digits) ? codeMatches(id, c, digits) : await useBackupCode(user.id, raw);
  if (!ok) {
    const left = failTry(id, c);
    await audit.log(user, 'stepup.fail', '', { purpose, ip: clientIp(req) });
    res.status(400).json(left > 0
      ? { error: `Kod noto'g'ri. Yana ${left} ta urinish qoldi`, field: 'code' }
      : { error: "Kod 5 marta noto'g'ri yozildi — qaytadan kod oling", field: 'code', expired: true });
    return false;
  }
  challenges.delete(id);
  return true;
}

/* Loginlarni boshqarish (ochish, huquq, parol tiklash, yoqish/o'chirish) — ochiq qolgan admin kompyuterida begona odam
 * o'ziga yangi to'liq login ochib ketmasin. GitHub'dagi "sudo" kabi: bir marta Telegram kodi, keyin 15 daqiqa so'ralmaydi.
 * ponytail: xotirada — qayta ishga tushganda yana kod so'raladi. */
const SUDO_MS = 15 * 60e3;
const sudo = new Map(); // userId -> { tv, exp }
function sudoValid(req) {
  const s = sudo.get(req.user.id);
  return Boolean(s && s.tv === req.tv && s.exp > Date.now());
}
const SUDO_NEEDED = { error: 'Bu amalni Telegram kodi bilan tasdiqlang', sudo: true };
function requireSudo(req, res, next) {
  if (sudoValid(req)) return next();
  res.status(403).json(SUDO_NEEDED);
}
/** POST /api/me/sudo — stepUp('sudo'); o'tsa 15 daqiqa loginlar bilan ishlash ochiq (token_version'ga bog'liq). */
async function startSudo(req, res) {
  if (!(await stepUp(req, res, 'sudo'))) return;
  sudo.set(req.user.id, { tv: req.tv, exp: Date.now() + SUDO_MS });
  res.json({ ok: true, ttl: SUDO_MS / 1000 });
}

/** Login egasining o'z Telegram'iga xabar (parol almashdi va h.k.). Xato bo'lsa faqat log — amalni to'xtatmaydi. */
const tashkentNow = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
/** lockLoginId — o'zi qilgan amal (parol, zaxira kodlar): xabarda «Bu men emasman» tugmasi, bosilsa login yopiladi. */
async function notifyOwner(employeeId, what, req, lockLoginId = null) {
  if (!employeeId) return;
  const { callBot } = require('./routes/manage');
  const text = `🔐 Web panel: ${what}.\nVaqt: ${tashkentNow()} (Toshkent), IP: ${clientIp(req)}\n\n`
    + (lockLoginId ? "Buni siz qilmagan bo'lsangiz — pastdagi tugmani bosing: login darhol yopiladi va adminga xabar ketadi."
      : "Buni siz qilmagan bo'lsangiz — darhol adminga ayting.");
  const r = await callBot('trello', 'POST', '/security/notify', { employee_id: employeeId, text, ...(lockLoginId ? { lock_login_id: lockLoginId } : {}) }).catch((err) => ({ status: 599, data: { error: err.message } }));
  if (r.status >= 300 && r.status !== 409) console.error('egasiga xabar ketmadi:', r.status, r.data.error);
}

/** Ko'p xato kirish -> faol adminlarga Telegram (bot orqali; bot tokeni web'da yo'q). Xato bo'lsa faqat log. */
async function alertAdmins(text) {
  const { callBot } = require('./routes/manage'); // kech import: yuklanish tartibi toza qolsin
  const r = await callBot('trello', 'POST', '/security/alert', { text });
  if (r.status >= 300) console.error('xavfsizlik ogohlantirishi ketmadi:', r.status, r.data.error);
}
// Railway proksisi haqiqiy manzilni X-Real-IP'ga yozadi; X-Forwarded-For'ning birinchisini mijoz o'zi yozishi mumkin.
const clientIp = (req) => req.headers['x-real-ip']
  || String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()
  || req.socket.remoteAddress || '';

// Noma'lum loginda ham bir xil vaqt ketsin (login borligini vaqtdan bilib bo'lmasin)
const DUMMY_HASH = hashPassword('dummy-password');

/** Admin/rahbarning hozirgi paroli yangi talabga mos kelmasa — kirgach almashtirishga majbur (2026-12-13). */
const mustRenew = (user, password) => Boolean(user.rights.full) && !user.must_change_password
  && Boolean(passwordProblem(password, { login: user.login, full_name: user.full_name }));
const WRONG = 'Login yoki parol noto\'g\'ri';
const TOO_MANY = "Juda ko'p noto'g'ri urinish. Birozdan keyin qayta urinib ko'ring.";

async function login(req, res) {
  const ip = clientIp(req);
  const name = String(req.body?.login || '').trim().toLowerCase().slice(0, 64);
  const password = String(req.body?.password || '');
  const acctLock = () => (name ? lockLeft(acctKey(name), Date.now(), MAX_ACCOUNT_FAILS) : 0);
  const locked = Math.max(lockLeft(ip), acctLock());
  if (locked) return res.status(429).json({ error: TOO_MANY, retry_after: locked });
  const ipLeft = recordFail(ip); // parol to'g'ri chiqsa qaytariladi (refundFail izohi)
  const acctLeft = name ? recordFail(acctKey(name), Date.now(), MAX_ACCOUNT_FAILS) : MAX_ACCOUNT_FAILS;
  const refund = () => { refundFail(ip); refundFail(acctKey(name)); };
  let user = null;
  let tv = 0;
  try {
    const { rows: [row] } = name ? await pool.query(`${USER_SQL} WHERE lower(w.login) = $1`, [name]) : { rows: [] };
    const ok = await verifyPassword(password, row ? row.password_hash : await DUMMY_HASH);
    if (row && ok) {
      refund();
      if (!row.is_active || row.employee_active === false) {
        fails.delete(ip);
        return res.status(403).json({ error: "Bu login o'chirib qo'yilgan. Adminga murojaat qiling." });
      }
      user = sessionUser(row, row.token_version);
      tv = row.token_version;
      if (mustRenew(user, password)) {
        await pool.query('UPDATE web_users SET must_change_password = true, updated_at = now() WHERE id = $1', [user.id]);
        user.must_change_password = true;
      }
      if (needs2fa(user) && !trusted(req, user.id, tv)) return await startTwoFactor(req, res, user, tv, row, ip);
    }
  } catch (err) {
    if (!user) refund(); // baza xatosi — odamning aybi emas
    console.error('login xatosi:', err);
    return res.status(503).json({ error: "Baza bilan aloqa yo'q. Birozdan keyin qayta urinib ko'ring." });
  }

  if (!user) {
    await audit.log({ id: null, login: name || '-' }, 'login.fail', '', { ip, ua: String(req.headers['user-agent'] || '').slice(0, 300) });
    if (ipLeft === 0 || acctLeft === 0) { // blok aynan shu urinishda boshlandi — bir marta xabar (audit M-5)
      const why = acctLeft === 0 ? `«${name}» loginiga 15 daqiqada ${MAX_ACCOUNT_FAILS} ta` : `bitta IP'dan 15 daqiqada ${MAX_FAILS} ta`;
      alertAdmins(`⚠️ Web panel: ${why} noto'g'ri parol.\nLogin: ${name || '-'}\nIP: ${ip}\n15 daqiqaga bloklandi. Bu siz bo'lmasangiz — parolni almashtiring.`)
        .catch((err) => console.error('ogohlantirish xatosi:', err.message));
    }
    const left = Math.min(ipLeft, acctLeft);
    if (left <= 0) return res.status(429).json({ error: TOO_MANY, retry_after: Math.max(lockLeft(ip), acctLock()) });
    return res.status(401).json({ error: WRONG, attempts_left: left });
  }
  fails.delete(ip);
  fails.delete(acctKey(name));
  if (user.id) await pool.query('UPDATE web_users SET last_login_at = now() WHERE id = $1', [user.id]).catch(() => {});
  const via = needs2fa(user) ? { via: 'trusted' } : {}; // 2FA'li, lekin kodsiz — shu brauzer ilgari kod bilan kirgan
  await audit.log(user, 'login', '', { ip, ua: String(req.headers['user-agent'] || '').slice(0, 300), ...via }); // qurilma — client lib.deviceName
  if (needs2fa(user)) setTrust(req, res, user.id, tv); // muddatini yangilaydi
  setSession(req, res, user.id, tv);
  res.json({ ok: true, user: await sessionInfo(user) });
}

const publicUser = (u) => ({
  id: u.id, login: u.login, full_name: u.full_name, display_name: u.display_name || null, employee_id: u.employee_id,
  must_change_password: u.must_change_password, rights: u.rights, has_telegram: Boolean(u.has_telegram),
});

/** publicUser + seller: kartalardagi o'z nomi(lar)i — bor bo'lsa panel tepasida «Mening zakazlarim / Hammasi». */
async function sessionInfo(u) {
  const mine = await myOrders(u).catch((err) => { console.error('sotuvchi aniqlash xatosi:', err); return null; });
  return { ...publicUser(u), seller: mine ? mine.names : [] };
}

/** Chiqish: shu loginning sessiyalari serverda ham tugaydi (token_version+1) — nusxalangan cookie ishlamay qoladi
 * (2026-12-13, audit M-2). Narxi: boshqa qurilmalardan ham chiqadi. */
async function logout(req, res) {
  const t = parseToken(parseCookies(req)[COOKIE_NAME]);
  res.clearCookie(TRUST_COOKIE); // keyingi kirishda yana Telegram kodi
  if (t && t.userId) {
    await pool.query('UPDATE web_users SET token_version = token_version + 1, updated_at = now() WHERE id = $1 AND token_version = $2',
      [t.userId, t.tv]).catch((err) => console.error('logout xatosi:', err.message));
  }
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
}

module.exports = {
  requireAuth, guard, login, verifyLogin, logout, setSession, publicUser, sessionInfo, issueToken, parseToken, sessionUser, USER_SQL, COOKIE_NAME,
  needs2fa, mustRenew, setTrust, trusted, TRUST_COOKIE, stepUp, stepUpNeeded, requireSudo, startSudo, sudo, sudoValid, SUDO_NEEDED, notifyOwner, backupLeft, replaceBackupCodes, makeBackupCodes, normBackup, newChallenge, liveChallenge, codeMatches, failTry, CODE_TRIES,
  lockLeft, recordFail, refundFail, acctKey, MAX_FAILS, MAX_ACCOUNT_FAILS, WINDOW_MS, parseCookies,
};
