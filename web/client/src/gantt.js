/** Zakazlar kalendari va qidiruv uchun sof hisob (DOM yo'q) — tests/test_gantt.mjs. */
const DAY = 86400e3;
const TZ = 5 * 3600e3; // Toshkent
const dayStart = (t) => Math.floor((t + TZ) / DAY) * DAY - TZ;
const ms = (iso) => (iso ? Date.parse(iso) : null);

/**
 * Bitta zakazning bo'laklari: [{ key, s, e, cut, kind, track }] (ms). kind: 'ontime' | 'late' | 'now' | 'none' (rejasi yo'q) |
 * 'wait' (hozirgi bosqich hali boshlanmagan — masalan material kutyapti: reja boshlangan kundan bugungacha).
 * cut — reja tugagan payt: undan keyingi qism kechikish; faqat bot "kech" degan bosqichda (late_days / stage_late > 0),
 * shuning uchun rang yozuvga zid chiqmaydi. Parallel bosqichlar (FASAD korpus raspilida ketadi) alohida yo'lga tushadi.
 */
export function orderBars(v, now) {
  const ends = [];
  return v.stages.flatMap((s) => {
    const cur = !v.finished && s.key === v.current;
    const wait = cur && !s.real_s;
    const from = ms(wait ? s.plan_s : s.real_s);
    const to = ms(s.real_e) ?? (v.finished ? ms(v.closed) : s.done ? null : now);
    if (from === null || to === null || to <= from) return [];
    const late = cur ? v.stage_late > 0 : s.late_days > 0;
    const plan = ms(s.plan_e);
    const kind = wait ? 'wait' : cur || !s.real_e ? 'now' : s.late_days === null ? 'none' : late ? 'late' : 'ontime';
    return [{ key: s.key, s: from, e: to, cut: late && plan !== null ? Math.min(Math.max(plan, from), to) : to, kind, late }];
  }).sort((a, b) => a.s - b.s).map((b) => {
    let track = ends.findIndex((e) => e <= b.s + 3600e3); // bir soatgacha ustma-ust — bitta yo'l
    if (track < 0) track = ends.length;
    ends[track] = b.e;
    return { ...b, track };
  });
}

/** Kalendar oralig'i va sana belgilari: eng eski ishdan eng kech muddatgacha, lekin bugundan ±120/60 kundan uzoq emas. */
export function ganttScale(orders, now) {
  const starts = [], ends = [now];
  for (const v of orders) {
    for (const b of orderBars(v, now)) { starts.push(b.s); ends.push(b.e); }
    if (v.start) starts.push(ms(v.start));
    if (v.deadline) ends.push(ms(v.deadline));
  }
  const from = dayStart(Math.max(Math.min(now - 7 * DAY, ...starts), now - 120 * DAY));
  const to = dayStart(Math.min(Math.max(...ends), now + 60 * DAY)) + 3 * DAY;
  const n = Math.round((to - from) / DAY);
  const step = n <= 21 ? 2 : n <= 100 ? 7 : 14;
  const ticks = [];
  for (let t = from + step * DAY; t < to - DAY; t += step * DAY) ticks.push(t);
  return { from, to, ticks, at: (t) => Math.max(0, Math.min(100, ((t - from) / (to - from)) * 100)) };
}

/* ---------- Qidiruv (Ctrl+K) ---------- */

const norm = (s) => String(s || '').toLowerCase().replace(/[‘’ʻʼ`']/g, '').replace(/\s+/g, ' ').trim();

/** Har so'z topilishi shart; so'z boshidan mos kelgani va qisqa nomi tepada. items: [{ text, … }]. */
export function searchHits(items, query, limit = 8) {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  return items.map((it) => {
    const t = norm(it.text);
    let rank = 0;
    for (const w of words) {
      const i = t.indexOf(w);
      if (i < 0) return null;
      rank += i === 0 ? 0 : t[i - 1] === ' ' ? 1 : 3;
    }
    return { it, rank, len: t.length };
  }).filter(Boolean).sort((a, b) => a.rank - b.rank || a.len - b.len).slice(0, limit).map((x) => x.it);
}
