/**
 * Hozirgi holat ro'yxati (davrga bog'liq emas): montajchi da'volari. Upakovka — analytics.js /packing.
 * Davrli statistika — analytics.js (u SOURCE_SQL'ni shu yerdan oladi).
 *
 * FAQAT O'QISH. Boshqarish amallari (vazifa yopish, jarima bekor qilish, xodim tahrirlash)
 * Python botlardagi mantiq orqali qilinadi — JS'da qayta yozilmaydi (CLAUDE.md: yozuvchi yo'lni
 * ikki tilda takrorlash eng xavfli ajralish). Bular keyingi bosqich.
 *
 * Boshqa botning jadvallari (`vazifa_*`)
 * bo'lmasligi mumkin — `safe()` "jadval yo'q" (42P01) xatosida `null` qaytaradi,
 * panelning qolgan qismi ishlayveradi.
 */
const express = require('express');
const pool = require('../config/db');
const { requireAuth } = require('../auth');

const router = express.Router();
router.use(requireAuth);

// kpi_logs.reason prefiksi — qaysi bot yozgani (Checklist/Vazifa botlari shunday yozadi).
const SOURCE_SQL = `CASE WHEN reason LIKE 'Checklist:%' THEN 'checklist'
                         WHEN reason LIKE 'Vazifa:%' THEN 'vazifa' ELSE 'trello' END`;

async function safe(sql, params = []) {
  try {
    return (await pool.query(sql, params)).rows;
  } catch (err) {
    if (err.code === '42P01') return null; // jadval yo'q (bot hali ishga tushmagan / migratsiya yo'q)
    throw err;
  }
}

function handler(name, fn) {
  return async (req, res) => {
    try {
      res.json(await fn(req));
    } catch (err) {
      console.error(`control/${name} xatosi:`, err);
      res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
    }
  };
}

router.get(
  '/claims',
  handler('claims', () =>
    safe(
      `SELECT c.id, c.order_number, c.kind, c.status, c.late, c.delivered_at, c.created_at, c.reason, c.task_id,
              e.full_name AS installer, r.full_name AS reviewer
       FROM vazifa_claims c
       JOIN employees e ON e.id = c.employee_id
       LEFT JOIN employees r ON r.id = c.reviewer_id
       ORDER BY (c.status = 'new') DESC, c.created_at DESC
       LIMIT 200`
    )
  )
);

module.exports = router;
module.exports.SOURCE_SQL = SOURCE_SQL;
