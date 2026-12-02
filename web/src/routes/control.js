/**
 * 4-modul (2026-12-02): hamma botlar bitta panelda — Trello bot (Nazorat Trello zakazlari),
 * Vazifa boti, Checklist boti, korpus upakovka, montajchi da'volari va ball manbalari.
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

const OPEN_VAZIFA = ['sent', 'accepted', 'refused', 'review'];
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

function monthStart() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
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
  '/summary',
  handler('summary', async () => {
    const one = async (sql) => {
      const rows = await safe(sql);
      return rows === null ? null : rows[0];
    };
    const [trello, vazifa, checklist, packing, claims] = await Promise.all([
      one(`SELECT count(*)::int AS open,
                  count(*) FILTER (WHERE t.status = 'overdue' OR (t.deadline < now() AND t.status = 'active'))::int AS late
           FROM tasks t JOIN departments d ON d.id = t.current_department_id
           WHERE d.module = 'fasad_sex' AND t.task_type = 'order' AND t.status <> 'completed'`),
      one(`SELECT count(*)::int AS open,
                  count(*) FILTER (WHERE deadline < now() AND status IN ('sent', 'accepted'))::int AS late
           FROM vazifa_tasks WHERE status IN ('sent', 'accepted', 'refused', 'review')`),
      one(`SELECT coalesce(sum(asked), 0)::int AS asked, coalesce(sum(answered), 0)::int AS answered
           FROM checklist_days WHERE day = (now() AT TIME ZONE 'Asia/Tashkent')::date`),
      one(`SELECT count(*)::int AS open FROM packing_orders WHERE packed_at IS NULL AND arrived_at IS NOT NULL`),
      one(`SELECT count(*)::int AS new FROM vazifa_claims WHERE status = 'new'`),
    ]);
    return { trello, vazifa, checklist, packing, claims };
  })
);

router.get(
  '/trello',
  handler('trello', () =>
    safe(
      `SELECT t.id, t.title, t.status, t.deadline, d.name AS department,
              coalesce(string_agg(e.full_name, ', ' ORDER BY e.full_name), '') AS assignees
       FROM tasks t
       JOIN departments d ON d.id = t.current_department_id
       LEFT JOIN task_assignments ta ON ta.task_id = t.id
       LEFT JOIN employees e ON e.id = ta.employee_id
       WHERE d.module = 'fasad_sex' AND t.task_type = 'order' AND t.status <> 'completed'
       GROUP BY t.id, d.name
       ORDER BY t.deadline NULLS LAST`
    )
  )
);

router.get(
  '/vazifa',
  handler('vazifa', () =>
    safe(
      `SELECT v.id, v.title, v.status, v.deadline, v.penalty_ball, v.penalty_sum, c.full_name AS creator,
              coalesce(string_agg(e.full_name, ', ' ORDER BY e.full_name), '') AS assignees
       FROM vazifa_tasks v
       JOIN employees c ON c.id = v.creator_id
       LEFT JOIN vazifa_assignees a ON a.task_id = v.id AND a.removed_at IS NULL
       LEFT JOIN employees e ON e.id = a.employee_id
       WHERE v.status = ANY($1)
       GROUP BY v.id, c.full_name
       ORDER BY v.deadline`,
      [OPEN_VAZIFA]
    )
  )
);

router.get(
  '/checklist',
  handler('checklist', (req) => {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(req.query.day || '') ? req.query.day : null;
    return safe(
      `SELECT ce.full_name, cd.asked, cd.answered, cd.penalty::float8 AS penalty, cd.closed_at,
              cd.delivered_at IS NOT NULL AS delivered, cd.cancelled_at IS NOT NULL AS cancelled
       FROM checklist_days cd JOIN checklist_employees ce ON ce.id = cd.employee_id
       WHERE cd.day = coalesce($1::date, (now() AT TIME ZONE 'Asia/Tashkent')::date)
       ORDER BY (cd.asked - cd.answered) DESC, ce.full_name`,
      [day]
    );
  })
);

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

router.get(
  '/kpi',
  handler('kpi', () =>
    safe(
      `SELECT e.full_name, e.role,
              coalesce(sum(k.score) FILTER (WHERE ${SOURCE_SQL} = 'trello'), 0)::float8 AS trello,
              coalesce(sum(k.score) FILTER (WHERE ${SOURCE_SQL} = 'checklist'), 0)::float8 AS checklist,
              coalesce(sum(k.score) FILTER (WHERE ${SOURCE_SQL} = 'vazifa'), 0)::float8 AS vazifa,
              coalesce(sum(k.score), 0)::float8 AS total
       FROM kpi_logs k JOIN employees e ON e.id = k.employee_id
       WHERE k.created_at >= $1
       GROUP BY e.id
       ORDER BY total, e.full_name`,
      [monthStart()]
    )
  )
);

module.exports = router;
module.exports.SOURCE_SQL = SOURCE_SQL;
