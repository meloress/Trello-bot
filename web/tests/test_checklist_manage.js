// Checklist bot paneldan (2026-12-09): faqat o'zgargan sozlama botga ketadi, nazoratchi diff to'g'ri.
// `node tests/test_checklist_manage.js` — bazasiz (config/db faqat so'rovda ishlatiladi).
const assert = require('assert');
const { settingChanges, listDiff, BOT_ERRORS } = require('../src/routes/checklist');

const cur = { penalty_per_question: 0.2, start_time: '19:00', deadline_time: '21:00', remind_every_min: 30, points: [0.2, 0.5, 1] };
assert.deepStrictEqual(settingChanges(cur, { ...cur }), { body: {}, changes: {} });
assert.deepStrictEqual(settingChanges(cur, { ...cur, start_time: '18:30', points: [0.2, 0.5] }), {
  body: { start_time: '18:30', points: [0.2, 0.5] },
  changes: { start_time: ['19:00', '18:30'], points: [[0.2, 0.5, 1], [0.2, 0.5]] },
});
assert.deepStrictEqual(settingChanges(cur, { leader_ids: [1], start_time: '19:00' }).body, {}); // noma'lum kalit ketmaydi
assert.deepStrictEqual(listDiff([1, 2, 3], [3, 4]), { added: [4], removed: [1, 2] });
assert.deepStrictEqual(listDiff([], []), { added: [], removed: [] });
assert(BOT_ERRORS.window_open && BOT_ERRORS.points_list);
console.log('test_checklist_manage: OK');
