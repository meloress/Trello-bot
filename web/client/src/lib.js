import { useEffect, useRef, useState, useCallback, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

/* ---------- API ---------- */

export class Unauthorized extends Error {}

let sudoAsk = null; // App.jsx: SudoDialog askSudo
export const onSudo = (fn) => { sudoAsk = fn; };

export async function api(path, options = {}) {
  const { retried, ...opts } = options;
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    ...opts,
  }).catch(() => { throw new Error("Server bilan aloqa yo'q. Internetni tekshirib, qayta urinib ko'ring"); });
  if (res.status === 401 && !path.startsWith('/api/login')) { // login va 2FA'da 401 = noto'g'ri parol/kod, sessiya tugashi emas
    window.dispatchEvent(new Event('unauthorized'));
    throw new Unauthorized('unauthorized');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && data.sudo && sudoAsk && !retried) { // loginlar bilan ishlash: Telegram kodi, keyin qayta yuboriladi
    if (await sudoAsk()) return api(path, { ...options, retried: true });
    data.error = 'Tasdiqlanmadi — amal bajarilmadi';
  }
  if (!res.ok) {
    const err = new Error(data.error || `Xatolik (${res.status})`);
    Object.assign(err, { field: data.field, status: res.status, data }); // forma xatoni shu maydon ostida ko'rsatadi
    throw err;
  }
  return data;
}

/* ---------- Kim kirgan va nima qila oladi (server ham tekshiradi — bu faqat tugmalarni yashirish) ---------- */

let me = null;
export const setMe = (u) => { me = u; };
export const currentUser = () => me;

/* Rasm va qo'yilgan ismlar (/api/faces): ro'yxatlar xodimni ismi bilan biladi, shuning uchun kalit — asl ism. */
let faces = new Map();
const faceSubs = new Set();
const faceKey = (name) => String(name || '').trim().toLowerCase();
export const loadFaces = () => api('/api/faces').then((rows) => {
  faces = new Map(rows.flatMap((r) => {
    const f = { nick: r.display_name, photo: r.v ? `/api/faces/${r.id}?v=${r.v}` : null };
    return [r.full_name, r.employee_name].filter(Boolean).map((n) => [faceKey(n), f]);
  }));
  faceSubs.forEach((fn) => fn());
}).catch(() => {}); // rasmsiz ham ishlaydi — bosh harflar
const onFaces = (fn) => { faceSubs.add(fn); return () => faceSubs.delete(fn); };
/** -> { photo, nick } | undefined */
export const useFace = (name) => useSyncExternalStore(onFaces, () => faces.get(faceKey(name)));
export const getMe = () => me;
/** right = sahifa id'si ('orders') yoki amal ('employee.add', 'penalty.cancel', ...). */
/** Shu xodimni tahrirlay oladimi (server: access.employeeDenied) — har doim rad etiladigan tugma ko'rinmasin. */
export const canEditEmployee = (e) => can('employee.edit')
  && (me.rights.full || (!['admin', 'supervisor'].includes(e.role) && e.id !== me.employee_id));
export const can = (right) => Boolean(me && (me.rights.full || me.rights.pages.includes(right) || me.rights.actions.includes(right)));

const LIVE_MS = 30e3;

let warmed = null; // { path, data } — kirish animatsiyasi paytida oldindan so'ralgan bitta javob
export const warmUp = (path) => { const data = api(path); data.catch(() => {}); warmed = { path, data }; };
/** Oldindan so'ralgan bo'lsa — o'shani (bir marta), bo'lmasa yangi so'rov */
const fresh = (path) => {
  const w = warmed;
  warmed = null;
  return w?.path === path ? w.data : api(path);
};

/** GET + loading/error holati; `path` o'zgarsa qayta yuklaydi. live — sahifa ochiq turganda jimgina yangilanib turadi. */
export function useApi(path, { live = false } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: true, path: null });
  const last = useRef(0); // eng oxirgi so'rov: kech kelgan eski javob yangisining (boshqa davrning) ustiga yozilmasin
  const load = useCallback(() => {
    const n = ++last.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    fresh(path)
      .then((data) => n === last.current && setState({ data, error: null, loading: false, path }))
      // qayta yuklash uzilsa shu so'rovning ekrandagi ma'lumoti qoladi: ustidagi oyna (bir martalik parol, zaxira kodlar) yopilib ketmasin
      .catch((err) => n === last.current && !(err instanceof Unauthorized)
        && setState((s) => (s.data && s.path === path ? { ...s, loading: false } : { data: null, error: err.message, loading: false, path })));
    return () => { last.current++; };
  }, [path]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!live) return undefined;
    let alive = true;
    const pull = () => {
      if (document.hidden) return;
      // o'zgarmagan bo'lsa ekran qayta chizilmaydi; xato bo'lsa eski ma'lumot turaveradi
      api(path).then((data) => alive && setState((s) => (s.loading || JSON.stringify(s.data) === JSON.stringify(data) ? s : { data, error: null, loading: false, path })))
        .catch(() => {});
    };
    const t = setInterval(pull, LIVE_MS);
    document.addEventListener('visibilitychange', pull); // boshqa oynadan qaytganda darhol
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', pull); };
  }, [path, live]);
  return { ...state, reload: load };
}

/**
 * Oyna ichidagi so'rov (path null — oyna yopiq). Boshqa qator ochilsa eski javob kech kelib yangisining o'rniga chiqmaydi;
 * uzilsa error — "ma'lumot yo'q" bilan adashmasin. key o'zgarsa qayta so'raydi.
 */
export function useDetail(path, key) {
  const [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    setState({ data: null, error: null });
    if (!path) return undefined;
    let alive = true;
    api(path).then((data) => alive && setState({ data, error: null }))
      .catch((err) => alive && setState({ data: null, error: err.message }));
    return () => { alive = false; };
  }, [path, key]);
  return state;
}

/* ---------- Davr (Toshkent kuni) ---------- */

const pad = (n) => String(n).padStart(2, '0');
export function tashkentToday() {
  return new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
}
function shift(day, days) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const PRESETS = [
  { id: 'month', label: 'Bu oy' },
  { id: 'prev', label: "O'tgan oy" },
  { id: '7', label: '7 kun' },
  { id: '30', label: '30 kun' },
  { id: '90', label: '90 kun' },
];

export function presetRange(id) {
  const today = tashkentToday();
  if (id === 'prev') {
    const first = `${today.slice(0, 8)}01`;
    const last = shift(first, -1);
    return { from: `${last.slice(0, 8)}01`, to: last };
  }
  if (['7', '30', '90'].includes(id)) return { from: shift(today, -(Number(id) - 1)), to: today };
  return { from: `${today.slice(0, 8)}01`, to: today };
}

// scope: sotuvchining «Hammasi» tanlovi (App.jsx); yo'q bo'lsa server sotuvchiga o'z zakazlarini beradi
export const qs = (range) => `from=${range.from}&to=${range.to}${range.scope === 'all' ? '&scope=all' : ''}`;

/* ---------- Formatlash ---------- */

const nf1 = new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 2 });

/** Ball: ishorasi bilan, 2 xonagacha, vergul bilan (botlar ham shunday yozadi). */
export function fmtBall(v) {
  const n = Math.round(Number(v || 0) * 100) / 100;
  if (n === 0) return '0';
  return (n > 0 ? '+' : '−') + nf2.format(Math.abs(n)).replace('.', ',');
}
export const ballTone = (v) => (v > 0 ? 'text-good' : v < 0 ? 'text-bad' : 'text-soft');

export const fmtPct = (v) => (v === null || v === undefined ? '—' : `${nf1.format(v).replace('.', ',')}%`);
/** Narx bazasi: 1234.5 -> "1 234,5 $" (4 xonagacha, yaxlitlanmaydi). */
export const fmtUsd = (v) => {
  if (v === null || v === undefined) return '—';
  const [a, b] = String(v).split('.');
  return `${a.replace(/\B(?=(\d{3})+$)/g, ' ')}${b ? `,${b}` : ''} $`;
};
export const fmtNum = (v) => (v === null || v === undefined ? '—' : nf1.format(v).replace('.', ','));

/** Soat -> "2 kun 5 soat" / "45 daqiqa". */
export function fmtHours(h) {
  if (h === null || h === undefined) return '—';
  const total = Math.round(Number(h) * 60);
  if (total < 60) return `${total} daqiqa`;
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  if (!days) return `${hours} soat`;
  return hours ? `${days} kun ${hours} soat` : `${days} kun`;
}

/** ISO -> Toshkent "dd.mm.yyyy hh:mm" (yil faqat joriy yil bo'lmasa). */
export function fmtDt(iso, { time = true, year = false } = {}) {
  if (!iso) return '—';
  const d = new Date(new Date(iso).getTime() + 5 * 3600e3);
  const sameYear = d.getUTCFullYear() === new Date().getUTCFullYear();
  const date = `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}${sameYear && !year ? '' : `.${d.getUTCFullYear()}`}`;
  return time ? `${date} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : date;
}
/** "Oxirgi kirish" uchun: hozirgina / 25 daqiqa oldin / bugun 08:10 / kecha 23:50 / 4 kun oldin / 20.11 (Toshkent kuni). */
export function fmtAgo(iso, now = Date.now()) {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  const min = Math.floor((now - t) / 60e3);
  if (min < 1) return 'hozirgina';
  if (min < 60) return `${min} daqiqa oldin`;
  const day = (ms) => Math.floor((ms + 5 * 3600e3) / 86400e3); // Toshkent kuni raqami
  const days = day(now) - day(t);
  const hm = fmtDt(iso).slice(-5);
  if (days === 0) return `bugun ${hm}`;
  if (days === 1) return `kecha ${hm}`;
  if (days < 7) return `${days} kun oldin`;
  return fmtDt(iso, { time: false });
}
export const fmtDay = (day) => (day ? `${day.slice(8, 10)}.${day.slice(5, 7)}` : '—');

export const ROLE = {
  admin: 'Admin', supervisor: 'Rahbar', observer: 'Kuzatuvchi',
  brigadier: 'Brigadir', worker: 'Ishchi', seller: 'Sotuvchi',
};
/** Lavozim bo'lsa — lavozim nomi ("Haydovchi"), aks holda rol. full: "Haydovchi (Ishchi kabi)". */
export const roleName = (x, full = false) => (x?.title ? (full ? `${x.title} (${ROLE[x.role] || x.role} kabi)` : x.title) : ROLE[x?.role] || x?.role || '');

export const VAZIFA_STATUS = {
  sent: 'Yuborildi', accepted: 'Bajarilmoqda', refused: 'Rad etildi', review: 'Tekshiruvda',
  done: 'Yopildi', cancelled: 'Bekor qilindi',
};
export const STAGE_STATUS = { active: 'Ishda', overdue: 'Kechikdi', stopped: "To'xtatilgan", pending_setup: 'Sozlanmagan' };

/* ---------- CSV eksport (Excel ochadi: UTF-8 BOM + ;) ---------- */

/** CSV katagi. "=..." kabi matn Excel'da formula bo'lib ishlamasin (karta/vazifa nomini har kim yozadi) — oldiga ' qo'yiladi; manfiy son tegilmaydi. */
export function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d[\d ]*([.,]\d+)?$/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Katak matni (qidiruv va Excel): vaqt ekrandagidek Toshkent vaqtida, bazadagi UTC satri emas. */
export function cellText(c, r, opts) {
  const v = c.csv ? c.csv(r) : r[c.key];
  return typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:/.test(v) ? fmtDt(v, opts) : v ?? '';
}

export function downloadCsv(filename, cols, rows) {
  const cell = csvCell;
  const columns = cols.filter((c) => c.csv !== false); // tugma ustunlari Excel'ga chiqmaydi
  const lines = [columns.map((c) => cell(c.label)).join(';')];
  for (const r of rows) lines.push(columns.map((c) => cell(cellText(c, r, { year: true }))).join(';'));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- Marshrut (#/sahifa/param) ---------- */

export function useRoute() {
  const read = () => window.location.hash.replace(/^#\/?/, '').split('/');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    // Sahifa almashishi: brauzer qo'llasa silliq o'tish (View Transitions), aks holda oddiy almashtirish.
    const on = () => {
      if (!document.startViewTransition) return setRoute(read());
      document.startViewTransition(() => flushSync(() => setRoute(read())));
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
export const go = (path) => {
  window.location.hash = `#/${path}`;
};

/**
 * Login oynasi: ish (action) belgilanganda u qilinadigan sahifa ham kerak. Birortasi belgilanmagan bo'lsa,
 * bera oladiganlaridan birinchisini qo'shadi. -> { value, added: sahifa id | null }
 */
/**
 * Vazifa «Kimga?» (bir nechta bo'lim): belgilangan bo'limlar xodimlari, bo'lim tartibida (botning PICKER'i).
 * Ikki bo'limda turgan odam bir marta — birinchisida (vazifa bo'limi o'shaniki). Bo'sh bo'lim ham qoladi.
 */
export function pickGroups(departments, keys) {
  const seen = new Set();
  return (departments || []).filter((d) => keys.includes(d.key)).map((d) => ({
    ...d, people: d.people.filter((p) => !seen.has(p.id) && seen.add(p.id)),
  }));
}

/** Tanlangan odamlar -> bot uchun [{dep, assignee_id}] (ko'rinmay qolganlar — o'chirilgan bo'limniki — tushadi). */
export function pickList(groups, ids) {
  return groups.flatMap((g) => g.people.filter((p) => ids.includes(p.id)).map((p) => ({ dep: g.key, assignee_id: p.id })));
}

export function withNeededPages(value, action, allowed = () => true) {
  const needs = action.needs || [];
  const can = needs.filter(allowed);
  if (!needs.length || needs.some((p) => value.pages.includes(p)) || !can.length) return { value, added: null };
  return { value: { ...value, pages: [...value.pages, can[0]] }, added: can[0] };
}
/** Ish belgilangan, lekin sahifasi yopiq — tugma hech qayerda ko'rinmaydi. */
export const pagesMissing = (value, action) => Boolean(action.needs?.length) && value.actions.includes(action.id)
  && !action.needs.some((p) => value.pages.includes(p));

/** Telegramda yuborishga tayyor matn: yangi login yoki tiklangan parol. */
export function loginMessage({ name, login, password, origin, pages, reset }) {
  return [
    `Assalomu alaykum, ${name}!`,
    reset ? 'Melores panelidagi parolingiz yangilandi.' : 'Sizga Melores boshqaruv paneliga kirish ochildi.',
    '',
    `Panel: ${origin}`,
    `Login: ${login}`,
    `Parol: ${password}`,
    '',
    ...(pages ? [`Ko'rasiz: ${pages}`, ''] : []),
    "Kirganingizda o'zingizga yangi parol qo'yasiz — bu parol keyin ishlamaydi.",
  ].join('\n');
}

/* ---------- Kim nima qildi ---------- */
export const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const WEEKDAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
const tashkent = (iso) => new Date(new Date(iso).getTime() + 5 * 3600e3); // UTC getterlari Toshkent vaqtini beradi
/** Toshkent kuni: YYYY-MM-DD (guruhlash kaliti). */
export const dayKey = (iso) => tashkent(iso).toISOString().slice(0, 10);
/** Kun sarlavhasi: Bugun / Kecha / "4 dekabr, juma" (boshqa yil — yili bilan). */
export function dayLabel(iso, now = Date.now()) {
  const d = tashkent(iso);
  const diff = Math.round((Date.parse(dayKey(now)) - Date.parse(dayKey(iso))) / 86400e3);
  if (diff === 0) return 'Bugun';
  if (diff === 1) return 'Kecha';
  const year = d.getUTCFullYear() === tashkent(now).getUTCFullYear() ? '' : ` ${d.getUTCFullYear()}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year}, ${WEEKDAYS[d.getUTCDay()]}`;
}

/** Login bloki tugashigacha: "14 daqiqa 05 soniya" / "45 soniya". */
export const fmtWait = (s) => (s >= 60 ? `${Math.floor(s / 60)} daqiqa ${String(s % 60).padStart(2, '0')} soniya` : `${s} soniya`);

const MIN_PASSWORD = 10; // server ham shuni (va mashhur parollarni) tekshiradi (access.js passwordProblem)
/**
 * Yangi parol formasi yozilayotganda: next '' | 'short' | 'same' | 'ok', again '' | 'typing' | 'mismatch' | 'match'.
 * 'typing' — ikkinchisi hali birinchisining boshi, xato demaymiz. ready — tugma ochiladi.
 */
export function newPasswordState({ old, next, again }) {
  const n = !next ? '' : next.length < MIN_PASSWORD ? 'short' : old && next === old ? 'same' : 'ok';
  const a = !again ? '' : again === next ? 'match' : next.startsWith(again) ? 'typing' : 'mismatch';
  return { next: n, missing: Math.max(0, MIN_PASSWORD - next.length), again: a, ready: Boolean(old) && n === 'ok' && a === 'match' };
}

/** User-Agent -> "Chrome · Windows" (bilinmasa null). Server login'da xom UA'ni saqlaydi. */
export function deviceName(ua) {
  const s = String(ua || '');
  const browser = [[/Edg\//, 'Edge'], [/OPR\/|Opera/, 'Opera'], [/YaBrowser/, 'Yandex'], [/Firefox\//, 'Firefox'],
    [/Chrome\/|CriOS/, 'Chrome'], [/Version\/.*Safari/, 'Safari']].find(([re]) => re.test(s))?.[1];
  const os = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Mac OS X|Macintosh/, 'Mac'],
    [/Linux/, 'Linux']].find(([re]) => re.test(s))?.[1];
  return [browser, os].filter(Boolean).join(' · ') || null;
}

/* ---------- Sozlamalar (Trello bot) — sahifa va "Kim nima qildi" uchun bitta nomlar ro'yxati ---------- */

// type: int | num | time | bool. Tartib — sahifadagi tartib (eng ko'p kerak bo'ladiganlari tepada).
export const BOT_SETTINGS = [
  { k: 'deadline_warning_hours', label: 'Muddat yaqinlashganda ogohlantirish', unit: 'soat qolganda', type: 'int', min: 1,
    hint: 'Ish muddatiga shuncha soat qolganda xodimga va rahbarga xabar boradi' },
  { k: 'overdue_repeat_hours', label: 'Kechikkan ish haqida qayta eslatish', unit: 'soatda bir', type: 'int', min: 0,
    hint: "Muddati o'tgan ish haqida har shuncha soatda yana xabar boradi. 0 — qayta eslatmaydi" },
  { k: 'report_time', label: 'Kechki hisobot vaqti', type: 'time', hint: 'Rahbarlarga kunlik hisobot shu vaqtda boradi' },
  { k: 'order_topics_time', label: 'Zakaz rasmlari vaqti', type: 'time', hint: 'Har bir zakazning holat rasmi guruhga har kuni shu vaqtda chiqadi' },
  { k: 'default_penalty_multiplier', label: "Jarima ko'paytiruvchisi", type: 'num', min: 0.01, max: 10, step: 0.1,
    hint: "Har bir kechikish jarimasi shu songa ko'paytiriladi. 1 — jadvaldagidek" },
  { k: 'brigade_share_ratio', label: 'Brigadir ulushi', type: 'num', min: 0, max: 1, step: 0.01,
    hint: 'Ishchiga yozilgan ball shu ulushda brigadiriga ham yoziladi. 0,33 — uchdan biri, 0 — yozilmaydi' },
  { k: 'penalize_all_assignees', label: 'Ishni bir necha kishi qilsa, ball hammasiga yoziladi', type: 'bool',
    hint: "O'chirilsa — faqat asosiy ijrochiga" },
  { k: 'plus_ball_per_day', label: 'Erta bitirganga bonus', unit: 'ball', type: 'int', min: 1,
    hint: "Muddatdan har to'liq kun oldin bitirgani uchun shuncha ball" },
  { k: 'plus_ball_max_days', label: "Bonus ko'pi bilan necha kunga", unit: 'kun', type: 'int', min: 1,
    hint: "Bundan ham oldin bitirsa, bonus oshmaydi" },
  { k: 'balls_per_day_shift', label: 'Oylik kuni surilishi', unit: 'minus ballga 1 kun', type: 'int', min: 1,
    hint: 'Oy davomida har shuncha minus ball uchun oylik bir kun kechroq beriladi (asosiy kun — 15-sana)' },
  { k: 'daily_quota_points_per_worker', label: 'Kunlik norma (bir ishchiga)', type: 'int', min: 1,
    hint: "Faqat Mini App statistikasida reja bilan solishtirish uchun" },
  { k: 'lead_follow_up_threshold_days', label: 'Sotuvchiga lid eslatmasi', unit: 'kun javobsiz', type: 'int', min: 1,
    hint: 'Lid shuncha kun javobsiz qolsa, sotuvchiga eslatiladi' },
];
export const DEPT_FIELD = {
  name: 'Nomi', default_sla_hours: 'Reja (soat)', trello_list_id: "Trello ro'yxati", trello_label: "Trello yorlig'i",
  trello_start_list: "Boshlanish ro'yxati", telegram_chat_id: 'Telegram guruh', factory_name: 'Zavod',
  silent_penalty: 'Ballni xodimga aytmaslik', is_hidden: 'Yashirin',
};
export const URGENCY = { info: 'Oddiy', warning: 'Ogohlantirish', urgent: 'Shoshilinch' };
const VAZIFA_SETTING = { refuse_window_min: 'Rad etish vaqti (daqiqa)', warn_before_min: 'Muddatdan oldin ogohlantirish (daqiqa)',
  review_remind_hours: 'Tekshiruv eslatmasi (soat)', deadline_presets: 'Muddat tugmalari', stats_times: 'Statistika vaqtlari' };
const CHECKLIST_SETTING = { penalty_per_question: 'Javobsiz savol uchun jarima', start_time: 'Savol yuborish vaqti',
  deadline_time: 'Javob muddati', remind_every_min: "Eslatish oralig'i (daqiqa)", points: 'Ball variantlari' };
const PACKING_LABEL = { unit: 'Birlik', base_price: 'Narx', price_sized: 'Razmerli narx', price_block_qr: 'Blokli QR narx',
  price_block_check: 'Blokli ptichka narx', fast_hours: 'Bonus muddati (soat)', slow_hours: 'Jarima muddati (soat)', fast_bonus: 'Bonus',
  slow_penalty: 'Jarima', rating_bonus: '«Bonus» bahosi', rating_bad: '«Sifatsiz» bahosi', checklist: 'Sifat nazorati',
  done_list: 'Tayyor bo\'lgach list', start_list: 'Upakovka listi' };
const PRICE_FIELD = { nom: 'Nomi', bolim: "Bo'limi", narx: 'Narxi', bazis: 'Bazisdagi nomi', plan: '1C dagi detal', plan_kerakmas: 'Hisobga kirmaydi',
  birlik: "O'lchovi", list_m2: 'Bitta list, m²', kvadrat: 'Kvadrat material', izoh: 'Izoh' };
const PRICE_SECTION = { bolim: "Bo'lim", material: 'Kvadrat material', link: "Bazis nomini bog'lash" };
const priceVal = (k, v) => (k === 'narx' && v !== null && v !== undefined ? fmtUsd(v) : settingVal(v));
const SETTING_LABEL = { ...DEPT_FIELD, ...VAZIFA_SETTING, ...CHECKLIST_SETTING, ...Object.fromEntries(BOT_SETTINGS.map((x) => [x.k, x.label])) };
const settingVal = (v) => (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) ? "yo'q"
  : v === true ? 'ha' : v === false ? "yo'q" : Array.isArray(v) ? v.join(', ') : String(v));
const urgencyText = (s) => (s ? Object.entries(URGENCY).reduce((t, [k, v]) => t.replaceAll(`(${k})`, `(${v.toLowerCase()})`), String(s)) : s);

export const ACTION_SHORT = {
  'employee.add': "Xodim qo'shadi",
  'settings.manage': "Sozlamalarni o'zgartiradi",
  'vazifa.manage': 'Vazifa beradi',
  'checklist.manage': 'Checklist savolini yozadi',
  'prices.manage': "Narxlarni o'zgartiradi",
  'employee.edit': "Xodimni o'zgartiradi",
  'penalty.cancel': 'Jarimani bekor qiladi',
  'users.manage': 'Login ochadi',
};
const FIELD = { full_name: 'Ism', phone_number: 'Telefon', role: 'Rol', title: 'Lavozim', department: "Bo'lim", department_id: "Bo'lim",
  brigade: 'Brigada', brigade_id: 'Brigada', trello_username: 'Trello' };
const BOTS = { vazifa: 'Vazifa boti', checklist: 'Checklist boti', trello: 'Trello bot' };

/**
 * Jurnal yozuvining tafsiloti odam tilida: ["Telefon: 90… → 91…", "Sahifa: +Upakovka, −Checklist", "Chrome · Windows · IP …"].
 * ctx = { pages, actions, departments: {id: nom} }. Eski yozuvlarda (2026-12-07 gacha) eski qiymat yo'q — faqat "→ yangi".
 */
export function auditLines({ action, details }, ctx) {
  const d = details || {};
  const page = (id) => ctx.pages.find((p) => p.id === id)?.label || id;
  const act = (id) => ACTION_SHORT[id] || ctx.actions.find((a) => a.id === id)?.label || id;
  const val = (k, v) => {
    if (v === null || v === undefined || v === '') return "yo'q";
    if (k === 'role') return ROLE[v] || v;
    if (k === 'department_id') return ctx.departments[v] || `#${v}`;
    if (k === 'brigade_id') return `#${v}`;
    return String(v);
  };
  const diff = (label, before, after, name) => {
    const plus = after.filter((x) => !before.includes(x)).map((x) => `+${name(x)}`);
    const minus = before.filter((x) => !after.includes(x)).map((x) => `−${name(x)}`);
    return plus.length || minus.length ? [`${label}: ${[...plus, ...minus].join(', ')}`] : [];
  };
  const rights = (prefix) => [
    d.pages?.length ? `${prefix}: ${d.pages.map(page).join(', ')}` : null,
    d.actions?.length ? `Qila oladi: ${d.actions.map(act).join(', ')}` : null,
  ].filter(Boolean);

  switch (action) {
    case 'profile.edit': {
      const [a, b] = d.display_name || [];
      return [d.display_name && (b ? `Ism: ${a ? `«${a}» → ` : ''}«${b}»` : 'Asl ismiga qaytdi'),
        d.photo && (d.photo === 'set' ? "Rasm qo'ydi" : "Rasmini o'chirdi")].filter(Boolean);
    }
    case 'login':
    case 'login.fail': {
      const dev = deviceName(d.ua);
      const parts = [dev, d.ip && `IP ${String(d.ip).replace(/^::ffff:/, '')}`, d.via === 'telegram' ? 'Telegram kodi bilan' : d.via === 'backup' ? 'zaxira kod bilan' : d.step === 'code' && "kod noto'g'ri"].filter(Boolean); // IPv4 IPv6 ichida keladi
      return parts.length ? [parts.join(' · ')] : [];
    }
    case 'employee.add':
      return [d.title ? `${d.title} (${val('role', d.role)} kabi)` : d.role && val('role', d.role), d.department || (d.department_id && ctx.departments[d.department_id])].filter(Boolean);
    case 'employee.edit':
      if (d.changes) return Object.entries(d.changes).map(([k, [a, b]]) => `${FIELD[k] || k}: ${val(k, a)} → ${val(k, b)}`);
      return Object.entries(d).filter(([k]) => FIELD[k]).map(([k, v]) => `${FIELD[k]}: → ${val(k, v)}`);
    case 'user.create':
      return d.full ? ['Hamma narsa ochiq (admin yoki rahbar)'] : rights("Ko'radi");
    case 'user.edit': {
      const out = [];
      if (d.before) {
        out.push(...diff('Sahifa', d.before.pages || [], d.pages || d.before.pages || [], page));
        out.push(...diff('Ish', d.before.actions || [], d.actions || d.before.actions || [], act));
      } else out.push(...rights("Endi ko'radi"));
      if (d.full_name) out.push(`Ism: → ${d.full_name}`);
      return out;
    }
    case 'penalty.cancel':
      return d.bot ? [BOTS[d.bot] || d.bot] : [];
    case 'packing.assign':
      return [d.after?.length ? `Kimga: ${d.after.join(', ')}` : "Bo'limning hammasiga qaytarildi", d.before?.length ? `Avval: ${d.before.join(', ')}` : null].filter(Boolean);
    case 'packing.packers':
      return diff('Upakovkachi', d.before || [], d.after || [], (x) => x);
    case 'packing.rate': {
      const R = { bonus: 'Bonus', norm: 'Norma', bad: 'Sifatsiz' };
      return [`Baho: ${d.before ? `${R[d.before] || d.before} → ` : ''}${R[d.after] || d.after}`, d.amount ? `${d.amount > 0 ? '+' : '−'}${Math.abs(d.amount)} so'm` : null].filter(Boolean);
    }
    case 'packing.settings':
      return Object.entries(d.changes || {}).map(([k, [a, b]]) => `${PACKING_LABEL[k] || k}: ${Array.isArray(a) || Array.isArray(b)
        ? `${(a || []).length} → ${(b || []).length} qator` : `${a ?? '—'} → ${b ?? '—'}`}`);
    case 'price.add':
    case 'price.edit':
    case 'price.delete':
    case 'price.restore': {
      const out = PRICE_SECTION[d.section] ? [PRICE_SECTION[d.section]] : [];
      if (d.changes) out.push(...Object.entries(d.changes).map(([k, [a, b]]) => `${PRICE_FIELD[k] || k}: ${priceVal(k, a)} → ${priceVal(k, b)}`));
      else if (action !== 'price.restore') out.push(...['bolim', 'narx', 'plan', 'kvadrat'].filter((k) => d[k]).map((k) => `${PRICE_FIELD[k]}: ${priceVal(k, d[k])}`));
      if (d.kept) out.push("«Ishlatilmaydi» ro'yxatiga o'tdi");
      if (d.moved) out.push(`Ishlatilmaydigan ${d.moved} ta detali birinchi bo'limga o'tdi`);
      return out;
    }
    case 'ball.add':
      return [`${fmtBall(d.score)} ball`, d.reason && `Sabab: «${d.reason}»`].filter(Boolean);
    case 'ball.edit':
      return [d.after === 0 ? `${fmtBall(d.before)} ball o'chirildi` : `Ball: ${fmtBall(d.before)} → ${fmtBall(d.after)}`,
        d.reason && `Sabab: «${d.reason}»`, d.was && `Avvalgi yozuv: ${d.was}`].filter(Boolean);
    case 'vazifa.create': {
      const ids = d.task_ids || [];
      const out = [ids.length > 1 ? `${ids.length} ta vazifa (#${ids[0]}–#${ids[ids.length - 1]})` : ids.length ? `Vazifa #${ids[0]}` : 'Vazifa'];
      if (d.to) out[0] += ` → ${d.to}`;
      if (d.deadline) out.push(`Muddat: ${fmtDt(d.deadline)}`);
      if (d.penalty_ball || d.penalty_sum) out.push(`Kechiksa: ${d.penalty_ball ? `${fmtBall(-d.penalty_ball)} ball` : ''}${d.penalty_ball && d.penalty_sum ? ', ' : ''}${d.penalty_sum ? `${d.penalty_sum} so'm` : ''} (sutkasiga)`);
      if (d.file) out.push(`Fayl: ${d.file}`);
      return out;
    }
    case 'vazifa.control': {
      const who = d.who ? ` (${d.who})` : '';
      if (d.action === 'approve') return [`Qabul qilindi, yopildi${who}`];
      if (d.action === 'back') return [`Qaytarildi${who}: «${d.reason}»`];
      if (d.action === 'cancel') return [`Bekor qilindi${who}: «${d.reason}»`];
      if (d.action === 'deadline') return [`Yangi muddat: ${fmtDt(d.deadline)}${who}`];
      if (d.action === 'reassign') return [`Boshqaga berildi: ${d.who || '?'} → ${d.to || '?'}`];
      return [];
    }
    case 'checklist.question': {
      const ball = (v) => (v === null || v === undefined ? 'umumiy stavka' : fmtBall(-v));
      if (d.op === 'delete') return [`O'chirildi${d.to ? ` (${d.to})` : ''} — ertadan so'ralmaydi`];
      if (d.op === 'edit') {
        const c = d.changes || {};
        return [`O'zgardi${d.to ? ` (${d.to})` : ''}`, c.text && `Matn: «${c.text[0]}» → «${c.text[1]}»`,
          c.points && `Ball: ${ball(c.points[0])} → ${ball(c.points[1])}`].filter(Boolean);
      }
      return [`Yangi savol${d.to ? ` → ${d.to}` : ''}`, d.points !== undefined && `Javobsiz qolsa: ${ball(d.points)} ball`,
        d.readers && `Javobni ko'radi: ${d.readers}`, d.start && `${d.start} dan har kuni`].filter(Boolean);
    }
    case 'settings.edit': {
      if (d.section === 'title.add') return [`Yangi lavozim — ${val('role', d.role)} kabi ishlaydi`];
      if (d.section === 'title.delete') return [`Lavozim o'chirildi${d.staff ? ` (${d.staff} xodim o'z rolida qoldi)` : ''}`];
      if (d.section === 'leader') return [d.on ? 'Checklist rahbari qilindi' : 'Checklist rahbarligidan olindi'];
      if (d.section === 'viewer') return diff('Kuzatadigan xodimlar', d.removed || [], d.added || [], (x) => x);
      if (d.section === 'department.delete') return ["Bo'lim o'chirildi"];
      if (d.section === 'group.delete') return [`Guruh uzildi${d.department ? ` (${d.department})` : ''}`];
      if (d.changes) {
        return Object.entries(d.changes).map(([k, [a, b]]) => (d.section === 'department.add'
          ? `${SETTING_LABEL[k] || k}: ${settingVal(b)}` : `${SETTING_LABEL[k] || k}: ${settingVal(a)} → ${settingVal(b)}`));
      }
      if (d.before === undefined && d.after === undefined) return [];
      if (d.before === null) return [`Qo'shildi: ${urgencyText(d.after)}`];
      if (d.after === null) return [`O'chirildi: ${urgencyText(d.before)}`];
      return [`${urgencyText(d.before)} → ${urgencyText(d.after)}`];
    }
    default:
      return [];
  }
}

/* ---------- Raqam sanash (Metric) ---------- */

/**
 * Kichik grafik (Metric ichida): qiymatlar → SVG yo'li, viewBox 0..100 × 0..h. x — kunning davrdagi o'rni (bo'sh kun ham joy
 * egallaydi), null qiymat chizilmaydi; 2 tadan kam nuqta → null. last.y — foizda (HTML nuqta uchun).
 */
export function sparkPath(values, h = 28) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => typeof v === 'number' && Number.isFinite(v));
  if (pts.length < 2) return null;
  const n = values.length - 1;
  const ys = pts.map(([, v]) => v);
  const lo = Math.min(...ys), hi = Math.max(...ys), pad = 2;
  const r = (x) => Math.round(x * 10) / 10;
  const xy = pts.map(([i, v]) => [r((i / n) * 100), r(hi === lo ? h / 2 : pad + (1 - (v - lo) / (hi - lo)) * (h - 2 * pad))]);
  const line = xy.map(([x, y], k) => `${k ? 'L' : 'M'}${x} ${y}`).join('');
  const [lx, ly] = xy[xy.length - 1];
  return { line, area: `${line}L${lx} ${h}L${xy[0][0]} ${h}Z`, last: { x: lx, y: r((ly / h) * 100) } };
}

/** Kunlar bo'yicha o'sib boruvchi yig'indi (2 xonagacha yaxlitlangan). */
export const runningSum = (rows, f) => { let t = 0; return rows.map((r) => (t = Math.round((t + f(r)) * 100) / 100)); };

/** O'sib boruvchi ulush %: yig'ilgan a / yig'ilgan b; b hali 0 bo'lsa — null. */
export function runningPct(rows, a, b) {
  let x = 0, y = 0;
  return rows.map((r) => { x += a(r); y += b(r); return y ? Math.round((x / y) * 1000) / 10 : null; });
}

/**
 * Shohsupa: davrning eng yaxshi uchtasi — jarimasizlar (ball ≥ 0) orasidan, faoliyati borlar. Tartib: ball (ko'pi), rejada
 * tugatgan bosqich, checklist %, ism.
 */
export function podium(rows) {
  const onPlan = (r) => (r.order_stages ? r.order_stages.done - r.order_stages.late : 0);
  return rows
    .filter((r) => r.total >= 0 && (r.total > 0 || r.order_stages?.done || r.checklist_asked))
    .sort((a, b) => b.total - a.total || onPlan(b) - onPlan(a) || (b.checklist_pct ?? -1) - (a.checklist_pct ?? -1) || a.full_name.localeCompare(b.full_name))
    .slice(0, 3);
}

/**
 * «Oy poygasi»: har kun oxiridagi yig'ma ball. people — [{ id }] (tartibi = teng ballda kim tepada), daily — [{ id, day, score }].
 * Qaytaradi { days: ['YYYY-MM-DD'…], frames: har kun uchun [{ id, v }] — balandi tepada }.
 */
export function raceFrames(people, daily, from, to) {
  const days = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86400e3) days.push(new Date(t).toISOString().slice(0, 10));
  const by = new Map((daily || []).map((d) => [`${d.id}|${d.day}`, d.score]));
  const sum = new Map(people.map((p) => [p.id, 0]));
  const frames = days.map((d) => people.map((p) => {
    const v = sum.get(p.id) + (by.get(`${p.id}|${d}`) || 0);
    sum.set(p.id, v);
    return { id: p.id, v: Math.round(v * 100) / 100 };
  }).sort((a, b) => b.v - a.v));
  return { days, frames };
}

/** Poyganing t ondagi holati (t = kun raqami, kasr bo'lishi mumkin): ball ikki kun orasida chiziqli, o'rin shu ondagi ballga
 *  qarab, teng ballda — `order` (kirish tartibi). Butun t da raceFrames kadri bilan bir xil. */
export function raceAt(frames, order, t) {
  const n = frames.length - 1;
  const a = Math.max(0, Math.min(n, Math.floor(t))), b = Math.min(n, a + 1), f = Math.max(0, Math.min(1, t - a));
  const pos = new Map(order.map((id, k) => [id, k]));
  const end = new Map(frames[b].map((x) => [x.id, x.v]));
  return frames[a].map((x) => ({ id: x.id, v: f ? x.v + (end.get(x.id) - x.v) * f : x.v }))
    .sort((p, q) => q.v - p.v || pos.get(p.id) - pos.get(q.id));
}

/* ---------- Ball tarixi: "nega shuncha?" (EmployeeDetail BallReason) ----------
 * kpi_logs'da faqat sabab matni bor (vazifaga havola yo'q), shuning uchun izoh matndan olinadi. Bo'lib ko'rsatish (parts)
 * faqat qayta hisob saqlangan ballga AYNAN teng chiqsa beriladi — jadval keyin o'zgargan eski yozuvga yolg'on raqam chiqmasin.
 * ctx = { rules: penalty_rules, plus_ball_per_day, plus_ball_max_days }. Tanish bo'lmagan matn — null. */
const cents = (v) => Math.round(Number(v) * 100);
const dur = (h) => { const d = Math.floor(h / 24), r = h % 24; return [d && `${d} kun`, r && `${r} soat`].filter(Boolean).join(' ') || '0 soat'; };
const fixEdit = (s) => (s ? [`Keyin tuzatilgan: avval ${s.before.replace('-', '−')} edi (${s.why})`] : []);

/** Nazorat Trello soatbay jarima (bot penalty_service.hourly_penalty): 24 soatlik bo'laklarga bo'lib, aniq kasr bilan. */
function lateParts(rules, hours, score) {
  if (!rules || !rules.length || hours <= 0) return null;
  const width = (r) => (r.max_hours_late == null ? 24 : r.max_hours_late - r.min_hours_late);
  const L = rules.reduce((l, r) => { const w = width(r); let a = l, b = w; while (b) [a, b] = [b, a % b]; return (l / a) * w; }, 1);
  const days = [];
  for (let h = 0; h < hours; h++) {
    const cov = rules.filter((r) => r.min_hours_late <= h && (r.max_hours_late == null || h < r.max_hours_late));
    if (!cov.length) return null;
    const r = cov.find((x) => x.department_id != null) || cov[0];
    const d = Math.floor(h / 24);
    days[d] = (days[d] || 0) + r.score * (L / width(r)); // butun son: score × L / kenglik
  }
  const round = (n) => Math.sign(n) * Math.floor((Math.abs(n) * 200 + L) / (2 * L)) / 100; // yarmi yuqoriga, bot bilan bir xil
  if (cents(round(days.reduce((a, b) => a + b, 0))) !== cents(score)) return null;
  const parts = [];
  days.forEach((n, d) => {
    const full = d < days.length - 1 || hours % 24 === 0, v = round(n), prev = parts[parts.length - 1];
    if (full && prev && prev.full && cents(prev.v) === cents(v)) { prev.to = d + 1; return; }
    parts.push({ from: d + 1, to: d + 1, v, full });
  });
  return parts.map((p) => ({
    label: !p.full ? `${p.from}-kun (${hours % 24} soat)` : p.from === p.to ? `${p.from}-kun` : `${p.from}–${p.to}-kun, har kuni`, v: p.v,
  }));
}

export function explainBall(log, ctx = {}) {
  const reason = String(log.reason || '').replace(/\s+/g, ' ').trim(), score = Number(log.score);
  let m;
  const fix = (s) => { const f = s && s.match(/^\(tuzatildi: (.+), avval (-?[\d.,]+)\)$/); return f ? { why: f[1], before: f[2] } : null; };
  if ((m = reason.match(/^(?:Kechikish: )?"(.+)" vazifasi muddatidan (\d+) soat (kech|oldin) tugatildi( \(tuzatildi: .+\))?$/))) {
    const [, title, h, side, tail] = m, hours = Number(h), edits = fixEdit(fix(tail && tail.trim()));
    if (side === 'kech') return { title, what: `Muddatdan ${dur(hours)} kech tugatildi`, parts: lateParts(ctx.rules, hours, score), edits,
      rule: "Har kech kun uchun jarima jadvali bo'yicha, oxirgi kun soatiga bo'lib" };
    const full = Math.min(Math.floor(hours / 24), ctx.plus_ball_max_days ?? Infinity), per = ctx.plus_ball_per_day;
    const ok = per != null && full > 0 && cents(full * per) === cents(score);
    return { title, what: `Muddatdan ${dur(hours)} oldin tugatildi`, edits,
      parts: ok ? [{ label: `${full} to'liq kun oldin`, v: score }] : null,
      rule: full === 0 && score === 0 ? "Bonus faqat to'liq kun oldin tugatilsa beriladi"
        : ok ? `Har to'liq kun uchun ${fmtBall(per)}${ctx.plus_ball_max_days ? `, eng ko'pi ${ctx.plus_ball_max_days} kun` : ''}` : null };
  }
  if ((m = reason.match(/^Checklist: (\d+) ta savolga javob berilmadi \((\d\d)\.(\d\d)\.(\d{4})\)$/))) {
    const n = Number(m[1]), per = Math.round((score / n) * 100) / 100;
    return { title: null, what: `${Number(m[2])} ${MONTHS[Number(m[3]) - 1]} kuni ${n} ta savolga javob berilmadi`, edits: [],
      parts: cents(per * n) === cents(score) ? [{ label: `${n} ta savol, har biri`, v: per }] : null, rule: null };
  }
  if ((m = reason.match(/^Vazifa: #\d+ «(.+)» — muddatdan (\d+) soat kech$/))) {
    const hours = Number(m[2]), daily = Math.round(((score * 24) / hours) * 2) / 2; // kunlik jarima 0,5 qadam bilan tanlanadi
    const ok = Math.sign(score) * Math.round(Math.abs(daily * hours * 100) / 24) === cents(score);
    return { title: m[1], what: `Muddatdan ${dur(hours)} kech topshirildi`, edits: [],
      parts: ok ? [{ label: `kuniga ${fmtBall(daily)}, shundan ${hours} soatga`, v: score }] : null, rule: null };
  }
  if (reason.startsWith("Qo'lda: ")) {
    const [first, ...rest] = reason.slice(8).split(" · Qo'lda o'zgartirildi: ");
    return { title: first, what: "Admin yoki rahbar qo'lda yozgan", parts: null, rule: null, edits: rest.map((e) => `Keyin o'zgartirildi: ${e}`) };
  }
  if ((m = reason.match(/^.+? — .+?: (.+?) "(.+)" vazifasi bo'yicha (-?[\d.,]+) ball olgani uchun ulushingiz \((\d+)%\)$/))) {
    return { title: m[2], what: `Brigadasidagi ${m[1]} ${fmtBall(m[3].replace(',', '.'))} ball oldi, brigadir ulushi ${m[4]}%`, parts: null, rule: null, edits: [] };
  }
  return null;
}
