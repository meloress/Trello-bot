/**
 * Zakazlar statistikasi — `order_topics.view`dan (bot har ertalab va zakaz o'zgarganda yozadi:
 * `order_template.order_view()["data"]`, rasm bilan bir xil hisob). Bu yerda faqat yig'ish:
 * "bugun"ga bog'liq qiymatlar (qolgan kun, hozirgi bosqich kechikishi) hozirgi vaqtga qayta hisoblanadi,
 * qolgani botnikicha. Toza funksiya — tests/test_orders.js.
 */
const STAGES = ['KONTROL', 'KROY', 'RASPIL', 'SEH', 'UST']; // GIPLAB 2026-12-09 dan kroy ichida
const DAY = 86400e3;

const tashkentDay = (iso) => new Date(new Date(iso).getTime() + 5 * 3600e3).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY); // b - a, kunlarda
const avg = (xs) => (xs.length ? Math.round((xs.reduce((t, x) => t + x, 0) / xs.length) * 10) / 10 : null);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

/** Zakazning hozirgi holati: late | stopped | kontrol | ontime (bot banneri bilan bir xil tartib). */
function liveState(v, today) {
  const left = v.deadline ? daysBetween(today, tashkentDay(v.deadline)) : null;
  const cur = v.stages.find((s) => s.key === v.current);
  const stageLate = cur && cur.plan_e ? daysBetween(tashkentDay(cur.plan_e), today) : null;
  const state = (left !== null && left < 0) || stageLate > 0 ? 'late' : v.stopped ? 'stopped' : v.current === 'KONTROL' ? 'kontrol' : 'ontime';
  return { left, stageLate, state };
}

function summarizeOrders(views, range, now = new Date()) {
  const today = tashkentDay(now);
  const inRange = (iso) => iso && tashkentDay(iso) >= range.from && tashkentDay(iso) <= range.to;
  const open = views.filter((v) => !v.finished).map((v) => ({ ...v, ...liveState(v, today) }));

  const brief = (v) => ({
    number: v.number, title: v.title, seller: v.seller, current: v.current, state: v.state,
    left: v.left, stage_late: v.stageLate, deadline: v.deadline, start: v.start, where: v.where,
    stopped: v.stopped, stop_hours: v.stop_hours, routes: v.routes,
    age_days: v.start ? daysBetween(tashkentDay(v.start), today) : null,
    // hozirgi bosqich kechikishi ham bugungi: bot yozgani ertalabdan beri eskirgan bo'lishi mumkin
    stages: v.stageLate > 0 ? v.stages.map((s) => (s.key === v.current ? { ...s, late_days: v.stageLate } : s)) : v.stages,
  });

  const states = { late: 0, stopped: 0, kontrol: 0, ontime: 0 };
  for (const v of open) states[v.state] += 1;

  const pipeline = STAGES.map((key) => {
    const here = open.filter((v) => v.current === key);
    // davrda shu bosqichni tugatgan zakazlar: rejaga nisbatan
    const done = views.map((v) => v.stages.find((s) => s.key === key)).filter((s) => s && s.real_e && inRange(s.real_e));
    const scored = done.filter((s) => s.late_days !== null);
    const late = scored.filter((s) => s.late_days > 0);
    return {
      key,
      now: here.length,
      now_late: here.filter((v) => v.stageLate > 0).length,
      done: done.length,
      on_time_pct: pct(scored.length - late.length, scored.length),
      avg_late_days: avg(late.map((s) => s.late_days)),
      avg_days: avg(done.filter((s) => s.real_s).map((s) => (Date.parse(s.real_e) - Date.parse(s.real_s)) / DAY)),
      // shu bosqichlar uchun rejadagi davomiylik (stop vaqti qo'shilgan) — "haqiqiy vs reja" grafigi uchun
      avg_plan_days: avg(done.filter((s) => s.plan_s && s.plan_e).map((s) => (Date.parse(s.plan_e) - Date.parse(s.plan_s)) / DAY)),
      scored: scored.length,
      late: late.length,
    };
  });

  const delivered = views.filter((v) => v.finished && inRange(v.closed));
  const deliveredLate = delivered.filter((v) => v.late_days !== null && v.late_days > 0);
  const deliveredScored = delivered.filter((v) => v.late_days !== null);

  return {
    total: views.length,
    open: open.length,
    states,
    no_deadline: open.filter((v) => !v.deadline).length,
    pipeline,
    overdue: open.filter((v) => v.left !== null && v.left < 0).sort((a, b) => a.left - b.left).map(brief),
    due_soon: open.filter((v) => v.left !== null && v.left >= 0 && v.left <= 7).sort((a, b) => a.left - b.left).map(brief),
    behind: open.filter((v) => v.state === 'late' && !(v.left !== null && v.left < 0)).sort((a, b) => b.stageLate - a.stageLate).map(brief),
    stopped: open.filter((v) => v.stopped).map(brief),
    list: open.map(brief).sort((a, b) => (a.left ?? 9999) - (b.left ?? 9999)),
    delivered: {
      count: delivered.length,
      on_time: deliveredScored.length - deliveredLate.length,
      late: deliveredLate.length,
      on_time_pct: pct(deliveredScored.length - deliveredLate.length, deliveredScored.length),
      avg_late_days: avg(deliveredLate.map((v) => v.late_days)),
      avg_lead_days: avg(delivered.filter((v) => v.start).map((v) => daysBetween(tashkentDay(v.start), tashkentDay(v.closed)))),
      list: delivered.map((v) => ({ ...brief({ ...v, ...liveState(v, today) }), finished: true, closed: v.closed, late_days: v.late_days,
        lead_days: v.start ? daysBetween(tashkentDay(v.start), tashkentDay(v.closed)) : null }))
        .sort((a, b) => b.closed.localeCompare(a.closed)),
    },
    avg_age_days: avg(open.filter((v) => v.start).map((v) => daysBetween(tashkentDay(v.start), today))),
    updated_at: views.reduce((m, v) => (v.at && (!m || v.at > m) ? v.at : m), null),
  };
}

const personKey = (name) => (name || '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Xodimlar kesimi: bot har bosqichga yozgan "Kim" (`stages[].who` — xodimning to'liq ismi) bo'yicha.
 * Davrda tugatgan bosqichlari (reja bilan farqi) + hozir ishlayotgan bosqichlari (bugungi kechikish).
 * Qaytaradi: Map(ism kichik harfda -> { done, late, on_time_pct, avg_late_days, now, now_late, items }).
 * ponytail: ism bo'yicha moslash — bot ham ismni bazadagi full_name'dan oladi; ism o'zgarsa eski bosqichlar ulanmaydi.
 */
function personStages(views, range, now = new Date()) {
  const today = tashkentDay(now);
  const inRange = (iso) => iso && tashkentDay(iso) >= range.from && tashkentDay(iso) <= range.to;
  const out = new Map();
  for (const v of views) {
    for (const s of v.stages) {
      if (!s.who) continue;
      const current = !v.finished && v.current === s.key;
      if (!(current || (s.real_e && inRange(s.real_e)))) continue;
      const late = current ? (s.plan_e ? daysBetween(tashkentDay(s.plan_e), today) : null) : s.late_days;
      const k = personKey(s.who);
      if (!out.has(k)) out.set(k, { done: 0, late: 0, late_sum: 0, scored: 0, now: 0, now_late: 0, items: [] });
      const p = out.get(k);
      if (current) {
        p.now += 1;
        if (late > 0) p.now_late += 1;
      } else {
        p.done += 1;
        if (late !== null) p.scored += 1;
        if (late > 0) { p.late += 1; p.late_sum += late; }
      }
      p.items.push({
        number: v.number, title: v.title, who: s.who, key: s.key, plan_s: s.plan_s, plan_e: s.plan_e, real_s: s.real_s,
        real_e: s.real_e, late_days: late, current,
      });
    }
  }
  for (const p of out.values()) {
    p.on_time_pct = pct(p.scored - p.late, p.scored);
    p.avg_late_days = p.late ? Math.round((p.late_sum / p.late) * 10) / 10 : null;
    delete p.late_sum;
    p.items.sort((a, b) => (b.current - a.current) || String(b.real_e).localeCompare(String(a.real_e)));
  }
  return out;
}

/**
 * Bosqich kesimi: har bosqichda (KONTROL…UST) kim ishlagan — davrda tugatgan / kech / hozir qo'lida.
 * Qaytaradi: { KROY: [{ name, done, late, now, now_late }], … }, ko'p ishlagan tepada.
 */
function stagePeople(views, range, now = new Date()) {
  const out = {};
  for (const [, p] of personStages(views, range, now)) {
    for (const i of p.items) {
      const list = (out[i.key] ||= []);
      let row = list.find((x) => personKey(x.name) === personKey(i.who));
      if (!row) list.push((row = { name: i.who.replace(/\s+/g, ' ').trim(), done: 0, late: 0, now: 0, now_late: 0 }));
      if (i.current) { row.now += 1; if (i.late_days > 0) row.now_late += 1; }
      else { row.done += 1; if (i.late_days > 0) row.late += 1; }
    }
  }
  for (const list of Object.values(out)) list.sort((a, b) => (b.done + b.now) - (a.done + a.now));
  return out;
}

module.exports = { summarizeOrders, personStages, stagePeople, personKey, tashkentDay, daysBetween };
