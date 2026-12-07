/**
 * Vazifa bot statistikasi — `vazifa_*` jadvallaridan (boshqa repo: Desktop/vazifa bot). Ta'riflar botning
 * o'z Mini App statistikasi (webapp.py /api/stats, /api/dashboard) bilan bir xil:
 *  - "berildi" = ijrochi qatori (rad etmagan), vazifa tanlangan davrda yaratilgan;
 *  - yopilgan vazifa "kech" = vazifa_penalties.hours > 0 (bot faqat ishlayotgan vaqtni sanaydi —
 *    tekshiruvda yotgan vaqt kechikish emas), aks holda "o'z vaqtida";
 *  - "muddati o'tgan" = holat sent/accepted va muddat o'tgan (alohida holat emas);
 *  - tekshiruv "uzoq kutyapti" = oxirgi "review" voqeasidan beri >= review_remind_hours.
 * Toza funksiya — tests/test_vazifa.js.
 */
const OPEN = ['sent', 'accepted', 'refused', 'review'];
const RUNNING = ['sent', 'accepted'];
const H = 3600e3;

const tashkentDay = (iso) => new Date(new Date(iso).getTime() + 5 * H).toISOString().slice(0, 10);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const avg = (xs) => (xs.length ? Math.round((xs.reduce((t, x) => t + x, 0) / xs.length) * 10) / 10 : null);
const r2 = (v) => Math.round(v * 100) / 100;

/** Bitta vazifaning hozirgi holati (bugunga nisbatan). */
function liveTask(t, now, reviewHours) {
  const pens = t.penalties || [];
  const active = pens.filter((x) => !x.cancelled);
  t = {
    ...t,
    late_hours: pens.reduce((m, x) => Math.max(m, x.hours || 0), 0),
    ball: r2(active.reduce((s, x) => s + x.ball, 0)),
    amount: active.reduce((s, x) => s + x.amount, 0),
  };
  const overdue = RUNNING.includes(t.status) && Date.parse(t.deadline) < now;
  const reviewWait = t.status === 'review' && t.review_since ? (now - Date.parse(t.review_since)) / H : null;
  return {
    ...t,
    open: OPEN.includes(t.status),
    overdue,
    overdue_hours: overdue ? Math.ceil((now - Date.parse(t.deadline)) / H) : 0,
    review_wait_h: reviewWait === null ? null : Math.floor(reviewWait),
    review_stale: reviewWait !== null && reviewHours > 0 && reviewWait >= reviewHours,
    late: t.status === 'done' ? t.late_hours > 0 : null,
  };
}

/**
 * tasks: [{ id, title, status, deadline, created_at, closed_at, creator_id, creator, department,
 *           in_period, review_since, assignees: [{ employee_id, name, refused_at, removed_at }],
 *           penalties: [{ id, employee_id, name, ball, amount, hours, cancelled }] }]
 * Kechikish soati bekor qilingan jarimada ham sanaladi (bot ham shunday); ball/summa — faqat bekor qilinmagan.
 * range: { from, to } (Toshkent kunlari). Qaytaradi: tasks (jonli maydonlar bilan) + yig'indilar.
 */
function summarizeVazifa(tasks, range, now = Date.now(), reviewHours = 2) {
  const live = tasks.map((t) => liveTask(t, now, reviewHours));
  const period = live.filter((t) => t.in_period);
  const open = live.filter((t) => t.open);
  const done = period.filter((t) => t.status === 'done');
  const doneLate = done.filter((t) => t.late);
  const inRange = (iso) => iso && tashkentDay(iso) >= range.from && tashkentDay(iso) <= range.to;

  const people = new Map();
  const person = (a) => {
    if (!people.has(a.employee_id)) {
      people.set(a.employee_id, { id: a.employee_id, name: a.name, given: 0, done: 0, on_time: 0, late: 0, late_hours: 0,
        open: 0, overdue: 0, refused: 0, ball: 0, amount: 0 });
    }
    return people.get(a.employee_id);
  };
  for (const t of live) {
    const seen = new Set();
    for (const a of t.assignees) {
      if (a.refused_at) {
        if (inRange(a.refused_at)) person(a).refused += 1;
        continue;
      }
      if (seen.has(a.employee_id)) continue;
      seen.add(a.employee_id);
      const p = person(a);
      if (t.in_period) {
        p.given += 1;
        if (t.status === 'done') {
          const h = (t.penalties || []).filter((x) => x.employee_id === a.employee_id).reduce((m, x) => Math.max(m, x.hours || 0), 0);
          p.done += 1;
          if (h > 0) { p.late += 1; p.late_hours += h; } else p.on_time += 1;
        }
      }
      if (t.open && !a.removed_at) {
        p.open += 1;
        if (t.overdue) p.overdue += 1;
      }
    }
    for (const a of t.penalties || []) {
      if (!t.in_period || a.cancelled) continue;
      const p = person(a);
      p.ball = r2(p.ball + a.ball);
      p.amount += a.amount;
    }
  }

  const creators = new Map();
  for (const t of live) {
    if (!creators.has(t.creator_id)) creators.set(t.creator_id, { id: t.creator_id, name: t.creator, given: 0, done: 0, on_time: 0, open: 0, review: 0, review_stale: 0, oldest_review_h: null });
    const c = creators.get(t.creator_id);
    if (t.in_period) {
      c.given += 1;
      if (t.status === 'done') { c.done += 1; if (!t.late) c.on_time += 1; }
    }
    if (t.open) c.open += 1;
    if (t.status === 'review') {
      c.review += 1;
      if (t.review_stale) c.review_stale += 1;
      if (t.review_wait_h !== null) c.oldest_review_h = Math.max(c.oldest_review_h ?? 0, t.review_wait_h);
    }
  }

  const deps = new Map();
  for (const t of period) {
    const k = t.department || "Bo'limsiz (ofis)";
    if (!deps.has(k)) deps.set(k, { name: k, given: 0, done: 0, on_time: 0, late: 0, open: 0, cancelled: 0, ball: 0, amount: 0 });
    const d = deps.get(k);
    d.given += 1;
    if (t.status === 'done') { d.done += 1; if (t.late) d.late += 1; else d.on_time += 1; }
    else if (t.open) d.open += 1;
    else d.cancelled += 1;
    d.ball = r2(d.ball + t.ball);
    d.amount += t.amount;
  }

  const daily = new Map();
  const day = (k) => {
    if (!daily.has(k)) daily.set(k, { day: k, given: 0, closed: 0 });
    return daily.get(k);
  };
  for (const t of live) {
    if (t.in_period) day(tashkentDay(t.created_at)).given += 1;
    if (t.status === 'done' && inRange(t.closed_at)) day(tashkentDay(t.closed_at)).closed += 1;
  }

  const finish = (m, f) => [...m.values()].map((x) => ({ ...x, on_time_pct: pct(x.on_time, x.done), ...(f ? f(x) : {}) }));
  return {
    tasks: live,
    totals: {
      given: period.length,
      done: done.length,
      on_time: done.length - doneLate.length,
      late: doneLate.length,
      on_time_pct: pct(done.length - doneLate.length, done.length),
      cancelled: period.filter((t) => t.status === 'cancelled').length,
      avg_close_h: avg(done.filter((t) => t.closed_at).map((t) => (Date.parse(t.closed_at) - Date.parse(t.created_at)) / H)),
      ball: r2(period.reduce((s, t) => s + t.ball, 0)),
      amount: period.reduce((s, t) => s + t.amount, 0),
    },
    now: {
      open: open.length,
      overdue: open.filter((t) => t.overdue).length,
      sent: open.filter((t) => t.status === 'sent').length,
      accepted: open.filter((t) => t.status === 'accepted').length,
      review: open.filter((t) => t.status === 'review').length,
      review_stale: open.filter((t) => t.review_stale).length,
      refused: open.filter((t) => t.status === 'refused').length,
    },
    // Botning "Diqqat" ro'yxati bilan bir xil tartib: muddati o'tgan, rad etilgan, uzoq tekshiruvda.
    attention: [
      ...open.filter((t) => t.overdue).sort((a, b) => b.overdue_hours - a.overdue_hours).map((t) => ({ ...t, reason: 'overdue' })),
      ...open.filter((t) => t.status === 'refused').map((t) => ({ ...t, reason: 'refused' })),
      ...open.filter((t) => t.review_stale).sort((a, b) => b.review_wait_h - a.review_wait_h).map((t) => ({ ...t, reason: 'review' })),
    ],
    people: finish(people).sort((a, b) => a.ball - b.ball || b.late - a.late || b.overdue - a.overdue || a.name.localeCompare(b.name)),
    creators: finish(creators).sort((a, b) => b.given - a.given || b.open - a.open),
    departments: finish(deps).sort((a, b) => a.ball - b.ball || b.given - a.given),
    daily: [...daily.values()].filter((d) => d.day >= range.from && d.day <= range.to).sort((a, b) => a.day.localeCompare(b.day)),
  };
}

module.exports = { summarizeVazifa, OPEN };
