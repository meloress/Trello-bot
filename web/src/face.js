/**
 * Paneldagi "yuz" (2026-12-25): har kim o'ziga ism va rasm qo'yadi. Login va asl ism (full_name) o'zgarmaydi —
 * rahbar adashmasin; qo'yilgan ism boshqalarga faqat asl ism yonida ko'rinadi. Sof funksiyalar — tests/test_face.js.
 */
const MAX_NAME = 40;
const MAX_PHOTO = 70 * 1024; // base64'da ~93 KB — express.json'ning 100 KB chegarasiga sig'adi

/** -> { value: matn | null (asl ismga qaytish) } yoki { error }. */
function cleanName(raw) {
  if (raw === null) return { value: null };
  if (typeof raw !== 'string') return { error: 'Ismni yozing' };
  // \p{C}: ko'rinmas va yozuv yo'nalishini o'zgartiradigan belgilar
  const v = raw.replace(/\p{C}/gu, '').replace(/\s+/g, ' ').trim();
  if (!v) return { value: null };
  if (v.length < 2) return { error: "Ism kamida 2 ta harf bo'lsin" };
  if (v.length > MAX_NAME) return { error: `Ism ${MAX_NAME} ta belgidan oshmasin` };
  return { value: v };
}

/** base64 JPEG -> { value: Buffer | null (o'chirish) } yoki { error }. Turi nomidan emas, mazmunidan tekshiriladi. */
function parsePhoto(raw) {
  if (raw === null) return { value: null };
  if (typeof raw !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return { error: "Rasm noto'g'ri yuborildi" };
  const buf = Buffer.from(raw, 'base64');
  if (buf.length > MAX_PHOTO) return { error: 'Rasm juda katta' };
  if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return { error: 'Bu rasm emas' };
  return { value: buf };
}

/** Boshqalarning rasmini kim ko'radi: birorta sahifa yoki amali borlar. Faqat o'zini ko'radigan ishchi — faqat o'zinikini. */
const seesOthers = (rights) => Boolean(rights.full || rights.pages.length || rights.actions.length);

module.exports = { cleanName, parsePhoto, seesOthers, MAX_NAME, MAX_PHOTO };
