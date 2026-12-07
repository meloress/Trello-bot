// node tests/test_checklist.js — summarizeChecklist: Checklist botining o'z statistikasi bilan bir xil ta'riflar.
const assert = require('assert');
const { summarizeChecklist } = require('../src/checklist');

const range = { from: '2026-12-01', to: '2026-12-03' };
const at = (day, hm) => `${day}T${hm}:00+05:00`;
const D = (employee_id, day, asked, answered, o = {}) => ({
  employee_id, day, asked, answered, delivered_at: at(day, '19:00'), blocked_at: null, closed_at: at(day, '21:00'),
  penalty: (asked - answered) * 0.2, cancelled: false, ...o,
});
const employees = [
  { id: 1, full_name: 'Ali', role: 'worker', trello_employee_id: 101, has_telegram: true, started: true },
  { id: 2, full_name: 'Vali', role: 'worker', trello_employee_id: null, has_telegram: true, started: true },
  { id: 3, full_name: 'Gani', role: 'seller', trello_employee_id: 103, has_telegram: false, started: false },
];
const days = [
  D(1, '2026-12-01', 2, 2),
  D(1, '2026-12-02', 2, 1, { id: 77 }),
  D(1, '2026-12-03', 2, 0, { cancelled: true }),         // jarima bekor qilingan
  D(2, '2026-12-01', 2, 0, { delivered_at: null, blocked_at: at('2026-12-01', '19:00') }), // bloklagan — hisobga kiradi
  D(2, '2026-12-02', 2, 2),
  D(3, '2026-12-02', 1, 0, { delivered_at: null }),        // yetib bormagan — hisobga kirmaydi
  D(1, '2026-11-30', 2, 0),                                // davrdan tashqari
  D(2, '2026-12-03', 2, 0, { closed_at: null }),           // hali yopilmagan
];
const questions = [
  { id: 10, employee_id: 1, text: 'Bugun nechta kroy?', day: '2026-11-01', until_day: null, points: 0.5, is_active: true },
  { id: 11, employee_id: 1, text: 'Stanok tozami?', day: '2026-11-01', until_day: '2026-12-02', points: null, is_active: true },
  { id: 14, employee_id: 1, text: "O'chirilgan savol", day: '2026-11-01', until_day: null, points: 0.2, is_active: false }, // hech yuborilmaydi
  { id: 12, employee_id: 3, text: 'Mijozga qo\'ng\'iroq?', day: '2026-12-01', until_day: null, points: 0.2, is_active: true },
  { id: 13, employee_id: 2, text: 'Plita qoldig\'i?', day: '2026-12-01', until_day: null, points: 0.2, is_active: true },
];
const answers = [
  { employee_id: 1, question_id: 10, day: '2026-12-01', answered_at: at('2026-12-01', '19:10') },
  { employee_id: 1, question_id: 11, day: '2026-12-01', answered_at: at('2026-12-01', '19:12') },
  { employee_id: 1, question_id: 10, day: '2026-12-02', answered_at: at('2026-12-02', '22:30') }, // kech javob
  { employee_id: 2, question_id: 13, day: '2026-12-02', answered_at: at('2026-12-02', '20:00') },
];
const s = summarizeChecklist({ employees, days, questions, answers }, range);

assert.deepStrictEqual(
  [s.totals.people, s.totals.days, s.totals.asked, s.totals.answered, s.totals.pct, s.totals.full_days, s.totals.zero_days, s.totals.penalty, s.totals.cancelled, s.totals.undelivered, s.totals.late_answers],
  [2, 5, 10, 5, 50, 2, 2, 0.6, 1, 1, 1]);
const ali = s.people.find((p) => p.name === 'Ali');
assert.deepStrictEqual([ali.days, ali.pct, ali.full_days, ali.missed_days, ali.zero_days, ali.penalty, ali.cancelled, ali.late_answers, ali.employee_id],
  [3, 50, 1, 2, 1, 0.2, 1, 1, 101]);
// day_id/penalty/cancelled — panelda shu kunning jarimasini bekor qilish tugmasi uchun
assert.deepStrictEqual(ali.cells['2026-12-02'], { state: 'partial', asked: 2, answered: 1, closed_at: at('2026-12-02', '21:00'), day_id: 77, penalty: 0.2, cancelled: false });
const vali = s.people.find((p) => p.name === 'Vali');
assert.deepStrictEqual([vali.days, vali.blocked_days, vali.pct, vali.cells['2026-12-01'].state, vali.cells['2026-12-03'].state], [2, 1, 50, 'blocked', 'open']);
const gani = s.people.find((p) => p.name === 'Gani');
assert.deepStrictEqual([gani.days, gani.undelivered_days, gani.pct], [0, 1, null]);
assert.deepStrictEqual(s.daily.map((d) => [d.day, d.people, d.full_people, d.pct]), [['2026-12-01', 2, 1, 50], ['2026-12-02', 2, 1, 75], ['2026-12-03', 1, 0, 0]]);
assert.deepStrictEqual(s.last, { day: '2026-12-03', rows: [{ id: 1, name: 'Ali', asked: 2, answered: 0, state: 'none', penalty: 0 }] });
// savol kesimi: 10 — Ali'ning 3 hisobli kunida yuborilgan, 2 tasiga javob; 11 — 01, 02 da (until 02.12), 1 javob; 12 — Gani'ga hech yetmagan;
// 14 — o'chirilgan (is_active=false): ro'yxatda yo'q
const q = Object.fromEntries(s.questions.map((x) => [x.id, [x.sent, x.answered, x.pct, x.active]]));
assert.deepStrictEqual(q, { 10: [3, 2, 66.7, true], 11: [2, 1, 50, false], 12: [0, 0, null, true], 13: [2, 1, 50, true] });
assert.deepStrictEqual(s.not_started, [{ id: 3, name: 'Gani' }]);
assert.deepStrictEqual(s.not_linked, [{ id: 2, name: 'Vali' }]);
console.log('test_checklist: OK');
