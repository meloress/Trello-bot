// node tests/test_claims.js — summarizeClaims: navbat, aybdorlar, montajchilar, takror da'volar.
const assert = require('assert');
const { summarizeClaims, summarizeRatings } = require('../src/claims');

const NOW = Date.parse('2026-12-06T07:00:00Z');
const h = (n) => new Date(NOW + n * 3600e3).toISOString();
const range = { from: '2026-12-01', to: '2026-12-06' };
const C = (o) => ({ installer_id: 1, installer: 'Mirodil', reviewer: null, culprit_id: null, culprit: null, culprit_department: null,
  task_status: null, late: false, closed_at: null, status: 'new', kind: 'miss', ...o });

const s = summarizeClaims([
  C({ id: 1, order_number: '2690', created_at: h(-5) }),                                            // kutmoqda 5 soat
  C({ id: 2, order_number: '2690', kind: 'broken', created_at: h(-30), late: null }),               // kutmoqda 30 soat, dostavka noma'lum
  C({ id: 3, order_number: '2681', status: 'assigned', created_at: h(-50), closed_at: h(-46), culprit_id: 9, culprit: 'Abdulloh',
    culprit_department: 'Kroychi', task_status: 'accepted' }),
  C({ id: 4, order_number: '2682', status: 'assigned', kind: 'wrong', created_at: h(-60), closed_at: h(-58), culprit_id: 9, culprit: 'Abdulloh',
    culprit_department: 'Kroychi', task_status: 'done', installer_id: 2, installer: 'Odil' }),
  C({ id: 5, order_number: '2683', status: 'rejected', created_at: h(-40), closed_at: h(-34), late: true, installer_id: 2, installer: 'Odil' }),
  C({ id: 6, order_number: '2600', status: 'assigned', created_at: h(-400), closed_at: h(-390), culprit_id: 8, culprit: 'Avaz' }), // davrdan oldin
], range, NOW);

assert.deepStrictEqual(s.now, { pending: 2, oldest_h: 30 });
assert.deepStrictEqual(s.pending.map((c) => c.id), [2, 1]);
assert.deepStrictEqual(s.totals, { claims: 5, orders: 4, late: 1, unknown_delivery: 1, assigned: 2, rejected: 1, assigned_pct: 66.7, avg_review_h: 4 });
assert.deepStrictEqual(s.kinds, [{ kind: 'miss', claims: 3 }, { kind: 'broken', claims: 1 }, { kind: 'wrong', claims: 1 }, { kind: 'other', claims: 0 }]);
assert.deepStrictEqual(s.culprits, [{ id: 9, name: 'Abdulloh', claims: 2, kinds: { miss: 1, wrong: 1 }, department: 'Kroychi', open_tasks: 1, orders: 2 }]);
const odil = s.installers.find((x) => x.name === 'Odil');
assert.deepStrictEqual([odil.claims, odil.late, odil.rejected, odil.assigned, odil.pending], [2, 1, 1, 1, 0]);
assert.deepStrictEqual(s.repeat_orders, [{ order: '2690', claims: 2, kinds: ['miss', 'broken'] }]);

// Brigadir bahosi: davr — ustanovka tugagan kun; javobsiz va yuborilmaganlar alohida; % — javob berganlardan
const R = (o) => ({ brigadier_id: 21, brigadier: 'Mirodilla', asked_at: h(-1), answer: null, ...o });
const r = summarizeRatings([
  R({ id: 1, order_number: '2645', finished_at: h(-10), answer: 'ok' }),
  R({ id: 2, order_number: '2646', finished_at: h(-20), answer: 'defect' }),
  R({ id: 3, order_number: '2647', finished_at: h(-5) }),
  R({ id: 4, order_number: '2648', finished_at: h(-6), brigadier_id: 22, brigadier: 'Olim', answer: 'ok' }),
  R({ id: 5, order_number: '2649', finished_at: h(-7), brigadier_id: 22, brigadier: 'Olim', asked_at: null }),
  R({ id: 6, order_number: '2600', finished_at: h(-400), answer: 'defect' }), // davrdan oldin
], range);
assert.deepStrictEqual(r.totals, { orders: 5, ok: 2, defect: 1, waiting: 2, not_sent: 1, ok_pct: 66.7 });
assert.deepStrictEqual(r.brigadiers, [
  { id: 21, name: 'Mirodilla', orders: 3, ok: 1, defect: 1, waiting: 1 },
  { id: 22, name: 'Olim', orders: 2, ok: 1, defect: 0, waiting: 1 },
]);
assert.deepStrictEqual(r.list.map((x) => x.id), [1, 2, 3, 4, 5]);
assert.strictEqual(summarizeRatings([], range).totals.ok_pct, null);
console.log('test_claims: OK');
