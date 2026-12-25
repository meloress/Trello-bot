// node tests/test_orders.js — order_topics.view -> Umumiy holat zakazlar bo'limi.
const assert = require('assert');
const { summarizeOrders, personStages, stagePeople } = require('../src/orders');

const T = (d, h = 9) => new Date(Date.UTC(2026, 11, d, h - 5)).toISOString(); // Toshkent 2026-12-d h:00
const stage = (key, real_s, real_e, plan_e, late_days, done = !!real_e) => ({ key, real_s, real_e, plan_s: real_s, plan_e, late_days, done });
const base = (o) => ({
  title: 'x', seller: 'Jasur', routes: ['SHPON'], stopped: false, finished: false, closed: null, late_days: null,
  start: T(1), where: 'Hozir: ...', at: T(6, 9), stop_hours: 0, ...o,
});
const NOW = new Date(T(6, 12));
const range = { from: '2026-12-01', to: '2026-12-06' };

const views = [
  // muddati o'tgan (topshirish 04.12), sehda
  base({ number: '1', current: 'SEH', deadline: T(4), stages: [stage('KONTROL', T(1), T(2), T(2), 0), stage('SEH', T(2), null, T(10), null)] }),
  // hozirgi bosqich rejadan chiqqan (kroy rejasi 03.12), topshirishga hali vaqt bor
  base({ number: '2', current: 'KROY', deadline: T(30), stages: [stage('KONTROL', T(1), T(2), T(3), -1), stage('KROY', T(2), null, T(3), null)] }),
  // stopda, rejada
  base({ number: '3', current: 'RASPIL', deadline: T(12), stopped: true, stages: [stage('RASPIL', T(5), null, T(8), null)] }),
  // kontrolda, muddat yozilmagan
  base({ number: '4', current: 'KONTROL', deadline: null, stages: [stage('KONTROL', T(6), null, T(7), null)] }),
  // davrda topshirildi: 2 kun kech
  base({ number: '5', current: null, finished: true, closed: T(5), late_days: 2, deadline: T(3),
         stages: [stage('KONTROL', T(1), T(3), T(2), 1)] }),
];
const s = summarizeOrders(views, range, NOW);
assert.strictEqual(s.total, 5);
assert.strictEqual(s.open, 4);
assert.deepStrictEqual(s.states, { late: 2, stopped: 1, kontrol: 1, ontime: 0 });
assert.strictEqual(s.no_deadline, 1);
assert.deepStrictEqual(s.overdue.map((o) => [o.number, o.left]), [['1', -2]]);
// 3-zakaz 12.12 — 6 kun qoldi: 7 kunlik oynaga kiradi; 2-zakaz 30.12 — kirmaydi
assert.deepStrictEqual(s.due_soon.map((o) => [o.number, o.left]), [['3', 6]]);
assert.deepStrictEqual(s.behind.map((o) => [o.number, o.stage_late]), [['2', 3]]);
// zakaz oynasidagi bosqich ham shu bugungi sonni aytadi (tepada 3 kun, pastda boshqa son bo'lmasin)
assert.strictEqual(s.behind[0].stages.find((x) => x.key === 'KROY').late_days, 3);
// bosqichlar (2026-12-09): GIPLAB kroy ichida, o'rnida Raspil
assert.deepStrictEqual(s.pipeline.map((p) => p.key), ['KONTROL', 'KROY', 'RASPIL', 'SEH', 'UST']);
assert.strictEqual(s.pipeline.find((p) => p.key === 'RASPIL').now, 1);
const kon = s.pipeline.find((p) => p.key === 'KONTROL');
// davrda Kontrolni tugatganlar: 1 (0 kun), 2 (-1), 5 (+1) -> 2/3 o'z vaqtida
assert.deepStrictEqual([kon.now, kon.done, kon.on_time_pct, kon.avg_late_days], [1, 3, 66.7, 1]);
const kroy = s.pipeline.find((p) => p.key === 'KROY');
assert.deepStrictEqual([kroy.now, kroy.now_late], [1, 1]);
const { list: deliveredList, ...deliveredTotals } = s.delivered;
assert.deepStrictEqual(deliveredTotals, { count: 1, on_time: 0, late: 1, on_time_pct: 0, avg_late_days: 2, avg_lead_days: 4 });
assert.deepStrictEqual(deliveredList.map((o) => [o.number, o.finished, o.late_days, o.lead_days]), [['5', true, 2, 4]]);
// Kontrol rejasi: 1-zakaz 1 kun, 2-zakaz 2 kun, 5-zakaz 1 kun -> o'rtacha 1,3; baholangan 3, kech 1
assert.deepStrictEqual([kon.avg_plan_days, kon.scored, kon.late], [1.3, 3, 1]);
assert.strictEqual(s.updated_at, T(6, 9));
// hamma ochiq zakaz — topshirishga eng oz qolgani tepada, muddatsizi oxirida
assert.deepStrictEqual(s.list.map((o) => o.number), ['1', '3', '2', '4']);

// xodimlar kesimi: bosqichdagi "Kim" bo'yicha
const who = (st, name) => ({ ...st, who: name });
const pv = [
  base({ number: '7', current: 'KROY', deadline: T(30), stages: [
    who(stage('KONTROL', T(1), T(3), T(2), 1), 'Ahrorov  Avaz'),        // davrda, 1 kun kech
    who(stage('KROY', T(3), null, T(4), null), 'Abdulloh Qosimov') ] }), // hozir, rejadan 2 kun kech (06.12)
  base({ number: '8', current: 'SEH', deadline: T(30), stages: [
    who(stage('KONTROL', T(2), T(3), T(3), 0), 'ahrorov avaz'),          // davrda, o'z vaqtida
    who(stage('KROY', T(1), T(1), T(1), 5), 'Abdulloh Qosimov', true) ] }),
  base({ number: '9', current: 'KROY', deadline: T(30), stages: [
    who(stage('KONTROL', T(1, 8), '2026-11-20T04:00:00.000Z', T(2), 3), 'Ahrorov Avaz') ] }), // davrdan tashqari
];
const ps = personStages(pv, range, NOW);
const avaz = ps.get('ahrorov avaz');
assert.deepStrictEqual([avaz.done, avaz.late, avaz.on_time_pct, avaz.avg_late_days, avaz.now], [2, 1, 50, 1, 0]);
const ab = ps.get('abdulloh qosimov');
// 8-zakaz KROY tugagan (01.12, +5) — davrda; 7-zakaz KROY hozirgi, bugun rejadan 2 kun o'tgan
assert.deepStrictEqual([ab.done, ab.late, ab.now, ab.now_late], [1, 1, 1, 1]);
assert.deepStrictEqual(ab.items.map((i) => [i.number, i.current, i.late_days]), [['7', true, 2], ['8', false, 5]]);

// bosqich kesimi: ism yozilishi farq qilsa ham bitta odam
const sp = stagePeople(pv, range, NOW);
assert.deepStrictEqual(sp.KONTROL, [{ name: 'Ahrorov Avaz', done: 2, late: 1, now: 0, now_late: 0 }]);
assert.deepStrictEqual(sp.KROY, [{ name: 'Abdulloh Qosimov', done: 1, late: 1, now: 1, now_late: 1 }]);
console.log('test_orders: OK');
