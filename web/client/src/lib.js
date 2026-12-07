import { useEffect, useState, useCallback } from 'react';

/* ---------- API ---------- */

export class Unauthorized extends Error {}

export async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    ...options,
  });
  if (res.status === 401 && path !== '/api/login') { // login'da 401 = noto'g'ri parol, sessiya tugashi emas
    window.dispatchEvent(new Event('unauthorized'));
    throw new Unauthorized('unauthorized');
  }
  const data = await res.json().catch(() => ({}));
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
export const getMe = () => me;
/** right = sahifa id'si ('orders') yoki amal ('employee.add', 'penalty.cancel', ...). */
export const can = (right) => Boolean(me && (me.rights.full || me.rights.pages.includes(right) || me.rights.actions.includes(right)));

/** GET + loading/error holati; `deps` o'zgarsa qayta yuklaydi. */
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    api(path)
      .then((data) => alive && setState({ data, error: null, loading: false }))
      .catch((err) => alive && !(err instanceof Unauthorized) && setState({ data: null, error: err.message, loading: false }));
    return () => {
      alive = false;
    };
  }, [path]);
  useEffect(load, [load]);
  return { ...state, reload: load };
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

export const qs = (range) => `from=${range.from}&to=${range.to}`;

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
export const fmtNum = (v) => (v === null || v === undefined ? '—' : nf1.format(v).replace('.', ','));

/** Soat -> "2 kun 5 soat" / "45 daqiqa". */
export function fmtHours(h) {
  if (h === null || h === undefined) return '—';
  const total = Math.round(Number(h) * 60);
  if (total < 60) return `${total} daq`;
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  if (!days) return `${hours} soat`;
  return hours ? `${days} kun ${hours} soat` : `${days} kun`;
}

/** ISO -> Toshkent "dd.mm.yyyy hh:mm" (yil faqat joriy yil bo'lmasa). */
export function fmtDt(iso, { time = true } = {}) {
  if (!iso) return '—';
  const d = new Date(new Date(iso).getTime() + 5 * 3600e3);
  const sameYear = d.getUTCFullYear() === new Date().getUTCFullYear();
  const date = `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}${sameYear ? '' : `.${d.getUTCFullYear()}`}`;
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

export function downloadCsv(filename, columns, rows) {
  const cell = csvCell;
  const lines = [columns.map((c) => cell(c.label)).join(';')];
  for (const r of rows) lines.push(columns.map((c) => cell(c.csv ? c.csv(r) : r[c.key])).join(';'));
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
    const on = () => setRoute(read());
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
