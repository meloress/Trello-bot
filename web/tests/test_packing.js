// node tests/test_packing.js — summarizePacking: muddat, o'z vaqtida, kim qancha belgiladi.
const assert = require('assert');
const { summarizePacking } = require('../src/packing');

const NOW = Date.parse('2026-12-06T07:00:00Z');
const h = (n) => new Date(NOW + n * 3600e3).toISOString();
const range = { from: '2026-12-01', to: '2026-12-06' };
const O = (o) => ({ card_name: null, list_file_name: 'AA.xlsx', deadline: null, packed_at: null, total: 10, done: 0, ...o });

const s = summarizePacking([
  O({ id: 1, order_number: '2690', arrived_at: h(-30), done: 6 }),                         // muddat arrived+24 -> 6 soat o'tgan
  O({ id: 2, order_number: '2691', arrived_at: h(-30), deadline: h(10), done: 2 }),       // stopda turgan: hold muddati suriladi -> 10 soat bor
  O({ id: 3, order_number: '2692', arrived_at: h(-2), list_file_name: null, total: 0 }),  // ro'yxat hali kelmagan
  O({ id: 4, order_number: '2680', arrived_at: h(-50), packed_at: h(-30), done: 10 }),    // 20 soatda, o'z vaqtida
  O({ id: 5, order_number: '2681', arrived_at: h(-80), packed_at: h(-40), done: 10 }),    // 40 soatda, kech
  O({ id: 6, order_number: '2600', arrived_at: h(-400), packed_at: h(-300), done: 10 }),  // davrdan oldin
], [
  { employee_id: 7, name: 'Rinat', order_id: 4, manual: false, scanned_at: h(-31) },
  { employee_id: 7, name: 'Rinat', order_id: 4, manual: true, scanned_at: h(-31) },
  { employee_id: 7, name: 'Rinat', order_id: 1, manual: false, scanned_at: h(-1) },
  { employee_id: 8, name: 'Adham', order_id: 5, manual: false, scanned_at: h(-41) },
], range, NOW, 24);

assert.deepStrictEqual(s.now, { open: 3, overdue: 1, no_list: 1, pieces_left: 12 });
assert.deepStrictEqual(s.open.map((o) => [o.id, o.overdue, o.left_h]), [[1, true, -6], [2, false, 10], [3, false, 22]]);
assert.strictEqual(s.open[0].progress, 60);
assert.deepStrictEqual([s.totals.packed, s.totals.on_time, s.totals.late, s.totals.on_time_pct, s.totals.avg_hours], [2, 1, 1, 50, 30]);
assert.deepStrictEqual([s.totals.pieces, s.totals.manual, s.totals.manual_pct], [4, 1, 25]);
assert.deepStrictEqual(s.people.map((p) => [p.name, p.pieces, p.manual, p.orders, p.days]), [['Rinat', 3, 1, 2, 2], ['Adham', 1, 0, 1, 1]]);
assert.deepStrictEqual(s.daily, [
  { day: '2026-12-04', pieces: 1, packed: 1 },
  { day: '2026-12-05', pieces: 2, packed: 1 },
  { day: '2026-12-06', pieces: 1, packed: 0 },
]);
// Prod'da node-pg timestamptz'ni Date qilib beradi (satr emas) — 2 ta qadoqlangan zakaz bilan yiqilmasin
const asDate = summarizePacking([
  O({ id: 4, order_number: '2680', arrived_at: new Date(h(-50)), packed_at: new Date(h(-30)), done: 10 }),
  O({ id: 5, order_number: '2681', arrived_at: new Date(h(-80)), packed_at: new Date(h(-40)), done: 10 }),
], [], range, NOW, 24);
assert.deepStrictEqual(asDate.packed.map((o) => o.id), [4, 5]);

// Stop listida turgan zakaz: muddati o'tgan bo'lsa ham kechikkan emas — davom etganda bot muddatni suradi
const paused = summarizePacking([O({ id: 1, order_number: '2690', arrived_at: h(-30), deadline: h(-2), task_status: 'stopped' })], [], range, NOW, 24);
assert.deepStrictEqual([paused.now.overdue, paused.open[0].overdue, paused.open[0].stopped], [0, false, true]);

// --- Upakovka puli (TZ 2026-12-12): bot packing_money bilan bir xil qoida ---
const { zoneOf, estimate, split, summarizeReport, settingsChanges } = require('../src/packing');
const S = { unit: 'm2', base_price: 1500, price_sized: 1000, price_block_qr: 1400, price_block_check: 1400,
  fast_hours: 24, slow_hours: 72, fast_bonus: 500, slow_penalty: 500, rating_bonus: 500, rating_bad: 500, checklist: [], done_list: 'korpus sklad' };
assert.deepStrictEqual(zoneOf(h(-20), S, NOW), { zone: 'bonus', left_h: 4 });
assert.deepStrictEqual(zoneOf(h(-48), S, NOW), { zone: 'standard', left_h: 24 });
assert.deepStrictEqual(zoneOf(h(-80), S, NOW), { zone: 'penalty', left_h: null });
assert.strictEqual(zoneOf(null, S, NOW), null);
assert.strictEqual(zoneOf(h(-24), S, NOW).zone, 'bonus'); // aynan 24 soat — hali bonus (bot: <=)
assert.strictEqual(zoneOf(h(-72), S, NOW).zone, 'standard');
assert.strictEqual(estimate({ kind: 'fasad', area_m2: 10, total: 4 }, S, 'bonus'), 20000);
assert.strictEqual(estimate({ kind: 'fasad', area_m2: 10, total: 4 }, S, 'standard'), 15000);
assert.strictEqual(estimate({ kind: 'fasad', area_m2: 10, total: 4 }, S, 'penalty'), 10000);
assert.strictEqual(estimate({ kind: 'korpus', corpus_mode: 'block_qr', area_m2: 2.5, total: 9 }, S, 'standard'), 3500);
assert.strictEqual(estimate({ kind: 'korpus', corpus_mode: null, area_m2: 0, total: 0 }, S, 'standard'), null);
assert.strictEqual(estimate({ kind: 'fasad', area_m2: 0, total: 4 }, { ...S, unit: 'piece' }, 'standard'), 6000);
// navbatdagi zakazga narx oynasi qo'shiladi
const zs = summarizePacking([O({ id: 1, kind: 'fasad', order_number: '2690', arrived_at: h(-20), area_m2: 10 })], [], range, NOW, 24, { fasad: S });
assert.deepStrictEqual([zs.open[0].zone, zs.open[0].zone_left_h, zs.open[0].estimate], ['bonus', 4, 20000]);
// ulush: yig'indi aynan saqlanadi
assert.deepStrictEqual(split(1000, { 1: 1, 2: 1, 3: 1 }), { 1: 334, 2: 333, 3: 333 });
assert.deepStrictEqual(split(-500, { 1: 2, 2: 1 }), { 1: -333, 2: -167 });
assert.deepStrictEqual(split(500, { 1: 0 }), {});
// noyabrda o'ralgan, yanvarda baholangan: baho yanvar hisobotida, asl zakaz bilan
const rep = summarizeReport(
  [{ employee_id: 7, name: 'Rinat', amount: 20000, time_amount: 5000 }, { employee_id: 8, name: 'Adham', amount: 9000, time_amount: 0 }],
  [{ order_id: 3, order_number: '2600', packed_at: '2026-11-20T10:00:00Z', rated_at: '2027-01-05T09:00:00Z', rating: 'bad', amount: -500,
     shares: [{ employee_id: 7, name: 'Rinat', pieces: 3 }, { employee_id: 9, name: 'Ali', pieces: 1 }] }]);
assert.deepStrictEqual(rep.people.map((p) => [p.name, p.packing, p.rating, p.total]), [['Rinat', 20000, -375, 19625], ['Adham', 9000, 0, 9000], ['Ali', 0, -125, -125]]);
assert.strictEqual(rep.total, 28500);
assert.deepStrictEqual(rep.ratings.map((r) => [r.name, r.share_amount, r.order_number, r.packed_at]),
  [['Rinat', -375, '2600', '2026-11-20T10:00:00Z'], ['Ali', -125, '2600', '2026-11-20T10:00:00Z']]);
// sozlama: faqat o'zgargani, noto'g'risi rad
assert.deepStrictEqual(settingsChanges({ base_price: '1500', fast_bonus: 700, checklist: ['  A ', '', 'B'] }, S).changes, { fast_bonus: 700, checklist: ['A', 'B'] });
assert.ok(settingsChanges({ base_price: -1 }, S).error);
assert.ok(settingsChanges({ fast_hours: 80 }, S).error); // bonus soati jarima soatidan katta bo'lmaydi
assert.ok(settingsChanges({ unit: 'kg' }, S).error);
assert.deepStrictEqual(settingsChanges({ unit: 'order', done_list: ' Korpus Sklad ' }, S).changes, { unit: 'order' });
console.log('test_packing: OK');
