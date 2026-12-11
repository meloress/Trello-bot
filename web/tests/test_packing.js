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
console.log('test_packing: OK');
