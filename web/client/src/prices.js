import { fmtUsd } from './lib.js';

/** «Narxlar» sahifasining sof hisoblari — tests/test_prices_ui.mjs. */

// Bazadagi bo'lim nomi 1C dagidek kirillcha; ekranda — o'qilishi va ichida nimalar borligi
export const SECTIONS = [
  { id: 'Распил', label: 'Raspil', hint: 'Plita, kesish, kromka, teshik' },
  { id: 'Запчасть BLUM', label: 'Zapchast BLUM', hint: 'Petlya, tandem, lift' },
  { id: 'Запчасть бозор', label: 'Zapchast bozor', hint: 'Ruchka, sushilka, oyoq, shrup' },
  { id: 'Фасад цех', label: 'Fasad sex', hint: 'Kraska va shpon fasad, toj, yubka' },
];
export const sectionLabel = (id) => SECTIONS.find((s) => s.id === id)?.label || id;

/** Detal nima bilan hisoblanadi (boglash.birlik). Qaysi biri qachon kerakligi — Bazis bot qoidasidan (filtr.py). */
export const UNITS = [
  { id: 'list', label: 'List', word: 'list', hint: "Plita va uni kesish uchun: m² listga bo'linadi va butun listgacha yaxlitlanadi" },
  { id: 'm2', label: 'm²', word: 'm²', hint: 'Fasad uchun: narx 1 m² ga' },
  { id: 'm', label: 'Metr', word: 'metr', hint: 'Kromka uchun: narx 1 metrga' },
  { id: 'profil', label: 'Butun profil', word: 'butun profil', hint: 'Truba va profil uchun: narx bitta butun profilga' },
  { id: 'dona', label: 'Dona', word: 'dona', hint: 'Furnitura uchun: narx 1 donaga' },
];
export const unitText = (d) => (d.birlik ? `${UNITS.find((u) => u.id === d.birlik).word} hisobida${d.list_m2 ? `, bitta list ${comma(d.list_m2)} m²` : ''}` : '');

export const comma = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));

/* ---------- Qidiruv: nomlar kirillcha, odam lotincha ham yozadi ---------- */

const LATIN = { а: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ё: 'e', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', қ: 'k', л: 'l', м: 'm', н: 'n', о: 'o', ў: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ҳ: 'h', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', x: 'h', q: 'k' };
/** «Петля», "petlya", "Petlyа" — bittasi. x = х = ҳ = h, q = қ = k, ts = ц = s, qo'sh harf = bitta, 5,8 = 5.8. */
export const fold = (s) => String(s ?? '').toLowerCase().replace(/['’‘ʻʼ`]/g, '').replace(/,/g, '.')
  .replace(/[а-яёғқўҳxq]/g, (c) => LATIN[c]).replace(/ts/g, 's').replace(/zh/g, 'j').replace(/ye/g, 'e').replace(/([a-z])\1+/g, '$1')
  .replace(/\s+/g, ' ').trim();

/** Har bir so'z topilishi kerak. Avval faqat nomidan; hech narsa chiqmasa — `more`dan ham ("blum 155", "raspil hdf"). */
export function search(rows, query, name, more) {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return rows;
  const by = (text) => rows.filter((r) => { const t = fold(text(r)); return words.every((w) => t.includes(w)); });
  const hits = by(name);
  return hits.length || !more ? hits : by((r) => `${name(r)} ${more(r)}`);
}

/** Bazisdagi nomga o'xshash detallar. Kam uchraydigan umumiy so'z ko'proq gapiradi («профиль» «Blum»dan), ortiqcha so'zi kam nom oldinda. Umumiy so'z bo'lmasa — bo'sh. */
export function similar(name, items, max = 5) {
  const words = (s) => [...new Set(fold(s).split(/[^a-z0-9.]+/).filter((w) => w.length > 2))];
  const all = items.map((item) => ({ item, w: words(item.nom) }));
  const worth = new Map(words(name).map((m) => [m, 1 / all.filter((x) => x.w.includes(m)).length]));
  return all.map((x) => ({ item: x.item, n: x.w.reduce((s, w) => s + (worth.get(w) || 0), 0) / x.w.length }))
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, max).map((x) => x.item);
}

/* ---------- Narx ---------- */

/** Yozilgan matn: bo'sh → null (narxi yo'q), son → son, noto'g'ri → undefined. Server (src/prices.js num) ham shunday o'qiydi. */
export function parsePrice(text) {
  const s = String(text).trim().replace(',', '.');
  if (!s) return null;
  return /^\d{1,6}(\.\d{1,4})?$/.test(s) && Number(s) > 0 ? Number(s) : undefined;
}
export const PRICE_HELP = 'Son bilan yozing, masalan 4,5';

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
/** "+11,1%" / "−3%"; taqqoslab bo'lmasa yoki farq bilinmasa — ''. */
export function pct(was, now) {
  const p = was && now ? round((now / was - 1) * 100, 1) : 0;
  return p ? `${p > 0 ? '+' : '−'}${comma(Math.abs(p))}%` : '';
}

/** Shubhali yozuv saqlashdan oldin so'raladi: vergul tushib qolsa 4,5 o'rniga 45 chiqadi, bo'shatilsa narx yo'qoladi. Shubha bo'lmasa — null. */
export function priceDoubt(was, now) {
  if (was === null || was === now) return null;
  if (now === null) return `${fmtUsd(was)} edi. Narxi o'chirilsinmi?`;
  const times = Math.max(now / was, was / now);
  if (times < 3) return null;
  return `${fmtUsd(was)} edi, endi ${fmtUsd(now)}: ${comma(round(times, times < 10 ? 1 : 0))} barobar ${now > was ? 'qimmat' : 'arzon'}. To'g'rimi?`;
}

/** Bog'lashni ko'z bilan tekshirish uchun: "10 m² uchun 2 list × 56 $ = 112 $". Butun list — Bazis botdagidek (filtr.py). */
export function example({ birlik, list_m2 }, narx) {
  const unit = UNITS.find((u) => u.id === birlik);
  const m2 = Number(String(list_m2 ?? '').replace(',', '.'));
  if (!unit || !narx || (birlik === 'list' && !(m2 > 0))) return null;
  const n = birlik === 'list' ? Math.ceil(10 / m2 - 1e-9) : 10;
  return `${birlik === 'list' ? '10 m² uchun ' : ''}${n} ${unit.word} × ${fmtUsd(narx)} = ${fmtUsd(round(n * narx, 2))}`;
}
/** List o'lchami ko'pincha detal nomining o'zida turadi: «Распил ЛМДФ/ЛДСП 5.796» → "5,796". */
export const sheetSize = (nom) => comma(String(nom).match(/(?:^|[^\d.,])(\d[.,]\d{3})(?!\d)/)?.[1]);

/* ---------- Tarix ---------- */

/** 1C dan birinchi marta ko'chirilgan narx — odam o'zgartirmagan. */
export const isImport = (h) => h.eski === null && String(h.kim).startsWith('boshlangich');
export const author = (kim) => (String(kim).startsWith('boshlangich') ? '1C dan olingan' : String(kim).replace(/ \(panel\)$/, ''));

/* ---------- Varaq ---------- */

const byName = new Intl.Collator('ru', { numeric: true }).compare; // «Тандем 250» «Тандем 1000»dan oldin
const inSection = (section) => (r) => section === 'all' || section === 'off' || (section === 'none' ? r.narx === null : r.bolim === section);
/** Ko'rinadigan qatorlar. section: 'all' | bo'lim | 'none' — narxi yo'q | 'off' — ishlatilmaydi. sort: 'nom' | 'desc' | 'asc' (narxi yo'qlar doim pastda). */
export function pick(rows, { section, q, sort }) {
  const pool = rows.filter((r) => r.faol === (section !== 'off'));
  const price = (a, b) => (a.narx === null || b.narx === null ? (a.narx === null) - (b.narx === null) : (a.narx - b.narx) * (sort === 'asc' ? 1 : -1));
  return search(pool, q, (r) => r.nom, (r) => sectionLabel(r.bolim)).filter(inSection(section))
    .sort((a, b) => (sort === 'nom' ? 0 : price(a, b)) || byName(a.nom, b.nom));
}
/** Bo'limlar yonidagi sonlar (qidiruv bilan birga o'zgaradi: topilgani qaysi bo'limda ekani ko'rinadi). */
export const counts = (rows, q) => Object.fromEntries(['all', ...SECTIONS.map((s) => s.id), 'none', 'off'].map((section) => [section, pick(rows, { section, q, sort: 'nom' }).length]));
