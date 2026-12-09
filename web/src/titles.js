/**
 * Lavozimlar (2026-12-09, foydalanuvchi: "yangi rol qo'sha olishi kerak"). Lavozim — nom ("Haydovchi") va u qaysi
 * rol kabi ishlashi. Xodimning `employees.role` ustuni o'sha rol bo'ladi — botlar uchun hech narsa o'zgarmaydi;
 * lavozim faqat panelda ko'rinadi (jadvallar `web_titles`, `web_employee_titles`, bot migratsiyasi d2a8f4c6b913).
 * Sof funksiyalar — tests/test_titles.js.
 */
const ROLE_NAMES = { worker: 'Ishchi', brigadier: 'Brigadir', seller: 'Sotuvchi', observer: 'Kuzatuvchi', supervisor: 'Rahbar', admin: 'Admin' };

/** Yangi lavozim formasi -> { value: { name, role } } yoki { error, field }. */
function checkTitle(body, titles) {
  const name = String(body?.name || '').trim().replace(/\s+/g, ' ');
  const role = String(body?.role || '');
  const low = name.toLowerCase();
  if (name.length < 2) return { error: 'Lavozim nomini yozing', field: 'name' };
  if (name.length > 60) return { error: '60 belgidan oshmasin', field: 'name' };
  if (Object.values(ROLE_NAMES).some((r) => r.toLowerCase() === low)) return { error: 'Bu nomdagi rol bor — boshqa nom yozing', field: 'name' };
  if (titles.some((t) => t.name.toLowerCase() === low)) return { error: `«${name}» lavozimi allaqachon bor`, field: 'name' };
  if (!ROLE_NAMES[role]) return { error: 'Qaysi rol kabi ishlashini tanlang', field: 'role' };
  return { value: { name, role } };
}

/** Xodimga tanlangan lavozim uning roliga mosmi (null — lavozimsiz). */
function titleError(titleId, role, titles) {
  if (titleId === null) return null;
  const t = titles.find((x) => x.id === titleId);
  if (!t) return { error: 'Lavozim topilmadi — oynani yopib qayta oching', field: 'role' };
  if (t.role !== role) return { error: `«${t.name}» lavozimi ${ROLE_NAMES[t.role]} kabi ishlaydi — rolni o'zgartirmang yoki boshqa lavozim tanlang`, field: 'role' };
  return null;
}

const TITLES_SQL = `
  SELECT t.id, t.name, t.role, (SELECT count(*)::int FROM web_employee_titles et JOIN employees e ON e.id = et.employee_id
                                 WHERE et.title_id = t.id AND e.is_active) AS staff
  FROM web_titles t ORDER BY t.name`;

/** Tranzaksiya ichida yoki pool bilan: xodimning lavozimini qo'yadi (null — olib tashlaydi). */
async function setTitle(db, employeeId, titleId) {
  if (titleId === null) {
    await db.query('DELETE FROM web_employee_titles WHERE employee_id = $1', [employeeId]);
  } else {
    await db.query(`INSERT INTO web_employee_titles (employee_id, title_id) VALUES ($1, $2)
                    ON CONFLICT (employee_id) DO UPDATE SET title_id = EXCLUDED.title_id`, [employeeId, titleId]);
  }
}

module.exports = { ROLE_NAMES, checkTitle, titleError, TITLES_SQL, setTitle };
