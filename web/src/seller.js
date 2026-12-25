/**
 * Sotuvchi (2026-12-12, user: "sotuvchi kirganda asosan o'ziga tegishli ma'lumotlarni ko'rsin"):
 * zakaz sahifalari sukut bo'yicha faqat uning zakazlari, `?scope=all` — hammasi.
 * Kartada sotuvchi qavs ichida, odatda ism bilan yoziladi ("2684 Abduqodir aka … ( Husniddin )") —
 * bot uni `order_topics.view.seller`ga yozadi. Loginlar ko'pincha xodimga ulanmagan, shuning uchun
 * login ismi/nomi ham solishtiriladi. ponytail: ism bo'yicha — ikki sotuvchi bir ismda bo'lsa ikkalasiga
 * ham ko'rinadi; kerak bo'lsa kartada familiya yozilsin.
 */
const pool = require('./config/db');

const words = (s) => String(s || '').toLowerCase().replace(/[ʻʼ'`‘’]/g, '').split(/[^a-zа-яёўқғҳ0-9]+/i).filter(Boolean);

/** user (sessiya) + kartalardagi sotuvchi nomlari -> shu loginniki bo'lganlari. Admin/rahbar va boshqa rol — []. */
function sellerNames(user, sellers) {
  if (user.rights.full) return [];
  if (user.employee_role && user.employee_role !== 'seller') return []; // ulangan, lekin sotuvchi emas
  const mine = new Set([user.full_name, user.employee_name, user.login].flatMap(words));
  return [...new Set(sellers)].filter((s) => words(s).length && words(s).every((w) => mine.has(w)));
}

/** -> null (hammasi) | { names, numbers: Set } — sotuvchining o'z zakazlari. */
async function myOrders(user, scope) {
  if (scope === 'all' || user.rights.full || (user.employee_role && user.employee_role !== 'seller')) return null; // sotuvchi emas — bazaga bormaymiz
  let rows;
  try {
    ({ rows } = await pool.query(
      `SELECT DISTINCT view->>'seller' AS seller, view->>'number' AS number FROM order_topics
       WHERE view->>'seller' IS NOT NULL AND view->>'number' IS NOT NULL`
    ));
  } catch (err) {
    if (err.code === '42703' || err.code === '42P01') return null;
    throw err;
  }
  const names = sellerNames(user, rows.map((r) => r.seller));
  if (!names.length) return null;
  return { names, numbers: new Set(rows.filter((r) => names.includes(r.seller)).map((r) => r.number)) };
}

module.exports = { sellerNames, myOrders };
