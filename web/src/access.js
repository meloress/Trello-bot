/**
 * Panel loginlari (2026-12-07): kim qaysi sahifani ko'radi, nima qila oladi.
 * Sof funksiyalar — tests/test_access.js. Ruxsat serverda (auth.guard) shu xarita bilan tekshiriladi;
 * menyuda yashirish faqat qulaylik.
 */
const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

// Panel sahifalari — id'lar client/src/main.jsx'dagi menyu bilan bir xil
const PAGES = [
  { id: 'overview', label: 'Umumiy holat' },
  { id: 'orders', label: 'Zakaz bosqichlari' },
  { id: 'departments', label: "Bo'limlar" },
  { id: 'packing', label: 'Upakovka' },
  { id: 'claims', label: "Montaj da'volari" },
  { id: 'employees', label: 'Xodimlar' },
  { id: 'tasks', label: 'Vazifalar' },
  { id: 'checklist', label: 'Checklist' },
];
const ACTIONS = [
  { id: 'employee.add', label: "Yangi xodim qo'sha oladi" },
  { id: 'employee.edit', label: "Xodimni o'zgartira va ishdan bo'shata oladi" },
  { id: 'penalty.cancel', label: 'Jarimani bekor qila oladi' },
  { id: 'users.manage', label: "Panelga login ochib bera oladi va kim nima qilganini ko'radi" },
];
const ALL_PAGES = PAGES.map((p) => p.id);
const TEMPLATES = {
  viewer: { label: "Faqat ko'radi", pages: ALL_PAGES, actions: [] },
  editor: { label: "Ko'radi va o'zgartiradi", pages: ALL_PAGES, actions: ['employee.add', 'employee.edit', 'penalty.cancel'] },
};
const FULL_ROLES = ['admin', 'supervisor']; // admin va rahbar

const only = (list, known) => [...new Set((Array.isArray(list) ? list : []).filter((x) => known.some((k) => k.id === x)))];

/** user: { full?, employee_role, pages, actions } -> { full, pages, actions }. */
function rightsOf(user) {
  if (user.full || FULL_ROLES.includes(user.employee_role)) {
    return { full: true, pages: ALL_PAGES, actions: ACTIONS.map((a) => a.id) };
  }
  return { full: false, pages: only(user.pages, PAGES), actions: only(user.actions, ACTIONS) };
}

const can = (rights, right) => rights.full || rights.pages.includes(right) || rights.actions.includes(right);

// [method, yo'l regex, kerakli ruxsatlardan biri | 'any']. Bu yerda yo'q yo'l — rad etiladi.
const ROUTES = [
  ['GET', /^\/api\/a\/badges$/, 'any'],
  ['GET', /^\/api\/a\/overview$/, ['overview']],
  ['GET', /^\/api\/a\/orders$/, ['orders']],
  ['GET', /^\/api\/a\/departments$/, ['departments']],
  ['GET', /^\/api\/a\/packing(\/\d+)?$/, ['packing']],
  ['GET', /^\/api\/a\/claims(\/order\/[^/]+)?$/, ['claims']],
  ['GET', /^\/api\/a\/employees(\/\d+)?$/, ['employees']],
  ['GET', /^\/api\/a\/vazifa$/, ['tasks']],
  ['GET', /^\/api\/a\/vazifa\/\d+$/, ['tasks', 'employees']], // Xodim sahifasidagi vazifa oynasi
  ['GET', /^\/api\/a\/checklist$/, ['checklist']],
  ['GET', /^\/api\/a\/checklist\/\d+$/, ['checklist', 'employees']],
  ['GET', /^\/api\/employees\/(departments|trello-members)$/, ['employee.add', 'employee.edit']],
  ['POST', /^\/api\/employees$/, ['employee.add']],
  ['GET', /^\/api\/manage\/employees\/\d+$/, ['employee.edit']],
  ['POST', /^\/api\/manage\/employees\/\d+(\/active)?$/, ['employee.edit']],
  ['POST', /^\/api\/manage\/(vazifa\/penalties|checklist\/days)\/\d+\/cancel$/, ['penalty.cancel']],
  ['GET', /^\/api\/users$/, ['users.manage']],
  ['POST', /^\/api\/users(\/\d+(\/password)?)?$/, ['users.manage']],
  ['GET', /^\/api\/users\/\d+\/history$/, ['users.manage']],
  ['GET', /^\/api\/audit$/, ['users.manage']],
  ['GET', /^\/api\/me$/, 'any'],
  ['POST', /^\/api\/me\/(password|logout-all)$/, 'any'],
];

/** -> ruxsatlar ro'yxati (biri yetadi) | 'any' (kirgan har kim) | null (noma'lum — rad). */
function rightFor(method, path) {
  const hit = ROUTES.find(([m, re]) => m === method && re.test(path));
  return hit ? hit[2] : null;
}

/**
 * Login yaratish/o'zgartirish mumkinmi. target = { id, full } | null (yangi), newRights = { pages, actions } | null
 * (faqat holat/parol o'zgaradi). Xato matni yoki null.
 */
function canManage(actor, actorId, target, newRights) {
  if (target && target.id === actorId) return "O'z loginingizni bu yerda o'zgartira olmaysiz — Profil sahifasidan";
  if (actor.full) return null;
  if (target?.full) return "Admin yoki rahbarning loginiga tega olmaysiz";
  if (newRights) {
    const extra = [...only(newRights.pages, PAGES), ...only(newRights.actions, ACTIONS)].filter((r) => !can(actor, r));
    if (extra.length) return "O'zingizda yo'q ruxsatni boshqaga bera olmaysiz";
  }
  return null;
}

/** Login nomi: kichik harf, a-z 0-9 . _ -, 3–32 belgi; "admin" — zaxira kirish uchun band. */
function normLogin(s) {
  const v = String(s ?? '').trim().toLowerCase();
  return /^[a-z0-9._-]{3,32}$/.test(v) && v !== 'admin' ? v : null;
}

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(String(pw), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

async function verifyPassword(pw, stored) {
  const [kind, saltHex, hashHex] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const got = await scrypt(String(pw), Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(got, expected);
}

module.exports = { PAGES, ACTIONS, TEMPLATES, rightsOf, can, rightFor, canManage, normLogin, hashPassword, verifyPassword };
