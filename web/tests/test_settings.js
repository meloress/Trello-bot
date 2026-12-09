// node tests/test_settings.js — Sozlamalar sahifasi (src/routes/settings.js): faqat o'zgargan maydon botga ketadi,
// eslatma tahrirlanayotganda ro'yxat boshqa joyda o'zgargan bo'lsa — rad.
const assert = require('assert');
const { changed, sameReminder, plainError, parseSchedule, BOT_SETTING_FIELDS, DEPT_FIELDS } = require('../src/routes/settings');

// Faqat ma'lum va o'zgargan maydonlar; son/matn farqi ("24" va 24) o'zgarish emas
const cur = { name: 'Kroychi', default_sla_hours: 48, trello_label: null, is_hidden: false };
assert.deepStrictEqual(changed(cur, { name: 'Kroychi', default_sla_hours: '48', trello_label: '', is_hidden: false }, DEPT_FIELDS), {});
assert.deepStrictEqual(changed(cur, { name: 'Kroychi 2', default_sla_hours: 72, is_hidden: true, module: 'mebel', id: 5 }, DEPT_FIELDS),
  { name: 'Kroychi 2', default_sla_hours: 72, is_hidden: true }); // module/id o'tkazilmaydi
assert.deepStrictEqual(changed(cur, { default_sla_hours: '' }, DEPT_FIELDS), { default_sla_hours: null }); // rejani olib tashlash
assert.deepStrictEqual(changed(cur, { trello_label: ' muborak ' }, DEPT_FIELDS), { trello_label: ' muborak ' }); // tozalashni bot qiladi
assert.deepStrictEqual(changed({ report_time: '21:30', penalize_all_assignees: true }, { report_time: '21:30', penalize_all_assignees: false, mebel_trello_board_id: 'x' }, BOT_SETTING_FIELDS),
  { penalize_all_assignees: false }); // mebel sozlamasi o'tmaydi
assert(!BOT_SETTING_FIELDS.includes('mebel_trello_board_id') && !BOT_SETTING_FIELDS.includes('reminder_schedule'));
assert(!DEPT_FIELDS.includes('module') && !DEPT_FIELDS.includes('next_department_id'));

// reminder_schedule bazada matn (JSON) yoki tayyor massiv bo'lishi mumkin
const list = [{ time: '10:00', urgency: 'info' }, { time: '17:00', urgency: 'urgent' }];
assert.deepStrictEqual(parseSchedule(JSON.stringify(list)), list);
assert.deepStrictEqual(parseSchedule(list), list);
assert.deepStrictEqual(parseSchedule(null), []);
assert.deepStrictEqual(parseSchedule('buzuq'), []);

// Eslatmani tahrirlash/o'chirish — o'sha joyda hali o'sha vaqt turibdimi (boshqa odam o'zgartirgan bo'lsa — yo'q)
assert.strictEqual(sameReminder(list, 1, '17:00'), true);
assert.strictEqual(sameReminder(list, 1, '10:00'), false);
assert.strictEqual(sameReminder(list, 2, '17:00'), false);
assert.strictEqual(sameReminder(list, -1, '10:00'), false);

// bot texts -> plain words; unknown text passes through
assert.ok(plainError("global jadvalda ochiq yuqori chegara (max bo'sh) qatori qolishi shart — x").startsWith('Umumiy jadvalda'));
assert.strictEqual(plainError("bo'lim bo'sh emas (vazifalar, xodimlar) — avval ularni ko'chiring"), "Bo'limda hali vazifalar, xodimlar bor — avval ularni boshqa bo'limga o'tkazing");
assert.strictEqual(plainError('not_found'), 'Topilmadi');
assert.strictEqual(plainError('Boshqa xato'), 'Boshqa xato');
console.log('test_settings: OK');
