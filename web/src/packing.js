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
function summarizePacking(orders, scans, range, now = Date.now(), slaHours = 24, settings = null) {
  const inRange = (iso) => iso && tashkentDay(iso) >= range.from && tashkentDay(iso) <= range.to;
  const live = orders.map((o) => {
    const due = o.deadline || (o.arrived_at && slaHours ? new Date(Date.parse(o.arrived_at) + slaHours * H).toISOString() : null);
    const end = o.packed_at ? Date.parse(o.packed_at) : now;
    const s = settings && settings[o.kind];
    const z = !o.packed_at && s ? zoneOf(o.arrived_at, s, now) : null;
    return {
      ...o,
      zone: z ? z.zone : null,
      zone_left_h: z ? z.left_h : null,
      estimate: z ? estimate(o, s, z.zone) : null,
      due,
      progress: pct(o.done, o.total),
      hours: o.arrived_at ? Math.round(((end - Date.parse(o.arrived_at)) / H) * 10) / 10 : null,
      stopped: !o.packed_at && o.task_status === 'stopped', // Stop listida: muddat to'xtagan, davom etganda bot suradi
      overdue: !o.packed_at && o.task_status !== 'stopped' && !!due && Date.parse(due) < now,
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

/**
 * Narx oynasi (bot: services/packing_money.time_zone): karta upakovka listiga kirgandan <= fast_hours — bonus,
 * <= slow_hours — standart, keyin — jarima. left_h — shu oyna tugashiga qolgan soat (jarimada null).
 */
function zoneOf(arrivedAt, s, now = Date.now()) {
  if (!arrivedAt) return null;
  const h = (now - Date.parse(arrivedAt)) / H;
  if (h <= s.fast_hours) return { zone: 'bonus', left_h: Math.round((s.fast_hours - h) * 10) / 10 };
  if (h <= s.slow_hours) return { zone: 'standard', left_h: Math.round((s.slow_hours - h) * 10) / 10 };
  return { zone: 'penalty', left_h: null };
}

const RATE = { sized: 'price_sized', block_qr: 'price_block_qr', block_check: 'price_block_check' };

/** Hozir tugatsa taxminan qancha so'm (bot: packing_money.order_amount bilan bir xil, birlik soni bo'lmasa — null). */
function estimate(o, s, zone) {
  const rate = o.kind === 'fasad' ? s.base_price : s[RATE[o.corpus_mode || 'sized']];
  const adj = zone === 'bonus' ? s.fast_bonus : zone === 'penalty' ? -s.slow_penalty : 0;
  const units = s.unit === 'order' ? 1 : s.unit === 'piece' ? o.total : Number(o.area_m2 || 0);
  return units ? Math.max(0, Math.round((rate + adj) * units)) : null;
}

/** Summani ulushga bo'lish — yig'indi aynan total (bot: packing_money.split). weights: {id: dona}. */
function split(total, weights) {
  const ids = Object.keys(weights).filter((k) => weights[k] > 0);
  if (!ids.length) return {};
  const whole = ids.reduce((t, k) => t + weights[k], 0);
  const raw = Object.fromEntries(ids.map((k) => [k, (total * weights[k]) / whole]));
  const out = Object.fromEntries(ids.map((k) => [k, Math.trunc(raw[k])]));
  let rest = total - ids.reduce((t, k) => t + out[k], 0);
  const order = [...ids].sort((a, b) => Math.abs(raw[b] - out[b]) - Math.abs(raw[a] - out[a]));
  for (const k of order) {
    if (!rest) break;
    out[k] += Math.sign(rest);
    rest -= Math.sign(rest);
  }
  return out;
}

/**
 * Oylik hisobot: records — shu oyda qadoqlanganlar (packing_records), ratings — shu oyda qo'yilgan baholar,
 * har biri o'z zakazidagi ulushlar bilan ({..., shares: [{employee_id, name, pieces}]}). Baho pul — baho oyida,
 * asl zakaz va qadoqlangan sanasi bilan (TZ §6).
 */
function summarizeReport(records, ratings) {
  const people = new Map();
  const person = (id, name) => {
    if (!people.has(id)) people.set(id, { employee_id: id, name, orders: 0, packing: 0, time: 0, rating: 0, bonus: 0, penalty: 0 });
    return people.get(id);
  };
  for (const r of records) {
    const p = person(r.employee_id, r.name);
    p.orders += 1;
    p.packing += r.amount;
    p.time += r.time_amount;
  }
  const rated = [];
  for (const r of ratings) {
    const shares = r.shares || [];
    const weights = Object.fromEntries(shares.map((x) => [x.employee_id, x.pieces || 0]));
    const parts = split(r.amount, Object.values(weights).some((w) => w > 0) ? weights : Object.fromEntries(shares.map((x) => [x.employee_id, 1])));
    for (const x of shares) {
      const amount = parts[x.employee_id] || 0;
      const p = person(x.employee_id, x.name);
      p.rating += amount;
      if (amount > 0) p.bonus += amount;
      if (amount < 0) p.penalty += amount;
      rated.push({ ...r, employee_id: x.employee_id, name: x.name, share_amount: amount });
    }
  }
  const list = [...people.values()].map((p) => ({ ...p, total: p.packing + p.rating })).sort((a, b) => b.total - a.total);
  return { people: list, ratings: rated, total: list.reduce((t, p) => t + p.total, 0) };
}

const INT_FIELDS = ['base_price', 'price_sized', 'price_block_qr', 'price_block_check', 'fast_hours', 'slow_hours',
  'fast_bonus', 'slow_penalty', 'rating_bonus', 'rating_bad'];

/** Sozlamani tekshirish: faqat o'zgargan maydonlar; xato bo'lsa {error}. */
function settingsChanges(body, current) {
  const changes = {};
  for (const f of INT_FIELDS) {
    if (body[f] === undefined) continue;
    const v = Number(body[f]);
    if (!Number.isInteger(v) || v < 0 || v > 10000000) return { error: 'Summa va soat — 0 yoki musbat butun son' };
    if (v !== current[f]) changes[f] = v;
  }
  const fast = changes.fast_hours ?? current.fast_hours;
  const slow = changes.slow_hours ?? current.slow_hours;
  if (!(fast >= 1 && slow > fast && slow <= 8760)) return { error: "Bonus soati 1 dan katta, jarima soati undan katta bo'lsin" };
  if (body.unit !== undefined) {
    if (!['m2', 'order', 'piece'].includes(body.unit)) return { error: "Birlik — m², zakaz yoki dona" };
    if (body.unit !== current.unit) changes.unit = body.unit;
  }
  if (body.done_list !== undefined) {
    const v = String(body.done_list || '').trim().toLowerCase().slice(0, 120) || null;
    if (v !== current.done_list) changes.done_list = v;
  }
  if (body.checklist !== undefined) {
    if (!Array.isArray(body.checklist)) return { error: "Sifat nazorati — qatorlar ro'yxati" };
    const lines = body.checklist.map((x) => String(x || '').trim().slice(0, 200)).filter(Boolean).slice(0, 20);
    if (JSON.stringify(lines) !== JSON.stringify(current.checklist || [])) changes.checklist = lines;
  }
  return { changes };
}

module.exports = { summarizePacking, zoneOf, estimate, split, summarizeReport, settingsChanges };
