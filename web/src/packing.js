/**
 * Korpus upakovka statistikasi — `packing_orders/parts/scans` (bot: services/packing_service.py).
 *  - zakaz "raspildan chiqdi" (arrived_at) paytidan qadoqlash boshlanadi, oxirgi detal belgilanganda packed_at;
 *  - muddat = bo'lim holdining tasks.deadline (stop listida turgan vaqt qo'shilgan), u yo'q bo'lsa
 *    arrived_at + default_sla_hours (bot holdni aynan shunday ochadi);
 *  - o'z vaqtida = packed_at <= muddat.
 * Toza funksiya — tests/test_packing.js.
 */
const H = 3600e3;
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const avg = (xs) => (xs.length ? Math.round((xs.reduce((t, x) => t + x, 0) / xs.length) * 10) / 10 : null);
const tashkentDay = (iso) => new Date(new Date(iso).getTime() + 5 * H).toISOString().slice(0, 10);

/**
 * orders: [{ id, order_number, card_name, arrived_at, packed_at, list_file_name, deadline (tasks.deadline|null), total, done }]
 * scans:  [{ employee_id, name, order_id, manual, scanned_at }] — davrdagilari.
 */
function summarizePacking(orders, scans, range, now = Date.now(), slaHours = 24) {
  const inRange = (iso) => iso && tashkentDay(iso) >= range.from && tashkentDay(iso) <= range.to;
  const live = orders.map((o) => {
    const due = o.deadline || (o.arrived_at && slaHours ? new Date(Date.parse(o.arrived_at) + slaHours * H).toISOString() : null);
    const end = o.packed_at ? Date.parse(o.packed_at) : now;
    return {
      ...o,
      due,
      progress: pct(o.done, o.total),
      hours: o.arrived_at ? Math.round(((end - Date.parse(o.arrived_at)) / H) * 10) / 10 : null,
      overdue: !o.packed_at && !!due && Date.parse(due) < now,
      late: o.packed_at && due ? Date.parse(o.packed_at) > Date.parse(due) : null,
      left_h: !o.packed_at && due ? Math.round(((Date.parse(due) - now) / H) * 10) / 10 : null,
    };
  });
  const open = live.filter((o) => !o.packed_at);
  const packed = live.filter((o) => o.packed_at && inRange(o.packed_at));
  const scored = packed.filter((o) => o.late !== null);

  const people = new Map();
  for (const s of scans) {
    if (!people.has(s.employee_id)) people.set(s.employee_id, { id: s.employee_id, name: s.name, pieces: 0, manual: 0, orders: new Set(), days: new Set() });
    const p = people.get(s.employee_id);
    p.pieces += 1;
    if (s.manual) p.manual += 1;
    p.orders.add(s.order_id);
    p.days.add(tashkentDay(s.scanned_at));
  }
  const daily = new Map();
  const day = (k) => {
    if (!daily.has(k)) daily.set(k, { day: k, pieces: 0, packed: 0 });
    return daily.get(k);
  };
  for (const s of scans) day(tashkentDay(s.scanned_at)).pieces += 1;
  for (const o of packed) day(tashkentDay(o.packed_at)).packed += 1;

  return {
    now: {
      open: open.length,
      overdue: open.filter((o) => o.overdue).length,
      no_list: open.filter((o) => !o.list_file_name).length,
      pieces_left: open.reduce((t, o) => t + Math.max(o.total - o.done, 0), 0),
    },
    totals: {
      packed: packed.length,
      on_time: scored.filter((o) => !o.late).length,
      late: scored.filter((o) => o.late).length,
      on_time_pct: pct(scored.filter((o) => !o.late).length, scored.length),
      avg_hours: avg(packed.filter((o) => o.hours !== null).map((o) => o.hours)),
      pieces: scans.length,
      manual: scans.filter((s) => s.manual).length,
      manual_pct: pct(scans.filter((s) => s.manual).length, scans.length),
    },
    // ish navbati: muddati o'tgan tepada, keyin muddati yaqini; ro'yxati yo'qlari oxirida emas — ular ham kutyapti
    open: open.sort((a, b) => (b.overdue - a.overdue) || ((a.left_h ?? 1e9) - (b.left_h ?? 1e9))),
    packed: packed.sort((a, b) => Date.parse(b.packed_at) - Date.parse(a.packed_at)), // pg Date qaytaradi, satr emas
    people: [...people.values()].map((p) => ({ id: p.id, name: p.name, pieces: p.pieces, manual: p.manual, orders: p.orders.size, days: p.days.size,
      per_day: Math.round((p.pieces / p.days.size) * 10) / 10 })).sort((a, b) => b.pieces - a.pieces),
    daily: [...daily.values()].sort((a, b) => a.day.localeCompare(b.day)),
  };
}

module.exports = { summarizePacking };
