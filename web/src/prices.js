/**
 * Narx bazasi forma tekshiruvi (2026-12-26). Sof funksiyalar — tests/test_prices.js.
 * Baza alohida Postgres (NARX_DATABASE_URL); jadvallari `bazis bot/narx_baza/baza.sql`da, u yerdagi CHECK'lar oxirgi to'siq.
 */
const BOLIM = ['Распил', 'Запчасть BLUM', 'Запчасть бозор', 'Фасад цех'];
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

/** { nom, bolim, narx } -> { value } | { error, field }. Narx bo'sh = noma'lum, 0 bo'lmaydi. */
function item(b) {
  const nom = text(b?.nom);
  if (!nom) return bad('nom', 'Nomini yozing');
  if (nom.length > 200) return bad('nom', 'Nom juda uzun');
  if (!BOLIM.includes(b.bolim)) return bad('bolim', "Bo'limni tanlang");
  const narx = num(b.narx, 4);
  if (narx === undefined) return bad('narx', 'Narxni son bilan yozing, masalan 4,5');
  if (narx === 0) return bad('narx', "Narx 0 bo'lmaydi. Hali ma'lum bo'lmasa, bo'sh qoldiring");
  return { value: { nom, bolim: b.bolim, narx } };
}

function material(b) {
  const nom = text(b?.nom);
  if (!nom) return bad('nom', 'Nomini yozing');
  return nom.length > 200 ? bad('nom', 'Nom juda uzun') : { value: { nom } };
}

/** Bazis nomi -> 1C nomlari. plan bo'sh = hali noma'lum; plan_kerakmas = ataylab hisobga kirmaydi. */
function link(b) {
  const bazis = text(b?.bazis);
  if (!bazis) return bad('bazis', 'Bazisdagi nomini yozing');
  if (bazis.length > 200) return bad('bazis', 'Nom juda uzun');
  const skip = b.plan_kerakmas === true;
  const plan = skip ? null : text(b.plan) || null;
  const birlik = plan ? b.birlik || null : null;
  if (plan && !BIRLIK.includes(birlik)) return bad('birlik', "Nima bilan o'lchanishini tanlang");
  const list = birlik === 'list' ? num(b.list_m2, 3) : null;
  if (birlik === 'list' && !(list > 0)) return bad('list_m2', 'Bitta list necha m² ekanini yozing, masalan 5,796');
  if (list >= 100000) return bad('list_m2', 'Bu son juda katta');
  const izoh = text(b.izoh) || null;
  if (izoh && izoh.length > 500) return bad('izoh', 'Izoh juda uzun');
  return { value: { bazis, kvadrat: text(b.kvadrat) || null, plan, plan_kerakmas: skip, birlik, list_m2: list, izoh } };
}

/** O'zgargan maydonlar jurnal uchun: { maydon: [eski, yangi] }. */
function diff(before, after) {
  return Object.fromEntries(Object.keys(after).filter((k) => (before[k] ?? null) !== (after[k] ?? null)).map((k) => [k, [before[k] ?? null, after[k] ?? null]]));
}

module.exports = { BOLIM, BIRLIK, item, material, link, diff };
