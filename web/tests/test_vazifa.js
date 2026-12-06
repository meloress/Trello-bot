// node tests/test_vazifa.js — summarizeVazifa: botning o'z statistikasi bilan bir xil ta'riflar.
const assert = require('assert');
const { summarizeVazifa } = require('../src/vazifa');

const NOW = Date.parse('2026-12-06T07:00:00Z'); // 12:00 Toshkent
const range = { from: '2026-12-01', to: '2026-12-06' };
const A = (employee_id, name, extra = {}) => ({ employee_id, name, refused_at: null, removed_at: null, ...extra });
const task = (o) => ({
  title: 'x', creator_id: 1, creator: 'Boss', department: null, in_period: true,
  review_since: null, closed_at: null, assignees: [], penalties: [], created_at: '2026-12-02T05:00:00Z', ...o,
});

const s = summarizeVazifa([
  // 1: yopildi, o'z vaqtida
  task({ id: 1, status: 'done', deadline: '2026-12-03T05:00:00Z', closed_at: '2026-12-03T04:00:00Z', assignees: [A(10, 'Ali')] }),
  // 2: yopildi, 5 soat kech (jarima bilan)
  // (ikkinchi ijrochi Gani 2 soat kech, jarimasi bekor qilingan: kechikish sanaladi, ball/summa — yo'q)
  task({ id: 2, status: 'done', deadline: '2026-12-03T05:00:00Z', closed_at: '2026-12-03T10:00:00Z',
    assignees: [A(10, 'Ali'), A(12, 'Gani')], penalties: [{ employee_id: 10, name: 'Ali', ball: -0.25, amount: 5000, hours: 5, cancelled: false },
      { employee_id: 12, name: 'Gani', ball: -0.1, amount: 2000, hours: 2, cancelled: true }] }),
  // 3: ishlayapti, muddati 3 soat oldin o'tgan
  task({ id: 3, status: 'accepted', deadline: '2026-12-06T04:00:00Z', assignees: [A(11, 'Vali')] }),
  // 4: Ali rad etdi, Vali hali qabul qilmagan (muddati bor)
  task({ id: 4, status: 'sent', deadline: '2026-12-08T04:00:00Z', creator_id: 2, creator: 'Seller',
    assignees: [A(10, 'Ali', { refused_at: '2026-12-04T05:00:00Z', removed_at: '2026-12-04T05:00:00Z' }), A(11, 'Vali')] }),
  // 5: tekshiruvda 3 soatdan beri (eslatma chegarasi 2 soat) — muddati o'tgan bo'lsa ham kechikish sanalmaydi
  task({ id: 5, status: 'review', deadline: '2026-12-05T04:00:00Z', review_since: '2026-12-06T04:00:00Z', assignees: [A(11, 'Vali')] }),
  // 6: davrdan oldin berilgan, hali ochiq — "hozir" ga kiradi, "berildi" ga emas
  task({ id: 6, status: 'refused', deadline: '2026-12-09T04:00:00Z', in_period: false, created_at: '2026-11-20T05:00:00Z', assignees: [] }),
  task({ id: 7, status: 'cancelled', deadline: '2026-12-09T04:00:00Z', closed_at: '2026-12-04T05:00:00Z', assignees: [A(10, 'Ali')] }),
], range, NOW, 2);

assert.deepStrictEqual(
  [s.totals.given, s.totals.done, s.totals.on_time, s.totals.late, s.totals.on_time_pct, s.totals.cancelled, s.totals.ball, s.totals.amount],
  [6, 2, 1, 1, 50, 1, -0.25, 5000]);
assert.deepStrictEqual(s.now, { open: 4, overdue: 1, sent: 1, accepted: 1, review: 1, review_stale: 1, refused: 1 });
assert.deepStrictEqual(s.attention.map((t) => [t.id, t.reason]), [[3, 'overdue'], [6, 'refused'], [5, 'review']]);
assert.strictEqual(s.attention[0].overdue_hours, 3);
const ali = s.people.find((p) => p.name === 'Ali');
// Ali: 1,2,7 berildi (4 da rad etdi — berilganga kirmaydi), 1 vaqtida, 1 kech, 1 rad
assert.deepStrictEqual([ali.given, ali.done, ali.on_time, ali.late, ali.late_hours, ali.refused, ali.ball, ali.amount, ali.on_time_pct],
  [3, 2, 1, 1, 5, 1, -0.25, 5000, 50]);
const vali = s.people.find((p) => p.name === 'Vali');
assert.deepStrictEqual([vali.given, vali.open, vali.overdue, vali.refused], [3, 3, 1, 0]);
const gani = s.people.find((p) => p.name === 'Gani');
assert.deepStrictEqual([gani.done, gani.late, gani.late_hours, gani.ball, gani.amount], [1, 1, 2, 0, 0]);
assert.strictEqual(s.tasks.find((t) => t.id === 2).late_hours, 5);
assert.strictEqual(s.people[0].name, 'Ali'); // eng ko'p jarima tepada
const boss = s.creators.find((c) => c.name === 'Boss');
assert.deepStrictEqual([boss.given, boss.open, boss.review, boss.review_stale, boss.oldest_review_h], [5, 3, 1, 1, 3]);
assert.deepStrictEqual(s.daily, [
  { day: '2026-12-02', given: 6, closed: 0 },
  { day: '2026-12-03', given: 0, closed: 2 },
]);
console.log('test_vazifa: OK');
