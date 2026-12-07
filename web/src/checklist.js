/**
 * Checklist bot statistikasi — `checklist_*` jadvallaridan (boshqa repo: Desktop/checklist bot).
 * Ta'riflar botning o'z Mini App statistikasi (webapp.py /api/stats) bilan bir xil:
 *  - hisobga kiradigan kun = yopilgan (21:00 hisobi bo'lgan) VA savol yetib borgan yoki xodim botni bloklagan;
 *    yetib bormagan kun (botni hech ochmagan) xodim aybi emas — hisobga kirmaydi, alohida ko'rsatiladi;
 *  - jarima = bekor qilinmaganlari; savol shu kuni yuboriladimi = service.on_day (is_active, day <= kun <= until_day);
 *  - kech javob = kun yopilgandan (closed_at) keyin yozilgan javob (yarim tungacha qabul qilinadi, jarima qoladi).
 * Toza funksiya — tests/test_checklist.js.
 */
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const r2 = (v) => Math.round(v * 100) / 100;
// service.on_day: is_active VA day <= kun <= until_day (o'chirilgan savol hech qachon yuborilmaydi)
const applies = (q, day) => q.is_active && q.day <= day && (!q.until_day || day <= q.until_day);

/** Kun holati (issiqlik xaritasi katagi). */
function dayState(d) {
  if (!d.closed_at) return 'open';
  if (!d.delivered_at && !d.blocked_at) return 'undelivered';
  if (!d.delivered_at) return 'blocked';
  if (d.answered >= d.asked) return 'full';
  return d.answered ? 'partial' : 'none';
}

/**
 * data: { employees: [{ id, full_name, role, trello_employee_id, has_telegram, started, is_active }],
 *         days: [{ id, employee_id, day, delivered_at, blocked_at, closed_at, asked, answered, penalty, cancelled }],
 *         questions: [{ id, employee_id, text, day, until_day, points, is_active }],
 *         answers: [{ employee_id, question_id, day, answered_at }] }
 * range: { from, to } (YYYY-MM-DD).
 */
function summarizeChecklist({ employees, days, questions = [], answers = [] }, range) {
  const inRange = days.filter((d) => d.day >= range.from && d.day <= range.to);
  const counted = inRange.filter((d) => d.closed_at && (d.delivered_at || d.blocked_at));
  const rowOf = new Map(inRange.map((d) => [`${d.employee_id}|${d.day}`, d]));
  const emp = new Map(employees.map((e) => [e.id, e]));

  const late = new Map(); // employee_id -> kech javoblar soni
  for (const a of answers) {
    const d = rowOf.get(`${a.employee_id}|${a.day}`);
    if (d && d.closed_at && Date.parse(a.answered_at) > Date.parse(d.closed_at)) late.set(a.employee_id, (late.get(a.employee_id) || 0) + 1);
  }

  const people = new Map();
  for (const d of inRange) {
    if (!people.has(d.employee_id)) {
      const e = emp.get(d.employee_id) || {};
      people.set(d.employee_id, {
        id: d.employee_id, name: e.full_name || '?', role: e.role || null, employee_id: e.trello_employee_id ?? null,
        started: !!e.started, has_telegram: !!e.has_telegram,
        days: 0, asked: 0, answered: 0, full_days: 0, zero_days: 0, missed_days: 0, penalty: 0, cancelled: 0,
        blocked_days: 0, undelivered_days: 0, late_answers: late.get(d.employee_id) || 0, cells: {},
      });
    }
    const p = people.get(d.employee_id);
    const state = dayState(d);
    p.cells[d.day] = { state, asked: d.asked, answered: d.answered, closed_at: d.closed_at, day_id: d.id, penalty: d.penalty, cancelled: !!d.cancelled };
    if (state === 'undelivered') { p.undelivered_days += 1; continue; }
    if (state === 'open') continue;
    p.days += 1;
    p.asked += d.asked;
    p.answered += d.answered;
    if (state === 'blocked') p.blocked_days += 1;
    if (d.answered >= d.asked) p.full_days += 1; else p.missed_days += 1;
    if (!d.answered) p.zero_days += 1;
    if (d.cancelled) p.cancelled += 1; else p.penalty = r2(p.penalty + d.penalty);
  }

  const daily = new Map();
  for (const d of counted) {
    if (!daily.has(d.day)) daily.set(d.day, { day: d.day, people: 0, full_people: 0, asked: 0, answered: 0, penalty: 0 });
    const x = daily.get(d.day);
    x.people += 1;
    if (d.answered >= d.asked) x.full_people += 1;
    x.asked += d.asked;
    x.answered += d.answered;
    if (!d.cancelled) x.penalty = r2(x.penalty + d.penalty);
  }

  const lastDay = counted.reduce((m, d) => (d.day > m ? d.day : m), '');
  const last = lastDay ? {
    day: lastDay,
    rows: counted.filter((d) => d.day === lastDay).map((d) => ({
      id: d.employee_id, name: emp.get(d.employee_id)?.full_name || '?', asked: d.asked, answered: d.answered, state: dayState(d),
      penalty: d.cancelled ? 0 : d.penalty,
    })).sort((a, b) => (a.answered / a.asked) - (b.answered / b.asked) || a.name.localeCompare(b.name)),
  } : null;

  // Savol kesimi: savol hisobga kiradigan kunlarda necha marta yuborildi, nechtasiga javob bor.
  const answered = new Set(answers.map((a) => `${a.employee_id}|${a.question_id}|${a.day}`));
  const qs = questions.map((q) => {
    const ds = counted.filter((d) => d.employee_id === q.employee_id && applies(q, d.day));
    const got = ds.filter((d) => answered.has(`${q.employee_id}|${q.id}|${d.day}`)).length;
    return { id: q.id, text: q.text, employee_id: q.employee_id, name: emp.get(q.employee_id)?.full_name || '?',
      points: q.points, active: q.is_active && !q.until_day, sent: ds.length, answered: got, pct: pct(got, ds.length) };
  }).filter((q) => q.sent || q.active).sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101) || b.sent - a.sent);

  // Savoli bor, lekin javob yo'li yopiq: botni ochmagan (savol yetib bormaydi) yoki Trello'ga bog'lanmagan.
  const withQuestions = new Set(questions.filter((q) => q.is_active && !q.until_day).map((q) => q.employee_id));
  const ready = [...withQuestions].map((id) => emp.get(id)).filter(Boolean);

  const totals = {
    people: new Set(counted.map((d) => d.employee_id)).size,
    days: counted.length,
    asked: counted.reduce((t, d) => t + d.asked, 0),
    answered: counted.reduce((t, d) => t + d.answered, 0),
    full_days: counted.filter((d) => d.answered >= d.asked).length,
    zero_days: counted.filter((d) => !d.answered).length,
    penalty: r2(counted.reduce((t, d) => t + (d.cancelled ? 0 : d.penalty), 0)),
    cancelled: counted.filter((d) => d.cancelled).length,
    undelivered: inRange.filter((d) => dayState(d) === 'undelivered').length,
    late_answers: [...late.values()].reduce((t, n) => t + n, 0),
  };
  totals.pct = pct(totals.answered, totals.asked);
  totals.full_pct = pct(totals.full_days, totals.days);

  return {
    totals,
    people: [...people.values()].map((p) => ({ ...p, pct: pct(p.answered, p.asked), full_pct: pct(p.full_days, p.days) }))
      .sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101) || b.penalty - a.penalty || a.name.localeCompare(b.name)),
    daily: [...daily.values()].map((x) => ({ ...x, pct: pct(x.answered, x.asked) })).sort((a, b) => a.day.localeCompare(b.day)),
    days: [...new Set(inRange.map((d) => d.day))].sort(),
    last,
    questions: qs,
    not_started: ready.filter((e) => !e.started).map((e) => ({ id: e.id, name: e.full_name })),
    not_linked: ready.filter((e) => e.trello_employee_id === null || e.trello_employee_id === undefined).map((e) => ({ id: e.id, name: e.full_name })),
  };
}

module.exports = { summarizeChecklist, dayState };
