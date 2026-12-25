/**
 * Professional statistika paneli (2026-12-06) — davr filtri bilan (?from=YYYY-MM-DD&to=YYYY-MM-DD,
 * ikkalasi ham kiritiladi, Toshkent kuni). Default: joriy oy.
 *
 * FAQAT O'QISH. Manbalar:
 *  - Nazorat Trello bosqichlari — `tasks` (ORDER, module=fasad_sex). Bitta qator = bitta odamning bitta
 *    zakaz bosqichi (trello_hold_service "hold"i). "Baholangan" bosqich = muddati bor va 10 daqiqadan
 *    uzoq (HOLD_GRACE) — bot ham faqat shularni ball bilan baholaydi.
 *  - Ball — `kpi_logs`, manbasi `reason` prefiksidan (SOURCE_SQL).
 *  - Checklist — `checklist_days.employee_id` = employees.id (2026-12-07 dan bitta xodimlar ro'yxati).
 *  - Vazifa bot — `vazifa_tasks` / `vazifa_assignees`.
 * Boshqa botlarning jadvallari yo'q bo'lsa `safe()` null qaytaradi.
 *
 * Mebel ("Fasad seh") o'chirilgan (MEBEL_ENABLED=False) — uning bo'limlaridagi xodimlar ko'rsatilmaydi.
 */
const express = require('express');
const pool = require('../config/db');
const { hideScore } = require('../ball');
const { summarizeOrders, personStages, personKey, stagePeople } = require('../orders');
const { summarizeVazifa } = require('../vazifa');
const { summarizeChecklist } = require('../checklist');
const { summarizePacking, summarizeReport } = require('../packing');
const { summarizeClaims, summarizeRatings } = require('../claims');

// kpi_logs.reason prefiksi — qaysi bot yozgani (Checklist/Vazifa botlari shunday yozadi).
// Qo'lda: — panelda admin/rahbar yozgan ball (src/ball.js sourceOf bilan bir xil).
const SOURCE_SQL = `CASE WHEN reason LIKE 'Checklist:%' THEN 'checklist'
                         WHEN reason LIKE 'Vazifa:%' THEN 'vazifa'
                         WHEN reason LIKE 'Qo''lda:%' THEN 'manual' ELSE 'trello' END`;

const { can } = require('../access');
const { myOrders } = require('../seller');

const router = express.Router();

const TZ = 'Asia/Tashkent';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function tashkentToday(now = new Date()) {
  return new Date(now.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10); // UTC+5, DST yo'q
}

/** ?from/?to -> {from, to} (YYYY-MM-DD, ikkalasi ham kiradi). Noto'g'ri qiymat -> joriy oy. */
function parseRange(query, now = new Date()) {
  const today = tashkentToday(now);
  let from = DAY_RE.test(query.from || '') ? query.from : `${today.slice(0, 8)}01`;
  let to = DAY_RE.test(query.to || '') ? query.to : today;
  // 2026-13-45, 2026-02-30 (JS qabul qiladi, Postgres yo'q), 0000/9999-yillar — joriy oyga qaytadi
  const real = (d) => !Number.isNaN(Date.parse(d)) && new Date(`${d}T00:00Z`).toISOString().slice(0, 10) === d && d >= '2020-01-01' && d <= '2100-12-31';
  if (!real(from) || !real(to)) return parseRange({}, now);
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

// $1/$2 — davr chegaralari (timestamptz): from 00:00 Toshkent .. to+1 kun 00:00 Toshkent.
const SINCE = `($1::date::timestamp AT TIME ZONE '${TZ}')`;
const UNTIL = `(($2::date + 1)::timestamp AT TIME ZONE '${TZ}')`;

// Lavozim (web_titles, 2026-12-09) — faqat ko'rsatish uchun; rol baribir e.role
const TITLE_OF = '(SELECT t.name FROM web_employee_titles et JOIN web_titles t ON t.id = et.title_id WHERE et.employee_id = e.id)';
const EMP_SCOPE = `
  SELECT e.id, e.full_name, e.role, ${TITLE_OF} AS title, e.department_id, d.name AS department,
         e.trello_member_id IS NOT NULL AS has_trello, e.telegram_id IS NOT NULL AS has_telegram,
         -- Trello akkaunti kerakmi: yorliq (raspil) va upakovka bo'limlari hamda bo'limsiz ishchi usiz ishlaydi
         (e.role = 'seller' OR (e.role IN ('worker', 'brigadier') AND d.id IS NOT NULL
           AND coalesce(d.trello_label, '') = '' AND coalesce(d.trello_start_list, '') = '')) AS needs_trello,
         e.phone_number, e.created_at AS joined_at
  FROM employees e LEFT JOIN departments d ON d.id = e.department_id
  WHERE e.is_active AND (d.module IS NULL OR d.module <> 'mebel')`;

// Davrda yakunlangan Nazorat Trello bosqichlari (har biri: kim, qayerda, qancha, kechikish).
const STAGES = `
  SELECT t.id, t.title, t.current_department_id AS department_id, d.name AS department,
         coalesce(t.started_at, t.created_at) AS started_at, t.finished_at, t.deadline,
         (t.deadline IS NOT NULL AND t.finished_at - coalesce(t.started_at, t.created_at) >= interval '10 minutes') AS scored,
         greatest(extract(epoch FROM t.finished_at - t.deadline) / 3600, 0)::float8 AS late_h,
         greatest(extract(epoch FROM t.finished_at - coalesce(t.started_at, t.created_at)) / 3600
                  - coalesce(t.stopped_seconds_total, 0) / 3600.0, 0)::float8 AS work_h
  FROM tasks t JOIN departments d ON d.id = t.current_department_id
  WHERE d.module = 'fasad_sex' AND t.task_type = 'order' AND t.status = 'completed'
    AND t.finished_at >= ${SINCE} AND t.finished_at < ${UNTIL}`;

const OPEN_STAGES = `
  SELECT t.id, t.title, t.status, t.deadline, coalesce(t.started_at, t.created_at) AS started_at,
         d.id AS department_id, d.name AS department,
         (t.deadline IS NOT NULL AND t.deadline < now() AND t.status IN ('active', 'overdue')) AS late
  FROM tasks t JOIN departments d ON d.id = t.current_department_id
  WHERE d.module = 'fasad_sex' AND t.task_type = 'order' AND t.status <> 'completed'`;

async function safe(sql, params = []) {
  try {
    return (await pool.query(sql, params)).rows;
  } catch (err) {
    if (err.code === '42P01') return null;
    throw err;
  }
}

function handler(name, fn) {
  return async (req, res) => {
    try {
      const range = parseRange(req.query);
      res.json({ range, ...(await fn(req, [range.from, range.to])) });
    } catch (err) {
      console.error(`analytics/${name} xatosi:`, err);
      res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
    }
  };
}

// Xodim kesimidagi asosiy jadval: bosqichlar, kechikish, ball manbalari, checklist javob foizi.
const EMPLOYEE_ROWS = `
  WITH emp AS (${EMP_SCOPE}),
  stg AS (${STAGES}),
  st AS (
    SELECT ta.employee_id,
           count(*)::int AS stages,
           count(*) FILTER (WHERE s.scored)::int AS scored,
           count(*) FILTER (WHERE s.scored AND s.finished_at <= s.deadline)::int AS on_time,
           count(*) FILTER (WHERE s.scored AND s.finished_at > s.deadline)::int AS late,
           coalesce(sum(s.late_h) FILTER (WHERE s.scored AND s.finished_at > s.deadline), 0)::float8 AS late_h,
           coalesce(sum(s.work_h), 0)::float8 AS work_h
    FROM stg s JOIN task_assignments ta ON ta.task_id = s.id GROUP BY ta.employee_id),
  kp AS (
    SELECT employee_id,
           coalesce(sum(score) FILTER (WHERE ${SOURCE_SQL} = 'trello'), 0)::float8 AS trello,
           coalesce(sum(score) FILTER (WHERE ${SOURCE_SQL} = 'checklist'), 0)::float8 AS checklist,
           coalesce(sum(score) FILTER (WHERE ${SOURCE_SQL} = 'vazifa'), 0)::float8 AS vazifa,
           coalesce(sum(score) FILTER (WHERE ${SOURCE_SQL} = 'manual'), 0)::float8 AS manual,
           coalesce(sum(score), 0)::float8 AS total,
           count(*) FILTER (WHERE score < 0)::int AS penalties
    FROM kpi_logs WHERE created_at >= ${SINCE} AND created_at < ${UNTIL} GROUP BY employee_id),
  opn AS (
    SELECT ta.employee_id, count(*)::int AS open_now, count(*) FILTER (WHERE o.late)::int AS late_now
    FROM (${OPEN_STAGES}) o JOIN task_assignments ta ON ta.task_id = o.id GROUP BY ta.employee_id)
  SELECT emp.*, coalesce(st.stages, 0) AS stages, coalesce(st.scored, 0) AS scored,
         coalesce(st.on_time, 0) AS on_time, coalesce(st.late, 0) AS late,
         coalesce(st.late_h, 0) AS late_h, coalesce(st.work_h, 0) AS work_h,
         coalesce(kp.trello, 0) AS trello, coalesce(kp.checklist, 0) AS checklist,
         coalesce(kp.vazifa, 0) AS vazifa, coalesce(kp.manual, 0) AS manual, coalesce(kp.total, 0) AS total, coalesce(kp.penalties, 0) AS penalties,
         coalesce(opn.open_now, 0) AS open_now, coalesce(opn.late_now, 0) AS late_now
  FROM emp LEFT JOIN st ON st.employee_id = emp.id LEFT JOIN kp ON kp.employee_id = emp.id
  LEFT JOIN opn ON opn.employee_id = emp.id`;

// Checklist botining o'zi kabi: faqat yopilgan va savol yetib borgan (yoki bloklagan) kunlar (src/checklist.js).
const CL_COUNTED = 'cd.closed_at IS NOT NULL AND (cd.delivered_at IS NOT NULL OR cd.blocked_at IS NOT NULL)';

const CHECKLIST_BY_EMP = `
  SELECT cd.employee_id, sum(cd.asked)::int AS asked, sum(cd.answered)::int AS answered
  FROM checklist_days cd
  WHERE cd.day BETWEEN $1::date AND $2::date AND ${CL_COUNTED}
  GROUP BY cd.employee_id`;

async function employeeRows(range) {
  const [rows, cl] = await Promise.all([
    pool.query(EMPLOYEE_ROWS, range).then((r) => r.rows),
    safe(CHECKLIST_BY_EMP, range),
  ]);
  const byEmp = new Map((cl || []).map((c) => [c.employee_id, c]));
  return rows.map((r) => {
    const c = byEmp.get(r.id);
    return {
      ...r,
      on_time_pct: r.scored ? Math.round((r.on_time / r.scored) * 1000) / 10 : null,
      checklist_asked: c ? c.asked : 0,
      checklist_answered: c ? c.answered : 0,
      checklist_pct: c && c.asked ? Math.round((c.answered / c.asked) * 1000) / 10 : null,
    };
  });
}

/** Davr KPI'lari (joriy va oldingi davr uchun bir xil hisob — taqqoslash uchun). */
async function periodKpi(range) {
  const [stages, ball, checklist] = await Promise.all([
    pool.query(
      `WITH s AS (${STAGES})
       SELECT count(*)::int AS stages, count(*) FILTER (WHERE scored)::int AS scored,
              count(*) FILTER (WHERE scored AND finished_at <= deadline)::int AS on_time,
              coalesce(avg(late_h) FILTER (WHERE scored AND finished_at > deadline), 0)::float8 AS avg_late_h,
              coalesce(avg(work_h), 0)::float8 AS avg_work_h
       FROM s`,
      range
    ).then((r) => r.rows[0]),
    pool.query(
      `SELECT coalesce(sum(score), 0)::float8 AS total, count(*) FILTER (WHERE score < 0)::int AS penalties,
              count(DISTINCT employee_id) FILTER (WHERE score < 0)::int AS penalized
       FROM kpi_logs k JOIN (${EMP_SCOPE}) e ON e.id = k.employee_id
       WHERE k.created_at >= ${SINCE} AND k.created_at < ${UNTIL}`,
      range
    ).then((r) => r.rows[0]),
    safe(
      `SELECT coalesce(sum(asked), 0)::int AS asked, coalesce(sum(answered), 0)::int AS answered
       FROM checklist_days cd WHERE cd.day BETWEEN $1::date AND $2::date AND ${CL_COUNTED}`,
      range
    ).then((r) => r && r[0]),
  ]);
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  return {
    stages: { ...stages, on_time_pct: pct(stages.on_time, stages.scored) },
    ball,
    checklist: checklist && { ...checklist, pct: pct(checklist.answered, checklist.asked) },
  };
}

/** Shu uzunlikdagi oldingi davr: 01.12–06.12 -> 25.11–30.11. */
function prevRange([from, to]) {
  const day = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
  const len = Math.round((Date.parse(to) - Date.parse(from)) / 86400e3) + 1;
  return [day(from, -len), day(from, -1)];
}

/**
 * Bot yozgan zakaz tahlillari (order_topics.view): har zakaz raqamiga eng yangisi. Ustun yo'q bo'lsa null.
 * Kuzatuvi tugagan, lekin yopilmagan karta (arxivlangan, o'chirilgan) olinmaydi — tahlili qotib qoladi va har kuni "yana kech" bo'lardi.
 * Bir vaqtdagi so'rovlar (bitta sahifaning ikki qismi, bir nechta ochiq oyna) bitta javobni bo'lishadi.
 */
let viewsBusy = null;
const orderViews = () => (viewsBusy ||= loadViews().finally(() => { viewsBusy = null; }));
async function loadViews() {
  try {
    const { rows } = await pool.query(
      `SELECT DISTINCT ON (view->>'number') view FROM order_topics
       WHERE view IS NOT NULL AND view->>'number' IS NOT NULL AND (finished_at IS NULL OR (view->>'finished')::boolean)
       ORDER BY view->>'number', view->>'at' DESC`
    );
    return rows.map((r) => r.view);
  } catch (err) {
    if (err.code === '42703' || err.code === '42P01') return null; // migratsiya hali qo'llanmagan
    throw err;
  }
}

// Sotuvchi: sukut bo'yicha faqat o'z zakazlari (src/seller.js), ?scope=all — hammasi.
const mineViews = (views, mine) => (views && mine ? views.filter((v) => mine.names.includes(v.seller)) : views);
const titleNumber = (t) => (String(t || '').match(/\b(\d{3,5})\b/) || [])[1];
const mineRows = (rows, mine, key) => (rows && mine ? rows.filter((r) => mine.numbers.has(key(r))) : rows);

router.get(
  '/overview',
  handler('overview', async (req, range) => {
    const prev = prevRange(range);
    const [kpi, kpiPrev, openKpi, dailyBall, daily, deps, emps, vazifa, claims, packing, attention, allViews, mine] =
      await Promise.all([
        periodKpi(range),
        periodKpi(prev),
        pool.query(
          `SELECT count(*)::int AS open, count(*) FILTER (WHERE late)::int AS late,
                  count(*) FILTER (WHERE status = 'stopped')::int AS stopped FROM (${OPEN_STAGES}) o`
        ).then((r) => r.rows[0]),
        pool.query(
          `SELECT to_char((k.created_at AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS day,
                  coalesce(sum(score) FILTER (WHERE ${SOURCE_SQL} = 'trello'), 0)::float8 AS trello,
                  coalesce(sum(score) FILTER (WHERE ${SOURCE_SQL} = 'checklist'), 0)::float8 AS checklist,
                  coalesce(sum(score) FILTER (WHERE ${SOURCE_SQL} = 'vazifa'), 0)::float8 AS vazifa,
                  coalesce(sum(score) FILTER (WHERE ${SOURCE_SQL} = 'manual'), 0)::float8 AS manual
           FROM kpi_logs k JOIN (${EMP_SCOPE}) e ON e.id = k.employee_id
           WHERE k.created_at >= ${SINCE} AND k.created_at < ${UNTIL}
           GROUP BY 1 ORDER BY 1`,
          range
        ).then((r) => r.rows),
        pool.query(
          `WITH s AS (${STAGES})
           SELECT to_char((finished_at AT TIME ZONE '${TZ}')::date, 'YYYY-MM-DD') AS day,
                  count(*) FILTER (WHERE scored AND finished_at <= deadline)::int AS on_time,
                  count(*) FILTER (WHERE scored AND finished_at > deadline)::int AS late,
                  count(*) FILTER (WHERE NOT scored)::int AS unscored
           FROM s GROUP BY 1 ORDER BY 1`,
          range
        ).then((r) => r.rows),
        departmentRows(range),
        employeeRows(range),
        safe(
          `SELECT count(*) FILTER (WHERE status IN ('sent', 'accepted', 'refused', 'review'))::int AS open,
                  count(*) FILTER (WHERE status IN ('sent', 'accepted') AND deadline < now())::int AS late,
                  count(*) FILTER (WHERE status = 'done' AND closed_at >= ${SINCE} AND closed_at < ${UNTIL})::int AS done,
                  count(*) FILTER (WHERE created_at >= ${SINCE} AND created_at < ${UNTIL})::int AS created
           FROM vazifa_tasks`,
          range
        ).then((r) => r && r[0]),
        safe(`SELECT count(*) FILTER (WHERE status = 'new')::int AS new, count(*)::int AS total FROM vazifa_claims`).then(
          (r) => r && r[0]
        ),
        safe(
          `SELECT count(*) FILTER (WHERE packed_at IS NULL AND arrived_at IS NOT NULL)::int AS open,
                  count(*) FILTER (WHERE packed_at >= ${SINCE} AND packed_at < ${UNTIL})::int AS packed
           FROM packing_orders`,
          range
        ).then((r) => r && r[0]),
        attentionRows(),
        orderViews(),
        myOrders(req.user, req.query.scope),
      ]);
    const views = mineViews(allViews, mine);

    const ranked = emps.filter((e) => e.stages || e.total || e.open_now);
    const field = emps.filter((e) => ['worker', 'brigadier'].includes(e.role));
    return {
      ...kpi,
      prev: { range: { from: prev[0], to: prev[1] }, ...kpiPrev },
      orders: views && summarizeOrders(views, { from: range[0], to: range[1] }),
      open: openKpi,
      daily_ball: dailyBall,
      daily_stages: daily,
      departments: deps,
      worst: [...ranked].filter((e) => e.total < 0).sort((a, b) => a.total - b.total).slice(0, 5),
      best: [...ranked].filter((e) => e.on_time > 0).sort((a, b) => b.on_time - a.on_time || b.total - a.total).slice(0, 5),
      people: {
        active: emps.length,
        field: field.length,
        penalized: emps.filter((e) => e.total < 0).length,
        clean: field.filter((e) => e.total >= 0).length,
      },
      vazifa,
      claims,
      packing,
      attention,
    };
  })
);

async function attentionRows() {
  const [stages, vazifa, claims] = await Promise.all([
    pool.query(
      `SELECT o.id, o.title, o.department, o.deadline, o.status,
              coalesce(string_agg(e.full_name, ', ' ORDER BY e.full_name), '') AS who
       FROM (${OPEN_STAGES}) o LEFT JOIN task_assignments ta ON ta.task_id = o.id
       LEFT JOIN employees e ON e.id = ta.employee_id
       WHERE o.late OR o.status = 'stopped'
       GROUP BY o.id, o.title, o.department, o.deadline, o.status ORDER BY o.deadline NULLS LAST LIMIT 50`
    ).then((r) => r.rows.map((x) => ({ kind: 'trello', ...x }))),
    safe(
      `SELECT v.id, v.title, 'Vazifa bot' AS department, v.deadline, v.status,
              coalesce(string_agg(e.full_name, ', ' ORDER BY e.full_name), '') AS who
       FROM vazifa_tasks v LEFT JOIN vazifa_assignees a ON a.task_id = v.id AND a.removed_at IS NULL
       LEFT JOIN employees e ON e.id = a.employee_id
       WHERE v.status IN ('sent', 'accepted') AND v.deadline < now()
       GROUP BY v.id ORDER BY v.deadline LIMIT 50`
    ).then((r) => (r || []).map((x) => ({ kind: 'vazifa', ...x }))),
    safe(
      `SELECT c.id, 'Da''vo: zakaz ' || c.order_number AS title, 'Montaj' AS department, c.created_at AS deadline,
              c.status, e.full_name AS who
       FROM vazifa_claims c JOIN employees e ON e.id = c.employee_id WHERE c.status = 'new' ORDER BY c.created_at`
    ).then((r) => (r || []).map((x) => ({ kind: 'claim', ...x }))),
  ]);
  return [...stages, ...vazifa, ...claims];
}

async function departmentRows(range) {
  const { rows } = await pool.query(
    `WITH stg AS (${STAGES}),
     emp AS (${EMP_SCOPE}),
     ball AS (
       SELECT emp.department_id, coalesce(sum(k.score), 0)::float8 AS total,
              count(*) FILTER (WHERE k.score < 0)::int AS penalties
       FROM kpi_logs k JOIN emp ON emp.id = k.employee_id
       WHERE k.created_at >= ${SINCE} AND k.created_at < ${UNTIL} GROUP BY emp.department_id),
     opn AS (SELECT department_id, count(*)::int AS open_now, count(*) FILTER (WHERE late)::int AS late_now
             FROM (${OPEN_STAGES}) o GROUP BY department_id),
     st AS (
       SELECT department_id, count(*)::int AS stages, count(*) FILTER (WHERE scored)::int AS scored,
              count(*) FILTER (WHERE scored AND finished_at <= deadline)::int AS on_time,
              coalesce(avg(work_h), 0)::float8 AS avg_work_h,
              coalesce(avg(late_h) FILTER (WHERE scored AND finished_at > deadline), 0)::float8 AS avg_late_h
       FROM stg GROUP BY department_id)
     SELECT d.id, d.name, d.default_sla_hours,
            (SELECT count(*) FROM emp WHERE emp.department_id = d.id)::int AS staff,
            coalesce(st.stages, 0) AS stages, coalesce(st.scored, 0) AS scored, coalesce(st.on_time, 0) AS on_time,
            coalesce(st.avg_work_h, 0) AS avg_work_h, coalesce(st.avg_late_h, 0) AS avg_late_h,
            coalesce(opn.open_now, 0) AS open_now, coalesce(opn.late_now, 0) AS late_now,
            coalesce(ball.total, 0) AS ball, coalesce(ball.penalties, 0) AS penalties, d.is_hidden
     FROM departments d
     LEFT JOIN st ON st.department_id = d.id LEFT JOIN opn ON opn.department_id = d.id
     LEFT JOIN ball ON ball.department_id = d.id
     WHERE d.module = 'fasad_sex' AND (NOT d.is_hidden OR st.stages > 0 OR opn.open_now > 0)
     ORDER BY d.id`,
    range
  );
  return rows.map((r) => ({ ...r, on_time_pct: r.scored ? Math.round((r.on_time / r.scored) * 1000) / 10 : null }));
}

/** Xodimlar jadvali + zakaz bosqichlari (bot tahlili) + oldingi davr qiymatlari. */
async function employeeRowsFull(range) {
  const [rows, prevRows, views] = await Promise.all([employeeRows(range), employeeRows(prevRange(range)), orderViews()]);
  const people = views ? personStages(views, { from: range[0], to: range[1] }) : null;
  const prev = new Map(prevRows.map((r) => [r.id, r]));
  return {
    views,
    orders_ready: !!views,
    rows: rows.map((r) => {
      const p = prev.get(r.id);
      const o = people && people.get(personKey(r.full_name));
      const { items, ...orderStats } = o || { done: 0, late: 0, scored: 0, now: 0, now_late: 0, on_time_pct: null, avg_late_days: null };
      return {
        ...r,
        order_stages: people ? orderStats : null,
        prev_total: p ? p.total : null,
        prev_penalties: p ? p.penalties : 0,
        prev_checklist_pct: p ? p.checklist_pct : null,
        prev_on_time_pct: p ? p.on_time_pct : null,
      };
    }),
  };
}

// race — «Oy poygasi» (Xodimlar): har xodimning har kungi ball yig'indisi (Toshkent kuni); kim kimni quvib o'tganini klient chizadi
router.get('/employees', handler('employees', async (req, range) => {
  const [base, race] = await Promise.all([
    employeeRowsFull(range),
    pool.query(
      `SELECT employee_id AS id, ((created_at AT TIME ZONE '${TZ}')::date)::text AS day, SUM(score)::float8 AS score FROM kpi_logs
       WHERE created_at >= ${SINCE} AND created_at < ${UNTIL} GROUP BY 1, 2`,
      range
    ).then((x) => x.rows),
  ]);
  const { views, ...rest } = base; // views — faqat server ichida
  return { ...rest, race };
}));

router.get(
  '/employees/:id',
  handler('employee', async (req, range) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return { error: "Noto'g'ri id" };
    return employeeDetail(id, range);
  })
);

/**
 * Mening sahifam (2026-12-13, user: "har bir ishchi faqat o'zini profilini ko'radi"): xuddi Xodim sahifasi, lekin id
 * so'rovdan emas — faqat loginga bog'langan xodim (req.user.employee_id). Ruxsat 'any' (access.js): boshqa xodimni
 * ko'rishning yo'li yo'q. Vazifa tarixi — faqat o'zi ijrochi bo'lgan vazifa; checklist javoblari — faqat o'ziniki.
 */
router.get('/me', handler('me', async (req, range) => {
  if (!req.user.employee_id) return { error: "Loginingiz xodimga bog'lanmagan — adminga ayting" };
  const [d, silent] = await Promise.all([employeeDetail(req.user.employee_id, range), scoreHidden(req.user)]);
  return silent && !d.error ? hideScore(d) : d;
}));
/** Bo'limi ballni xodimga aytmaydigan (raspil) loginmi. Admin/rahbar ballni baribir hamma joyda ko'radi. */
const scoreHidden = async (user) => !user.rights.full && Boolean((await pool.query(
  'SELECT d.silent_penalty FROM employees e JOIN departments d ON d.id = e.department_id WHERE e.id = $1', [user.employee_id])).rows[0]?.silent_penalty);

router.get('/me/vazifa/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || !req.user.employee_id) return res.status(404).json({ error: 'Topilmadi' });
  try {
    const own = await safe('SELECT 1 FROM vazifa_assignees WHERE task_id = $1 AND employee_id = $2', [id, req.user.employee_id]);
    if (!own?.length) return res.status(404).json({ error: 'Topilmadi' });
    const [events, silent] = await Promise.all([vazifaEvents(id), scoreHidden(req.user)]);
    res.json({ events: silent ? events.filter((e) => !e.kind.startsWith('penalty')) : events });
  } catch (err) {
    console.error('analytics/me/vazifa xatosi:', err);
    res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
  }
});

router.get('/me/checklist', async (req, res) => {
  if (!req.user.employee_id) return res.status(404).json({ error: 'Topilmadi' });
  try {
    const { from, to } = parseRange(req.query);
    res.json({ answers: await checklistAnswers(req.user.employee_id, from, to) });
  } catch (err) {
    console.error('analytics/me/checklist xatosi:', err);
    res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
  }
});

/** Bitta xodimning hamma ma'lumoti (Xodim sahifasi va Mening sahifam). */
async function employeeDetail(id, range) {
  {
    const r = { from: range[0], to: range[1] };
    // Hammasi bir-biriga bog'liq emas — bitta to'lqinda so'raladi (avval 5 ta ketma-ket edi)
    const [{ rows, views }, logs, stages, vTasks, clEmps, clDays, clQuestions, clAnswers, profile, packing, open, rules, plus] = await Promise.all([
      employeeRowsFull(range),
      pool.query(
        `SELECT id, score::float8 AS score, reason, created_at, ${SOURCE_SQL} AS source FROM kpi_logs
         WHERE employee_id = $3 AND created_at >= ${SINCE} AND created_at < ${UNTIL} ORDER BY created_at DESC`,
        [...range, id]
      ).then((x) => x.rows),
      pool.query(
        `WITH s AS (${STAGES}) SELECT s.* FROM s JOIN task_assignments ta ON ta.task_id = s.id
         WHERE ta.employee_id = $3 ORDER BY s.finished_at DESC`,
        [...range, id]
      ).then((x) => x.rows),
      safe(VAZIFA_TASKS, range),
      // Checklist: shu xodimning o'zi (checklist_* jadvallari employees.id'ga bog'langan)
      safe(`SELECT e.id, e.full_name, e.role, ${TITLE_OF} AS title, e.telegram_id IS NOT NULL AS has_telegram, e.is_active,
                   EXISTS (SELECT 1 FROM checklist_members m WHERE m.employee_id = e.id) AS started
            FROM employees e WHERE e.id = $1`, [id]),
      safe(`${CL_DAYS} AND cd.employee_id = $3`, [...range, id]),
      safe(`SELECT q.id, q.employee_id, q.text, to_char(q.day, 'YYYY-MM-DD') AS day, to_char(q.until_day, 'YYYY-MM-DD') AS until_day,
                   q.points::float8 AS points, q.is_active
            FROM checklist_questions q
            WHERE q.employee_id = $3 AND q.day <= $2::date AND (q.until_day IS NULL OR q.until_day >= $1::date)`, [...range, id]),
      safe(`SELECT a.employee_id, a.question_id, to_char(a.day, 'YYYY-MM-DD') AS day, a.answered_at
            FROM checklist_answers a
            WHERE a.employee_id = $3 AND a.day BETWEEN $1::date AND $2::date`, [...range, id]),
      // brigadasi, brigadiri (o'zi brigadir bo'lsa — yo'q), keyingi oylik kuni
      safe(`SELECT to_char(e.next_payment_date, 'YYYY-MM-DD') AS next_payment_date, b.name AS brigade, bb.full_name AS brigadier
            FROM employees e LEFT JOIN brigades b ON b.id = e.brigade_id LEFT JOIN employees bb ON bb.id = b.brigadier_id AND bb.id <> e.id
            WHERE e.id = $1`, [id]),
      // upakovka puli: davrda yopilgan zakazlardagi ulushi (baho puli bunga kirmaydi — u oylik hisobotda)
      safe(`SELECT r.order_id, o.order_number, o.kind, r.pieces, r.amount, r.time_zone, r.completed_at
            FROM packing_records r JOIN packing_orders o ON o.id = r.order_id
            WHERE r.employee_id = $3 AND r.completed_at >= ${SINCE} AND r.completed_at < ${UNTIL} ORDER BY r.completed_at DESC`, [...range, id]),
      pool.query(
        `SELECT o.* FROM (${OPEN_STAGES}) o JOIN task_assignments ta ON ta.task_id = o.id
         WHERE ta.employee_id = $1 ORDER BY o.deadline NULLS LAST`,
        [id]
      ).then((x) => x.rows),
      // Ball tarixidagi "Nega?" izohi uchun: jarima jadvali (umumiy + bo'limniki) va bonus sozlamalari (lib.js explainBall)
      safe(`SELECT min_hours_late, max_hours_late, score, department_id FROM penalty_rules
            WHERE department_id IS NULL OR department_id = (SELECT department_id FROM employees WHERE id = $1) ORDER BY min_hours_late`, [id]),
      safe('SELECT plus_ball_per_day, plus_ball_max_days FROM app_settings LIMIT 1'),
    ]);
    const employee = rows.find((x) => x.id === id) || null;
    if (!employee) return { error: 'Xodim topilmadi' }; // mebel / bo'shagan xodimning ballari ko'rinmasin
    const order_items = views ? personStages(views, r).get(personKey(employee.full_name))?.items || [] : null;
    // Vazifa bot: shu xodim ijrochi (rad etmagan) bo'lgan vazifalar — botning o'z ta'riflari bilan
    let vazifa = null;
    if (vTasks) {
      const mine = vTasks.filter((t) => t.assignees.some((a) => a.employee_id === id));
      const sum = summarizeVazifa(mine, r);
      vazifa = { person: sum.people.find((p) => p.id === id) || null, tasks: sum.tasks };
    }
    let checklist = null;
    if (clEmps && clEmps.length) {
      const sum = summarizeChecklist({ employees: clEmps, days: clDays || [], questions: clQuestions || [], answers: clAnswers || [] }, r);
      checklist = { person: sum.people[0] || null, totals: sum.totals, days: sum.days, questions: sum.questions };
    }
    // Reyting: ishchi/brigadirlar ichida davrdagi jami ball bo'yicha o'rni
    const field = rows.filter((x) => ['worker', 'brigadier'].includes(x.role)).sort((x, y) => y.total - x.total);
    const place = field.findIndex((x) => x.id === id);
    const rank = place >= 0 ? { place: place + 1, of: field.length } : null;
    const ball_rules = { rules: rules || [], ...(plus?.[0] || {}) };
    return { employee, logs, stages, open, checklist, vazifa, order_items, rank, profile: profile?.[0] || null, packing, ball_rules };
  }
}

/**
 * Bo'limlar: Trello bosqichlari (davr + oldingi davr), xodimlar (employeeRowsFull), hozir ochiq ishlar
 * va botning zakaz oqimi (Kontrol→…→Ustanovka) — har bosqichda kim mas'ul bo'lgani bilan.
 */
router.get(
  '/departments',
  handler('departments', async (req, range) => {
    const r = { from: range[0], to: range[1] };
    const [rows, prevRows, staff, open, allViews, mine] = await Promise.all([
      departmentRows(range), departmentRows(prevRange(range)), employeeRowsFull(range),
      pool.query(`${OPEN_STAGES} ORDER BY t.deadline NULLS LAST`).then((x) => x.rows), orderViews(),
      myOrders(req.user, req.query.scope),
    ]);
    const views = mineViews(allViews, mine);
    const prev = new Map(prevRows.map((p) => [p.id, p]));
    const people = views ? stagePeople(views, r) : null;
    const pipeline = views ? summarizeOrders(views, r).pipeline.map((p) => ({ ...p, people: people[p.key] || [] })) : null;
    return {
      rows: rows.map((d) => {
        const p = prev.get(d.id);
        return { ...d, prev_ball: p ? p.ball : null, prev_stages: p ? p.stages : 0, prev_scored: p ? p.scored : 0, prev_on_time: p ? p.on_time : 0 };
      }),
      staff: staff.rows.filter((e) => e.department_id !== null),
      open,
      pipeline,
    };
  })
);

router.get(
  '/orders',
  handler('orders', async (req, range) => {
    const [allOpen, allDone, allViews, mine] = await Promise.all([
      pool.query(
        `SELECT o.*, coalesce(string_agg(e.full_name, ', ' ORDER BY e.full_name), '') AS who
         FROM (${OPEN_STAGES}) o LEFT JOIN task_assignments ta ON ta.task_id = o.id
         LEFT JOIN employees e ON e.id = ta.employee_id
         GROUP BY o.id, o.title, o.status, o.deadline, o.started_at, o.department_id, o.department, o.late
         ORDER BY o.late DESC, o.deadline NULLS LAST`
      ).then((r) => r.rows),
      pool.query(
        `WITH s AS (${STAGES})
         SELECT s.*, coalesce(string_agg(e.full_name, ', ' ORDER BY e.full_name), '') AS who
         FROM s LEFT JOIN task_assignments ta ON ta.task_id = s.id LEFT JOIN employees e ON e.id = ta.employee_id
         GROUP BY s.id, s.title, s.department_id, s.department, s.started_at, s.finished_at, s.deadline,
                  s.scored, s.late_h, s.work_h
         ORDER BY s.finished_at DESC`,
        range
      ).then((r) => r.rows),
      orderViews(),
      myOrders(req.user, req.query.scope),
    ]);
    const views = mineViews(allViews, mine);
    const open = mineRows(allOpen, mine, (r) => titleNumber(r.title));
    const done = mineRows(allDone, mine, (r) => titleNumber(r.title));
    // Zakazlar — botning zakaz tahlili (order_topics.view); open/done — Trello'dagi shaxsiy bosqichlar (holdlar).
    let orders = null;
    let prev = null;
    if (views) {
      const r = { from: range[0], to: range[1] };
      const [pf, pt] = prevRange(range);
      const people = stagePeople(views, r);
      const sum = summarizeOrders(views, r);
      orders = { ...sum, pipeline: sum.pipeline.map((p) => ({ ...p, people: people[p.key] || [] })) };
      const ps = summarizeOrders(views, { from: pf, to: pt });
      prev = { delivered: { count: ps.delivered.count, on_time_pct: ps.delivered.on_time_pct, avg_lead_days: ps.delivered.avg_lead_days },
        stages: ps.pipeline.reduce((t, p) => ({ scored: t.scored + p.scored, late: t.late + p.late }), { scored: 0, late: 0 }) };
    }
    return { open, done, orders, prev };
  })
);

// Vazifa bot vazifalari: ochiqlari hammasi + davrda berilganlari (summarizeVazifa — src/vazifa.js).
const VAZIFA_TASKS = `
  SELECT v.id, v.title, v.description, v.status, v.deadline, v.created_at, v.closed_at, v.creator_id, c.full_name AS creator,
         d.name AS department, v.penalty_ball::float8 AS penalty_ball, v.penalty_sum,
         (v.created_at >= ${SINCE} AND v.created_at < ${UNTIL}) AS in_period,
         (SELECT max(ev.at) FROM vazifa_events ev WHERE ev.task_id = v.id AND ev.kind = 'review') AS review_since,
         coalesce((SELECT json_agg(json_build_object('employee_id', a.employee_id, 'name', e.full_name, 'kind', a.kind,
                     'accepted_at', a.accepted_at, 'refused_at', a.refused_at, 'refuse_reason', a.refuse_reason,
                     'removed_at', a.removed_at) ORDER BY a.assigned_at)
                   FROM vazifa_assignees a JOIN employees e ON e.id = a.employee_id WHERE a.task_id = v.id), '[]') AS assignees,
         coalesce((SELECT json_agg(json_build_object('id', p.id, 'employee_id', p.employee_id, 'name', e.full_name, 'ball', p.score::float8,
                     'amount', p.amount, 'hours', p.hours, 'cancelled', p.cancelled_at IS NOT NULL))
                   FROM vazifa_penalties p JOIN employees e ON e.id = p.employee_id WHERE p.task_id = v.id), '[]') AS penalties
  FROM vazifa_tasks v JOIN employees c ON c.id = v.creator_id LEFT JOIN departments d ON d.id = v.department_id
  WHERE v.status IN ('sent', 'accepted', 'refused', 'review') OR (v.created_at >= ${SINCE} AND v.created_at < ${UNTIL})
  ORDER BY v.created_at DESC`;

router.get('/vazifa', handler('vazifa', async (req, range) => vazifaData(range)));

async function vazifaData(range) {
  {
    const [tasks, prevTasks, settings] = await Promise.all([
      safe(VAZIFA_TASKS, range), safe(VAZIFA_TASKS, prevRange(range)),
      safe('SELECT review_remind_hours FROM vazifa_settings ORDER BY id LIMIT 1'),
    ]);
    if (tasks === null) return { ready: false };
    const reviewHours = settings && settings[0] ? settings[0].review_remind_hours : 2;
    const prev = prevRange(range);
    return {
      ready: true,
      review_hours: reviewHours,
      ...summarizeVazifa(tasks, { from: range[0], to: range[1] }, Date.now(), reviewHours),
      prev: summarizeVazifa(prevTasks.filter((t) => t.in_period), { from: prev[0], to: prev[1] }, Date.now(), reviewHours).totals,
    };
  }
}

// Bitta vazifa tarixi (vazifa_events — bot "har ptichkani kim, qachon qo'ygani" ni yozadi).
const vazifaEvents = async (id) => (await safe(
  `SELECT ev.id, ev.kind, ev.status, ev.data, ev.at, a.full_name AS actor, t.full_name AS target
   FROM vazifa_events ev LEFT JOIN employees a ON a.id = ev.actor_id
   LEFT JOIN employees t ON t.id = CASE WHEN ev.data->>'employee_id' ~ '^[0-9]+$' THEN (ev.data->>'employee_id')::int END
   WHERE ev.task_id = $1 ORDER BY ev.at, ev.id`,
  [id]
)) || [];

router.get('/vazifa/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Noto'g'ri id" });
  try {
    res.json({ events: await vazifaEvents(id) });
  } catch (err) {
    console.error('analytics/vazifa/:id xatosi:', err);
    res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
  }
});

const CL_DAYS = `
  SELECT cd.id, cd.employee_id, to_char(cd.day, 'YYYY-MM-DD') AS day, cd.delivered_at, cd.blocked_at, cd.closed_at,
         cd.asked, cd.answered, cd.penalty::float8 AS penalty, cd.cancelled_at IS NOT NULL AS cancelled
  FROM checklist_days cd WHERE cd.day BETWEEN $1::date AND $2::date`;

router.get(
  '/checklist',
  handler('checklist', async (req, range) => {
    const [employees, days, prevDays, questions, answers, settings] = await Promise.all([
      safe(`SELECT e.id, e.full_name, e.role, e.telegram_id IS NOT NULL AS has_telegram, e.is_active,
                   EXISTS (SELECT 1 FROM checklist_members m WHERE m.employee_id = e.id) AS started
            FROM employees e`),
      safe(CL_DAYS, range),
      safe(CL_DAYS, prevRange(range)),
      safe(`SELECT id, employee_id, text, to_char(day, 'YYYY-MM-DD') AS day, to_char(until_day, 'YYYY-MM-DD') AS until_day,
                   points::float8 AS points, is_active
            FROM checklist_questions WHERE day <= $2::date AND (until_day IS NULL OR until_day >= $1::date)`, range),
      safe(`SELECT employee_id, question_id, to_char(day, 'YYYY-MM-DD') AS day, answered_at
            FROM checklist_answers WHERE day BETWEEN $1::date AND $2::date`, range),
      safe('SELECT penalty_per_question::float8 AS penalty_per_question, start_time, deadline_time FROM checklist_settings ORDER BY id LIMIT 1'),
    ]);
    if (employees === null || days === null) return { ready: false };
    const [pf, pt] = prevRange(range);
    return {
      ready: true,
      settings: settings && settings[0],
      ...summarizeChecklist({ employees, days, questions: questions || [], answers: answers || [] }, { from: range[0], to: range[1] }),
      prev: summarizeChecklist({ employees, days: prevDays }, { from: pf, to: pt }).totals,
    };
  })
);

// Bitta xodimning davrdagi javoblari (matni bilan) — employees.id bo'yicha.
const checklistAnswers = async (id, from, to) => (await safe(
  `SELECT to_char(day, 'YYYY-MM-DD') AS day, question_id, question_text, answer_text, answered_at
   FROM checklist_answers WHERE employee_id = $1 AND day BETWEEN $2::date AND $3::date ORDER BY day DESC, answered_at`,
  [id, from, to]
)) || [];

router.get('/checklist/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Noto'g'ri id" });
  try {
    const { from, to } = parseRange(req.query);
    res.json({ answers: await checklistAnswers(id, from, to) });
  } catch (err) {
    console.error('analytics/checklist/:id xatosi:', err);
    res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
  }
});

// Upakovka (korpus + fasad, QR yoki qo'lda): jarayondagilari hammasi + davrda qadoqlanganlari (summarizePacking — src/packing.js).
router.get('/packing', handler('packing', async (req, range) => packingData(range, await myOrders(req.user, req.query.scope),
  ['fasad', 'korpus'].includes(req.query.kind) ? req.query.kind : null)));

// Narx/muddat qoidalari, tur bo'yicha (bot: packing_settings, Sozlamalar → «Upakovka»). Jadval yo'q bo'lsa — null.
const packingSettings = () => safe('SELECT * FROM packing_settings').then((rows) => (rows ? Object.fromEntries(rows.map((r) => [r.kind, r])) : null));

// kind — 'fasad' | 'korpus' | null (ikkalasi). Bo'lim: start-listi bor, nomida "fasad" bo'lsa fasad (bot: department_kind).
async function packingData(range, mine = null, kind = null) {
  {
    const [allOrders, allScans, depts, settings] = await Promise.all([
      safe(`SELECT o.id, o.order_number, o.kind, o.corpus_mode, o.card_name, o.arrived_at, o.packed_at, o.list_file_name, o.list_uploaded_at, t.deadline, t.status AS task_status,
                   coalesce((SELECT json_agg(json_build_object('id', e.id, 'name', e.full_name) ORDER BY e.full_name)
                             FROM employees e WHERE e.id = ANY(o.assignee_ids)), '[]') AS assignees,
                   coalesce(sum(p.quantity), 0)::int AS total, coalesce(sum(p.scanned), 0)::int AS done, count(p.id)::int AS codes,
                   round(coalesce(sum(coalesce(p.length, 0) * coalesce(p.width, 0) * p.quantity), 0) / 1000000.0, 3)::float AS area_m2,
                   (SELECT sum(r.amount)::int FROM packing_records r WHERE r.order_id = o.id) AS amount,
                   (SELECT min(r.time_zone) FROM packing_records r WHERE r.order_id = o.id) AS paid_zone,
                   (SELECT rt.rating FROM packing_ratings rt WHERE rt.order_id = o.id) AS rating
            FROM packing_orders o LEFT JOIN packing_parts p ON p.order_id = o.id LEFT JOIN tasks t ON t.id = o.task_id
            WHERE (o.packed_at IS NULL OR (o.packed_at >= ${SINCE} AND o.packed_at < ${UNTIL})) AND ($3::text IS NULL OR o.kind = $3)
            GROUP BY o.id, t.deadline, t.status`, [...range, kind]),
      safe(`SELECT s.employee_id, e.full_name AS name, p.order_id, s.manual, s.scanned_at
            FROM packing_scans s JOIN packing_parts p ON p.id = s.part_id JOIN employees e ON e.id = s.employee_id
            JOIN packing_orders o ON o.id = p.order_id
            WHERE s.scanned_at >= ${SINCE} AND s.scanned_at < ${UNTIL} AND ($3::text IS NULL OR o.kind = $3)`, [...range, kind]),
      pool.query(
        `SELECT d.id, d.name, d.default_sla_hours, d.trello_start_list,
                CASE WHEN d.name ILIKE '%fasad%' THEN 'fasad' ELSE 'korpus' END AS kind,
                coalesce((SELECT json_agg(json_build_object('id', e.id, 'name', e.full_name, 'role', e.role, 'title', ${TITLE_OF},
                            'has_telegram', e.telegram_id IS NOT NULL) ORDER BY e.full_name)
                          FROM employees e WHERE e.department_id = d.id AND e.is_active), '[]') AS staff
         FROM departments d WHERE d.module = 'fasad_sex' AND (d.trello_start_list IS NOT NULL OR d.name ILIKE '%upakovka%')
         ORDER BY (d.trello_start_list IS NOT NULL) DESC, d.id`
      ).then((r) => r.rows),
      packingSettings(),
    ]);
    const dept = depts.find((d) => !kind || d.kind === kind) || null;
    if (allOrders === null) return { ready: false, dept };
    const orders = mineRows(allOrders, mine, (o) => o.order_number);
    const kept = new Set(orders.map((o) => o.id));
    const scans = mine ? (allScans || []).filter((x) => kept.has(x.order_id)) : allScans;
    return { ready: true, dept, kind, settings: kind && settings ? settings[kind] : null,
      ...summarizePacking(orders, scans || [], { from: range[0], to: range[1] }, Date.now(), dept?.default_sla_hours ?? 24, settings) };
  }
}

// Oylik hisobot (TZ §8): shu oyda qadoqlanganlar puli + shu oyda qo'yilgan baholar (asl zakaz va qadoqlangan sanasi bilan,
// ulushi — o'sha zakazda belgilagan donasi) + hozir o'ralmaganlar. ?month=YYYY-MM&kind= (summarizeReport — src/packing.js).
router.get('/packing/report', async (req, res) => {
  const m = /^(\d{4})-(\d{2})$/.exec(req.query.month || '');
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return res.status(400).json({ error: "Oy noto'g'ri" });
  const kind = ['fasad', 'korpus'].includes(req.query.kind) ? req.query.kind : null;
  const month = `${m[1]}-${m[2]}-01`;
  try {
    const mine = await myOrders(req.user, req.query.scope);
    const [records, ratings] = await Promise.all([
      safe(`SELECT r.order_id, o.order_number, o.card_name, o.kind, r.corpus_mode, r.employee_id, e.full_name AS name,
                   r.started_at, r.completed_at, r.time_zone, r.area_m2::float, r.pieces, r.base_amount, r.time_amount, r.amount
            FROM packing_records r JOIN packing_orders o ON o.id = r.order_id JOIN employees e ON e.id = r.employee_id
            WHERE r.completed_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Tashkent')
              AND r.completed_at < (($1::date + interval '1 month')::timestamp AT TIME ZONE 'Asia/Tashkent')
              AND ($2::text IS NULL OR o.kind = $2)
            ORDER BY r.completed_at`, [month, kind]),
      safe(`SELECT rt.order_id, o.order_number, o.card_name, o.kind, o.packed_at, rt.rating, rt.amount, rt.rated_at, rb.full_name AS rated_by,
                   coalesce((SELECT json_agg(json_build_object('employee_id', r.employee_id, 'name', e.full_name, 'pieces', r.pieces))
                             FROM packing_records r JOIN employees e ON e.id = r.employee_id WHERE r.order_id = o.id), '[]') AS shares
            FROM packing_ratings rt JOIN packing_orders o ON o.id = rt.order_id LEFT JOIN employees rb ON rb.id = rt.rated_by
            WHERE rt.balance_month = $1::date AND ($2::text IS NULL OR o.kind = $2)
            ORDER BY rt.rated_at`, [month, kind]),
    ]);
    if (records === null) return res.json({ ready: false });
    const recs = mineRows(records, mine, (r) => r.order_number);
    const rates = mineRows(ratings || [], mine, (r) => r.order_number);
    res.json({ ready: true, month: month.slice(0, 7), kind, records: recs, ...summarizeReport(recs, rates) });
  } catch (err) {
    console.error('analytics/packing/report xatosi:', err);
    res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
  }
});

// Bitta zakaz: detallar (qaysi biri hali belgilanmagan) va belgilash tarixi.
router.get('/packing/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Noto'g'ri id" });
  try {
    const [parts, scans, money, rating] = await Promise.all([
      safe(`SELECT id, block, position, name, length, width, thickness, material, quantity, scanned
            FROM packing_parts WHERE order_id = $1 ORDER BY (scanned >= quantity), block, position`, [id]),
      safe(`SELECT s.id, s.scanned_at, s.manual, s.code, e.full_name AS who, p.block, p.position, p.name
            FROM packing_scans s JOIN packing_parts p ON p.id = s.part_id JOIN employees e ON e.id = s.employee_id
            WHERE p.order_id = $1 ORDER BY s.scanned_at DESC LIMIT 500`, [id]),
      safe(`SELECT r.employee_id, e.full_name AS name, r.pieces, r.area_m2::float, r.unit, r.base_rate, r.adj_rate, r.time_zone,
                   r.base_amount, r.time_amount, r.amount
            FROM packing_records r JOIN employees e ON e.id = r.employee_id WHERE r.order_id = $1 ORDER BY r.amount DESC`, [id]),
      safe(`SELECT rt.rating, rt.amount, rt.rated_at, rt.balance_month, e.full_name AS rated_by
            FROM packing_ratings rt LEFT JOIN employees e ON e.id = rt.rated_by WHERE rt.order_id = $1`, [id]),
    ]);
    res.json({ parts: parts || [], scans: scans || [], money: money || [], rating: rating && rating[0] ? rating[0] : null });
  } catch (err) {
    console.error('analytics/packing/:id xatosi:', err);
    res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
  }
});

// Montajchi da'volari: kutayotganlari hammasi + davrda yuborilganlari (summarizeClaims — src/claims.js).
const CLAIM_ROWS = (r) => safe(
        `SELECT c.id, c.order_number, c.kind, c.status, c.late, c.text, c.reason, c.delivered_at, c.created_at, c.closed_at,
                jsonb_array_length(coalesce(c.media, '[]'::jsonb)) AS media,
                c.employee_id AS installer_id, i.full_name AS installer, r.full_name AS reviewer,
                c.task_id, t.title AS task_title, t.status AS task_status, t.deadline AS task_deadline, d.name AS culprit_department,
                cu.employee_id AS culprit_id, ce.full_name AS culprit
         FROM vazifa_claims c JOIN employees i ON i.id = c.employee_id
         LEFT JOIN employees r ON r.id = c.reviewer_id
         LEFT JOIN vazifa_tasks t ON t.id = c.task_id LEFT JOIN departments d ON d.id = t.department_id
         LEFT JOIN LATERAL (SELECT a.employee_id FROM vazifa_assignees a WHERE a.task_id = c.task_id ORDER BY a.assigned_at, a.id LIMIT 1) cu ON true
         LEFT JOIN employees ce ON ce.id = cu.employee_id
         WHERE c.status = 'new' OR (c.created_at >= ${SINCE} AND c.created_at < ${UNTIL})
         ORDER BY c.created_at DESC`, r);

// Ustanovka brigadirining bahosi (Vazifa bot, 2026-12-09) — jadval yo'q bo'lsa null.
const RATING_ROWS = (r) => safe(
        `SELECT g.id, g.order_number, g.card_name, g.brigadier_id, e.full_name AS brigadier, g.finished_at, g.asked_at,
                g.answer, g.answered_at
         FROM vazifa_ratings g JOIN employees e ON e.id = g.brigadier_id
         WHERE g.finished_at >= ${SINCE} AND g.finished_at < ${UNTIL}
         ORDER BY g.finished_at DESC`, r);

router.get(
  '/claims',
  handler('claims', async (req, range) => {
    const [allClaims, allPrev, allRatings, mine] = await Promise.all([
      CLAIM_ROWS(range), CLAIM_ROWS(prevRange(range)), RATING_ROWS(range), myOrders(req.user, req.query.scope)]);
    if (allClaims === null) return { ready: false };
    const byNumber = (r) => r.order_number;
    const [claims, prev, ratings] = [allClaims, allPrev, allRatings].map((x) => mineRows(x, mine, byNumber));
    const [pf, pt] = prevRange(range);
    return {
      ready: true,
      ...summarizeClaims(claims, { from: range[0], to: range[1] }),
      prev: summarizeClaims(prev, { from: pf, to: pt }).totals,
      ratings: ratings === null ? null : summarizeRatings(ratings, { from: range[0], to: range[1] }),
    };
  })
);

// Bitta da'vo zakazi: botning zakaz tahlili (bosqichlar, kim) va upakovkada kim belgilagan.
router.get('/claims/order/:number', async (req, res) => {
  const number = String(req.params.number).slice(0, 10);
  try {
    const [view, packing] = await Promise.all([
      safe(`SELECT view FROM order_topics WHERE view->>'number' = $1 ORDER BY view->>'at' DESC LIMIT 1`, [number])
        .catch((e) => (e.code === '42703' ? null : Promise.reject(e))),
      safe(`SELECT o.packed_at, e.full_name AS who, count(*)::int AS pieces, count(*) FILTER (WHERE s.manual)::int AS manual
            FROM packing_orders o JOIN packing_parts p ON p.order_id = o.id JOIN packing_scans s ON s.part_id = p.id
            JOIN employees e ON e.id = s.employee_id WHERE o.order_number = $1 GROUP BY o.packed_at, e.full_name ORDER BY pieces DESC`, [number]),
    ]);
    res.json({ order: view && view[0] ? view[0].view : null, packing: packing || [] });
  } catch (err) {
    console.error('analytics/claims/order xatosi:', err);
    res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
  }
});

module.exports = router;
module.exports.parseRange = parseRange;
// Chap menyu belgilari: hozir e'tibor kutayotgan narsalar soni — har sahifaning o'z hisobi bilan (davrga bog'liq emas).
// ponytail: 60 s keshda; menyu har 5 daqiqada so'raydi, ko'p ochiq oyna DB'ni yuklamasin.
// Kesh kaliti — sotuvchining nomlari (o'z zakazlari bo'yicha sanaladi) yoki 'all'.
const badgeCache = new Map();
router.get('/badges', async (req, res) => {
  try {
    const mine = await myOrders(req.user, req.query.scope);
    const key = mine ? mine.names.join('|') : 'all';
    let cached = badgeCache.get(key);
    if (!cached || Date.now() - cached.at > 60e3) {
      const r = parseRange({});
      const range = [r.from, r.to];
      const [allViews, vazifa, packing, allClaims] = await Promise.all([
        orderViews(), vazifaData(range), packingData(range, mine), CLAIM_ROWS(range),
      ]);
      const views = mineViews(allViews, mine);
      const claims = mineRows(allClaims, mine, (c) => c.order_number);
      cached = {
        at: Date.now(),
        data: {
          orders: views ? summarizeOrders(views, r).states.late : null, // Umumiy holatdagi "Kechikmoqda" bilan bir xil
          tasks: vazifa.ready ? vazifa.attention.length : null,
          packing: packing.ready ? packing.now.overdue : null,
          // menyuda «Fasad upakovka» / «Korpus upakovka» — har biri o'z kechikkanlari
          packing_fasad: packing.ready ? packing.open.filter((o) => o.overdue && o.kind === 'fasad').length : null,
          packing_korpus: packing.ready ? packing.open.filter((o) => o.overdue && o.kind === 'korpus').length : null,
          claims: claims ? claims.filter((c) => c.status === 'new').length : null,
        },
      };
      badgeCache.set(key, cached);
    }
    // Faqat ko'ra oladigan sahifalarining belgilari (kalit = sahifa id'si; tasks = Vazifalar)
    res.json(Object.fromEntries(Object.entries(cached.data).filter(([page]) => can(req.user.rights, page.split('_')[0]))));
  } catch (err) {
    console.error('analytics/badges xatosi:', err);
    res.status(500).json({ error: "Ma'lumotni olishda xatolik" });
  }
});

module.exports.prevRange = prevRange;
