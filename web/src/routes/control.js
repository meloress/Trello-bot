/**
 * Hozirgi holat ro'yxatlari (davrga bog'liq emas): korpus upakovka va montajchi da'volari.
 * Davrli statistika — analytics.js (u SOURCE_SQL'ni shu yerdan oladi).
 *
 * FAQAT O'QISH. Boshqarish amallari (vazifa yopish, jarima bekor qilish, xodim tahrirlash)
 * Python botlardagi mantiq orqali qilinadi — JS'da qayta yozilmaydi (CLAUDE.md: yozuvchi yo'lni
 * ikki tilda takrorlash eng xavfli ajralish). Bular keyingi bosqich.
 *
 * Boshqa botlarning jadvallari (`vazifa_*`, `checklist_*`) va hali migratsiya qilinmagan
 * `packing_*` bo'lmasligi mumkin — `safe()` "jadval yo'q" (42P01) xatosida `null` qaytaradi,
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
  '/packing',
  handler('packing', () =>
    safe(
      `SELECT o.id, o.order_number, o.card_name, o.arrived_at, o.packed_at, o.list_file_name,
              coalesce(sum(p.quantity), 0)::int AS total, coalesce(sum(p.scanned), 0)::int AS done
       FROM packing_orders o LEFT JOIN packing_parts p ON p.order_id = o.id
       GROUP BY o.id
       ORDER BY (o.packed_at IS NOT NULL), o.arrived_at NULLS LAST, o.id DESC
       LIMIT 200`
    )
  )
);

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
