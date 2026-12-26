/**
 * Narx bazasi forma tekshiruvi (2026-12-26). Sof funksiyalar — tests/test_prices.js.
 * Baza alohida Postgres (NARX_DATABASE_URL); jadvallari `bazis bot/narx_baza/baza.sql`da, u yerdagi CHECK'lar oxirgi to'siq.
 */
const BIRLIK = ['list', 'm2', 'm', 'profil', 'dona'];

const bad = (field, error) => ({ error, field });
// Nom 1C'dagi bilan harfma-harf bir xil bo'lishi kerak — ichidagi bo'shliqlarga tegilmaydi, faqat chetlari olinadi
const text = (v) => String(v ?? '').trim();

/** Son yoki null (bo'sh). Noto'g'ri bo'lsa undefined. Vergul ham bo'ladi, `digits` — kasr xonasi. */
function num(v, digits) {
  const s = text(v).replace(',', '.');
  if (!s) return null;
  return new RegExp(`^\\d{1,6}(\\.\\d{1,${digits}})?$`).test(s) ? Number(s) : undefined;
}

/** { nom, bolim, narx } -> { value } | { error, field }. bolim — bo'limning kodi. Narx bo'sh = noma'lum, 0 bo'lmaydi. */
function item(b) {
  const nom = text(b?.nom);
  if (!nom) return bad('nom', 'Nomini yozing');
  if (nom.length > 200) return bad('nom', 'Nom juda uzun');
  const bolim = text(b.bolim);
  if (!bolim) return bad('bolim', "Bo'limni tanlang");
  const narx = num(b.narx, 4);
  if (narx === undefined) return bad('narx', 'Narxni son bilan yozing, masalan 4,5');
  if (narx === 0) return bad('narx', "Narx 0 bo'lmaydi. Hali ma'lum bo'lmasa, bo'sh qoldiring");
  return { value: { nom, bolim, narx } };
}

/** Bo'lim: { nom, izoh }. izoh — ichida nimalar borligi, ro'yxatda nomi ostida turadi. */
function section(b) {
  const nom = text(b?.nom);
  if (!nom) return bad('nom', 'Nomini yozing');
  if (nom.length > 30) return bad('nom', "Nom uzun, ko'pi bilan 30 ta belgi");
  const izoh = text(b.izoh) || null;
  return izoh && izoh.length > 80 ? bad('izoh', "Uzun, ko'pi bilan 80 ta belgi") : { value: { nom, izoh } };
}

function material(b) {
  const nom = text(b?.nom);
  if (!nom) return bad('nom', 'Nomini yozing');
  return nom.length > 200 ? bad('nom', 'Nom juda uzun') : { value: { nom } };
}

/**
 * Bitta Bazis nomi -> 1C'dagi bir yoki bir nechta detal (masalan plitaning o'zi + uni kesish).
 * { bazis, holat, detallar: [{ plan, birlik, list_m2 }], kvadrat, izoh } -> value: bazaga yoziladigan qatorlar.
 * holat: 'bor' — detali tanlangan; 'kerakmas' — ataylab narxga kirmaydi; 'nomalum' — hali bilinmagan.
 * Kvadrat material va izoh nomning o'ziga tegishli, shuning uchun birinchi qatorda turadi (Bazis bot ham birinchi to'lganini oladi).
 */
function link(b) {
  const bazis = text(b?.bazis);
  if (!bazis) return bad('bazis', 'Bazisdagi nomini yozing');
  if (bazis.length > 200) return bad('bazis', 'Nom juda uzun');
  if (!['bor', 'kerakmas', 'nomalum'].includes(b.holat)) return bad('holat', '1C da bu nima ekanini tanlang');
  const izoh = text(b.izoh) || null;
  if (izoh && izoh.length > 500) return bad('izoh', 'Izoh juda uzun');
  const list = b.holat === 'bor' && Array.isArray(b.detallar) ? b.detallar : [];
  if (b.holat === 'bor' && !list.length) return bad('plan.0', 'Detalni tanlang');
  const rows = [];
  for (const [i, d] of list.entries()) {
    const plan = text(d?.plan);
    if (!plan) return bad(`plan.${i}`, 'Detalni tanlang');
    if (rows.some((r) => r.plan === plan)) return bad(`plan.${i}`, 'Bu detal ikki marta tanlangan');
    if (!BIRLIK.includes(d.birlik)) return bad(`birlik.${i}`, 'Nima bilan hisoblanishini tanlang');
    const m2 = d.birlik === 'list' ? num(d.list_m2, 3) : null;
    if (d.birlik === 'list' && !(m2 > 0 && m2 < 100000)) return bad(`list_m2.${i}`, "Son bilan yozing, masalan 5,796 (verguldan keyin ko'pi bilan 3 ta raqam)");
    rows.push({ plan, birlik: d.birlik, list_m2: m2 });
  }
  if (!rows.length) rows.push({ plan: null, birlik: null, list_m2: null });
  return { value: rows.map((r, i) => ({ bazis, ...r, plan_kerakmas: b.holat === 'kerakmas', kvadrat: i ? null : text(b.kvadrat) || null, izoh: i ? null : izoh })) };
}

/** boglash qatorlari -> har bir Bazis nomi bitta yozuv (sahifa ham, jurnal ham shu ko'rinishda ishlaydi). */
function groups(rows) {
  const by = new Map();
  for (const r of rows) by.set(r.bazis, [...(by.get(r.bazis) || []), r]);
  return [...by].map(([bazis, g]) => ({
    bazis, ids: g.map((r) => r.id),
    holat: g.some((r) => !r.plan && !r.plan_kerakmas) ? 'nomalum' : g.some((r) => r.plan) ? 'bor' : 'kerakmas',
    detallar: g.filter((r) => r.plan).map(({ plan, birlik, list_m2 }) => ({ plan, birlik, list_m2 })),
    kvadrat: g.find((r) => r.kvadrat)?.kvadrat || null,
    izoh: [...new Set(g.map((r) => r.izoh).filter(Boolean))].join('; ') || null,
  }));
}

const BIRLIK_TEXT = { list: 'list', m2: 'm²', m: 'metr', profil: 'butun profil', dona: 'dona' };
/** Yozuv jurnal uchun: detallar bitta matnda — "ЛМДФ Стандарт (list 5,796 m²) + Распил ХДФ (dona)". */
const linkLog = (g) => ({
  bazis: g.bazis, plan_kerakmas: g.holat === 'kerakmas', kvadrat: g.kvadrat, izoh: g.izoh,
  plan: g.detallar.map((d) => `${d.plan} (${BIRLIK_TEXT[d.birlik]}${d.list_m2 ? ` ${String(d.list_m2).replace('.', ',')} m²` : ''})`).join(' + ') || null,
});

/** O'zgargan maydonlar jurnal uchun: { maydon: [eski, yangi] }. */
function diff(before, after) {
  return Object.fromEntries(Object.keys(after).filter((k) => (before[k] ?? null) !== (after[k] ?? null)).map((k) => [k, [before[k] ?? null, after[k] ?? null]]));
}

module.exports = { BIRLIK, item, section, material, link, groups, linkLog, diff };
