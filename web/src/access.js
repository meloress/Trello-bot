/**
 * Panel loginlari (2026-12-07): kim qaysi sahifani ko'radi, nima qila oladi.
 * Sof funksiyalar — tests/test_access.js. Ruxsat serverda (auth.guard) shu xarita bilan tekshiriladi;
 * menyuda yashirish faqat qulaylik.
 */
const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);

// Panel sahifalari — id'lar client/src/App.jsx'dagi menyu bilan bir xil; hint — login oynasida bir qatorli izoh
const PAGES = [
  { id: 'overview', label: 'Umumiy holat', hint: 'Bosh ekran: zakazlar qayerda, kim kechikyapti' },
  { id: 'orders', label: 'Zakaz bosqichlari', hint: 'Har bir zakaz bosqichma-bosqich: reja va aslida' },
  { id: 'departments', label: "Bo'limlar", hint: "Har bir bo'limda kim ishlaydi, qancha ish ochiq" },
  { id: 'packing', label: 'Upakovka', hint: "Fasad va korpus upakovka: zakazlar, upakovkachilar puli, oylik hisobot" },
  { id: 'claims', label: "Montaj da'volari", hint: "Montajchilar yozgan da'volar va kim aybdor" },
  { id: 'prices', label: 'Narxlar', hint: "Detallar narxi (dollarda), kim qachon o'zgartirgani, Bazis nomlarini bog'lash" },
  { id: 'employees', label: 'Xodimlar', hint: 'Har bir xodimning bali, ishlari va kechikishlari' },
  { id: 'tasks', label: 'Vazifalar', hint: 'Vazifa botidagi topshiriqlar va ularning jarimalari' },
  { id: 'checklist', label: 'Checklist', hint: 'Kunlik savollarga javoblar va jarimalar' },
];
// needs — bu ish qaysi sahifada qilinadi (biri yetadi); belgilanganda o'sha sahifa ham avtomatik belgilanadi
const ACTIONS = [
  { id: 'employee.add', label: "Yangi xodim qo'sha oladi", hint: "Xodimlar sahifasida «Xodim qo'shish» tugmasi chiqadi", needs: ['employees'] },
  { id: 'employee.edit', label: "Xodimni o'zgartira va ishdan bo'shata oladi", hint: "Telefon, bo'lim, Trello'ni o'zgartiradi, ishdan bo'shatadi", needs: ['employees'] },
  { id: 'penalty.cancel', label: 'Jarimani bekor qila oladi', hint: 'Vazifa va checklist jarimasini bekor qiladi', needs: ['tasks', 'checklist', 'employees'] },
  { id: 'vazifa.manage', label: 'Vazifa beradi va boshqaradi', hint: "Paneldan yangi vazifa beradi; muddatini o'zgartiradi, boshqaga beradi, qabul qiladi, qaytaradi, bekor qiladi", needs: ['tasks'] },
  { id: 'checklist.manage', label: 'Checklist savollarini yozadi', hint: "Checklist sahifasida har kungi savollarni qo'shadi, o'zgartiradi, o'chiradi", needs: ['checklist'] },
  { id: 'packing.manage', label: 'Upakovkachi biriktiradi va bahoni tuzatadi', hint: "Zakazni odamga topshiradi, kim fasad/korpus upakovkachi ekanini belgilaydi, brigadir bahosini o'zgartiradi", needs: ['packing'] },
  { id: 'prices.manage', label: "Narxlarni o'zgartira oladi", hint: "Narxlar sahifasida detal, bo'lim, material va bog'lashni qo'shadi, o'zgartiradi, o'chiradi", needs: ['prices'] },
  { id: 'settings.manage', label: "Bo'lim va bot sozlamalarini o'zgartira oladi", hint: "«Sozlamalar» sahifasi: bo'lim qo'shadi, reja soatini, jarima jadvalini, eslatma vaqtlarini o'zgartiradi", needs: [] },
  { id: 'users.manage', label: "Panelga login ochib bera oladi va kim nima qilganini ko'radi", hint: "«Panelga kirish» va «Kim nima qildi» sahifalari ochiladi", needs: [] },
];
const ALL_PAGES = PAGES.map((p) => p.id);
const COMMON_PAGES = ALL_PAGES.filter((p) => p !== 'prices'); // narxlar shablonga kirmaydi — ataylab, qo'lda beriladi
// Tez tanlash. users.manage hech qaysi shablonda yo'q — uni faqat ataylab, qo'lda beriladi.
const TEMPLATES = {
  viewer: { label: 'Kuzatuvchi', hint: "Narxlardan boshqa hamma sahifani ko'radi, hech narsani o'zgartirmaydi", pages: COMMON_PAGES, actions: [] },
  accountant: { label: 'Buxgalter', hint: 'Xodimlar bali, vazifa va checklist jarimalari', pages: ['employees', 'tasks', 'checklist'], actions: [] },
  self: { label: 'Ishchi (faqat o\'zi)', hint: "Faqat «Mening sahifam»: o'z bali, ishlari, jarimalari. Loginni xodimga bog'lang", pages: [], actions: [] },
  head: { label: "Bo'lim boshlig'i", hint: "Narxlardan boshqa hamma sahifa, xodim qo'shadi va o'zgartiradi, jarimani bekor qiladi",
    pages: COMMON_PAGES, actions: ['employee.add', 'employee.edit', 'penalty.cancel'] },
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
  ['GET', /^\/api\/a\/packing(\/\d+|\/report)?$/, ['packing']],
  ['GET', /^\/api\/a\/claims(\/order\/[^/]+)?$/, ['claims']],
  ['GET', /^\/api\/a\/employees(\/\d+)?$/, ['employees']],
  // Mening sahifam: kirgan har kim, lekin server faqat loginga bog'langan xodimni beradi (analytics.js /me)
  ['GET', /^\/api\/a\/me(\/vazifa\/\d+|\/checklist)?$/, 'any'],
  ['GET', /^\/api\/a\/vazifa$/, ['tasks']],
  ['GET', /^\/api\/a\/vazifa\/\d+$/, ['tasks', 'employees']], // Xodim sahifasidagi vazifa oynasi
  ['GET', /^\/api\/a\/checklist$/, ['checklist']],
  ['GET', /^\/api\/a\/checklist\/\d+$/, ['checklist', 'employees']],
  ['GET', /^\/api\/employees\/(departments|trello-members)$/, ['employee.add', 'employee.edit']],
  ['POST', /^\/api\/employees$/, ['employee.add']],
  ['GET', /^\/api\/employees\/titles$/, ['employee.add', 'employee.edit', 'settings.manage']],
  ['POST', /^\/api\/employees\/titles$/, ['settings.manage']],
  ['DELETE', /^\/api\/employees\/titles\/\d+$/, ['settings.manage']],
  ['GET', /^\/api\/manage\/employees\/\d+$/, ['employee.edit']],
  ['POST', /^\/api\/manage\/employees\/\d+(\/active)?$/, ['employee.edit']],
  ['POST', /^\/api\/manage\/(vazifa\/penalties|checklist\/days)\/\d+\/cancel$/, ['penalty.cancel']],
  // 'full' — hech qaysi sahifa/amal emas: faqat admin va rahbar (user: "faqat admin bilan rahbar"), boshqaga berib bo'lmaydi
  ['POST', /^\/api\/manage\/ball$/, ['full']],
  ['PUT', /^\/api\/manage\/ball\/\d+$/, ['full']],
  // Upakovka (2026-12-12, TZ §7: "kim upakovkachi biriktira oladi, kim narxlarni o'zgartira oladi" — sozlanadi)
  ['GET', /^\/api\/manage\/packing\/people$/, ['packing.manage']],
  ['POST', /^\/api\/manage\/packing\/\d+\/(assignees|rating)$/, ['packing.manage']],
  ['GET', /^\/api\/packing\/settings$/, ['packing', 'settings.manage']],
  ['POST', /^\/api\/packing\/settings\/(fasad|korpus)$/, ['settings.manage']],
  ['POST', /^\/api\/packing\/packers\/(fasad|korpus)$/, ['packing.manage']],
  // Narx bazasi (2026-12-26)
  ['GET', /^\/api\/prices(\/history)?$/, ['prices']],
  ['POST', /^\/api\/prices\/(items|sections|materials|links|items\/\d+\/restore)$/, ['prices.manage']],
  ['PUT', /^\/api\/prices\/(sections|materials|links|items\/\d+)$/, ['prices.manage']],
  ['DELETE', /^\/api\/prices\/(sections|materials|links|items\/\d+)$/, ['prices.manage']],
  ['GET', /^\/api\/vazifa\/options$/, ['vazifa.manage']],
  ['POST', /^\/api\/vazifa\/tasks$/, ['vazifa.manage']],
  ['POST', /^\/api\/vazifa\/tasks\/\d+\/(approve|back|cancel|deadline|reassign)$/, ['vazifa.manage']],
  ['GET', /^\/api\/vazifa\/settings$/, ['settings.manage']],
  ['PUT', /^\/api\/vazifa\/settings$/, ['settings.manage']],
  ['DELETE', /^\/api\/vazifa\/groups\/\d+$/, ['settings.manage']],
  ['GET', /^\/api\/checklist\/questions$/, ['checklist.manage']],
  ['POST', /^\/api\/checklist\/questions(\/\d+\/up)?$/, ['checklist.manage']],
  ['PUT', /^\/api\/checklist\/questions\/\d+$/, ['checklist.manage']],
  ['DELETE', /^\/api\/checklist\/questions\/\d+$/, ['checklist.manage']],
  ['GET', /^\/api\/checklist\/settings$/, ['settings.manage']],
  ['PUT', /^\/api\/checklist\/(settings|leaders\/\d+|viewers\/\d+)$/, ['settings.manage']],
  ['GET', /^\/api\/settings\/trello$/, ['settings.manage']],
  ['POST', /^\/api\/settings\/trello\/(settings|reminders|rules|departments)$/, ['settings.manage']],
  ['POST', /^\/api\/settings\/trello\/(rules|departments)\/\d+$/, ['settings.manage']],
  ['PUT', /^\/api\/settings\/trello\/reminders\/\d+$/, ['settings.manage']],
  ['DELETE', /^\/api\/settings\/trello\/(reminders|rules|departments)\/\d+$/, ['settings.manage']],
  ['GET', /^\/api\/users$/, ['users.manage']],
  ['POST', /^\/api\/users(\/\d+(\/password)?)?$/, ['users.manage']],
  ['GET', /^\/api\/users\/\d+\/history$/, ['users.manage']],
  ['GET', /^\/api\/audit$/, ['users.manage']],
  ['GET', /^\/api\/me(\/admins)?$/, 'any'], // admins — yopiq sahifada "kimga aytish" ro'yxati
  ['POST', /^\/api\/me\/(password|logout-all|backup-codes|sudo|profile)$/, 'any'],
  ['GET', /^\/api\/faces(\/\d+)?$/, 'any'], // ism va rasmlar; faqat o'zini ko'radigan loginga — faqat o'ziniki (face.seesOthers)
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
  // Sizda yo'q ruxsati bor login: parolini almashtirib o'sha login bilan kirib bo'lmasin (2026-12-12 audit)
  if (target && [...only(target.pages, PAGES), ...only(target.actions, ACTIONS)].some((r) => !can(actor, r))) {
    return "Sizda yo'q ruxsati bor loginga tega olmaysiz";
  }
  if (newRights) {
    const extra = [...only(newRights.pages, PAGES), ...only(newRights.actions, ACTIONS)].filter((r) => !can(actor, r));
    if (extra.length) return "O'zingizda yo'q ruxsatni boshqaga bera olmaysiz";
  }
  return null;
}

/**
 * Xodim qo'shish/o'zgartirish/bo'shatish: admin/rahbar bo'lmagan login hech kimni admin/rahbar qilmaydi,
 * admin/rahbarga va o'zining xodimiga tegmaydi (aks holda o'zini admin qilib, hamma ruxsatni olardi — 2026-12-12 audit).
 * user = req.user, current = { id, role } | null (yangi xodim), newRole — formadagi rol. Xato matni yoki null.
 */
function employeeDenied(user, current, newRole) {
  if (user.rights.full) return null;
  if (current && user.employee_id === current.id) return "O'zingizni bu yerda o'zgartira olmaysiz";
  if ((current && FULL_ROLES.includes(current.role)) || FULL_ROLES.includes(newRole)) {
    return "Admin va rahbarni faqat admin yoki rahbar qo'shadi va o'zgartiradi";
  }
  return null;
}

/** Admin/rahbar roli beriladi yoki olinadi -> Telegram kodi (auth.requireSudo) kerak: ochiq qolgan kompyuterda begona odam
 * oddiy xodimni admin qilib (uning logini to'liq huquq oladi) yoki adminni tushirib ketmasin (2026-12-13, user). */
const roleNeedsSudo = (oldRole, newRole) => (oldRole ?? null) !== (newRole ?? null)
  && (FULL_ROLES.includes(oldRole) || FULL_ROLES.includes(newRole));

/** Login nomi: kichik harf, a-z 0-9 . _ -, 3–32 belgi; "admin" band (eski umumiy kirish — yangi odam shu nom bilan ko'rinmasin). */
function normLogin(s) {
  const v = String(s ?? '').trim().toLowerCase();
  return /^[a-z0-9._-]{3,32}$/.test(v) && v !== 'admin' ? v : null;
}

// Parol talabi (2026-12-13, audit L-1): kamida 10 belgi, mashhur parol/naqsh emas, login yoki ism emas.
const MIN_PASSWORD = 10;
const COMMON = new Set(`123456789 1234567890 0123456789 9876543210 12345678910 1111111111 0000000000 qwertyuiop
qwerty1234 qwerty12345 1q2w3e4r5t 1qaz2wsx3edc password password1 password12 password123 passw0rd123 parol12345
parolparol iloveyou12 abcdefghij abc1234567 asdfghjkl1 zxcvbnm123 admin12345 administrator adminadmin
melores123 melores2026 melores2025 melores1234 meloresmebel toshkent123 tashkent123 uzbekistan uzbekistan1
salom12345 assalomu123 1234qwer qwer1234asdf`.split(/\s+/));

/** -> xato matni yoki null. ctx: { login, full_name } — parolda bo'lmasin. */
function passwordProblem(pw, ctx = {}) {
  const p = String(pw ?? '');
  if (p.length < MIN_PASSWORD) return `Parol kamida ${MIN_PASSWORD} ta belgi bo'lsin`;
  if (p.length > 200) return 'Parol juda uzun';
  const low = p.toLowerCase();
  const digitsSeq = '01234567890123456789';
  const lettersSeq = 'abcdefghijklmnopqrstuvwxyz';
  const kbd = 'qwertyuiopasdfghjklzxcvbnm';
  if (COMMON.has(low) || /^(.)\1+$/.test(p) || [digitsSeq, [...digitsSeq].reverse().join(''), lettersSeq, kbd].some((s) => s.includes(low))
    || /^(melores|parol|password|qwerty|admin)/.test(low)) {
    return "Bu parolni topish oson — boshqasini o'ylang (so'z + raqam + belgi aralash)";
  }
  const words = [ctx.login, ...String(ctx.full_name || '').split(/\s+/)].map((w) => String(w || '').toLowerCase()).filter((w) => w.length >= 4);
  if (words.some((w) => low.includes(w))) return "Parolda login yoki ismingiz bo'lmasin";
  return null;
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

module.exports = {
  PAGES, ACTIONS, TEMPLATES, rightsOf, can, rightFor, canManage, employeeDenied, roleNeedsSudo, FULL_ROLES, normLogin, hashPassword, verifyPassword,
  passwordProblem, MIN_PASSWORD,
};
