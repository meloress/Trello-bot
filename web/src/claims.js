/**
 * Montajchi da'volari — `vazifa_claims` (Vazifa bot, 3-modul). Botdagi oqim (handlers.py):
 *  montajchi da'vo yuboradi -> ko'rib chiquvchi (kuzatuvchi) aybdorni tanlaydi = shu xodimga vazifa yaratiladi
 *  (status "assigned", task_id) yoki asossiz deb yopadi ("rejected", reason);
 *  late = dostavkadan 3 soatdan keyin yuborilgan (kodeks: javobgarlik montajchida bo'lishi mumkin), NULL = noma'lum.
 * Aybdor = vazifaning birinchi ijrochisi (ko'rib chiquvchi aynan uni tanlagan; keyin brigadir boshqaga bersa ham).
 * Toza funksiya — tests/test_claims.js.
 */
const H = 3600e3;
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const avg = (xs) => (xs.length ? Math.round((xs.reduce((t, x) => t + x, 0) / xs.length) * 10) / 10 : null);
const tashkentDay = (iso) => new Date(new Date(iso).getTime() + 5 * H).toISOString().slice(0, 10);
const KINDS = ['miss', 'broken', 'wrong', 'other'];

/**
 * claims: [{ id, order_number, kind, status, late, created_at, closed_at, installer_id, installer, reviewer,
 *            culprit_id, culprit, culprit_department, task_status }]
 */
function summarizeClaims(claims, range, now = Date.now()) {
  const inRange = (iso) => iso && tashkentDay(iso) >= range.from && tashkentDay(iso) <= range.to;
  const live = claims.map((c) => ({
    ...c,
    in_period: inRange(c.created_at),
    wait_h: c.status === 'new' ? Math.floor((now - Date.parse(c.created_at)) / H) : null,
    review_h: c.closed_at ? Math.round(((Date.parse(c.closed_at) - Date.parse(c.created_at)) / H) * 10) / 10 : null,
  }));
  const period = live.filter((c) => c.in_period);
  const pending = live.filter((c) => c.status === 'new').sort((a, b) => b.wait_h - a.wait_h);
  const decided = period.filter((c) => c.status !== 'new');

  const group = (key, name, rows, extra) => {
    const m = new Map();
    for (const c of rows) {
      const k = c[key];
      if (k === null || k === undefined) continue;
      if (!m.has(k)) m.set(k, { id: k, name: c[name], claims: 0, kinds: {}, orders: new Set(), ...extra() });
      const x = m.get(k);
      x.claims += 1;
      x.kinds[c.kind] = (x.kinds[c.kind] || 0) + 1;
      x.orders.add(c.order_number);
    }
    return m;
  };

  const installers = group('installer_id', 'installer', period, () => ({ late: 0, rejected: 0, assigned: 0, pending: 0 }));
  for (const c of period) {
    const x = installers.get(c.installer_id);
    if (c.late) x.late += 1;
    if (c.status === 'rejected') x.rejected += 1;
    else if (c.status === 'assigned') x.assigned += 1;
    else x.pending += 1;
  }
  const culprits = group('culprit_id', 'culprit', period.filter((c) => c.status === 'assigned'), () => ({ department: null, open_tasks: 0 }));
  for (const c of period.filter((x) => x.status === 'assigned' && x.culprit_id)) {
    const x = culprits.get(c.culprit_id);
    x.department = x.department || c.culprit_department;
    if (['sent', 'accepted', 'refused', 'review'].includes(c.task_status)) x.open_tasks += 1;
  }

  const byOrder = new Map();
  for (const c of period) byOrder.set(c.order_number, [...(byOrder.get(c.order_number) || []), c]);

  const daily = new Map();
  for (const c of period) {
    const d = tashkentDay(c.created_at);
    if (!daily.has(d)) daily.set(d, { day: d, claims: 0 });
    daily.get(d).claims += 1;
  }
  const done = (m) => [...m.values()].map(({ orders, ...x }) => ({ ...x, orders: orders.size }));

  return {
    claims: live,
    now: { pending: pending.length, oldest_h: pending.length ? pending[0].wait_h : null },
    pending,
    totals: {
      claims: period.length,
      orders: byOrder.size,
      late: period.filter((c) => c.late).length,
      unknown_delivery: period.filter((c) => c.late === null || c.late === undefined).length,
      assigned: period.filter((c) => c.status === 'assigned').length,
      rejected: period.filter((c) => c.status === 'rejected').length,
      assigned_pct: pct(period.filter((c) => c.status === 'assigned').length, decided.length),
      avg_review_h: avg(decided.filter((c) => c.review_h !== null).map((c) => c.review_h)),
    },
    kinds: KINDS.map((k) => ({ kind: k, claims: period.filter((c) => c.kind === k).length })),
    installers: done(installers).sort((a, b) => b.claims - a.claims),
    culprits: done(culprits).sort((a, b) => b.claims - a.claims),
    repeat_orders: [...byOrder].filter(([, cs]) => cs.length > 1).map(([order, cs]) => ({ order, claims: cs.length, kinds: [...new Set(cs.map((c) => c.kind))] }))
      .sort((a, b) => b.claims - a.claims),
    daily: [...daily.values()].sort((a, b) => a.day.localeCompare(b.day)),
  };
}

module.exports = { summarizeClaims, KINDS };
