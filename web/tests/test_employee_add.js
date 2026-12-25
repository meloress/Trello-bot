// node tests/test_employee_add.js — xodim qo'shish: forma tekshiruvi va brigada rejasi (botning sync_brigade_links).
const assert = require('assert');
const { validate, planBrigade, normalizePhone } = require('../src/routes/employees');

const deps = [{ id: 5, name: 'Kroychi' }, { id: 7, name: 'Raspil Muborak' }];
const ok = (o) => validate({ full_name: 'Karimov  Aziz', phone_number: '+998 90 123-45-67', role: 'worker', department_id: 5, ...o }, deps);

assert.deepStrictEqual(ok().value, { fullName: 'Karimov Aziz', phone: '+998901234567', role: 'worker', departmentId: 5, brigadeId: null, trello: '', titleId: null });
assert.strictEqual(ok({ phone_number: '' }).field, 'phone_number');            // botda telefon majburiy — xodim shu raqam bilan kiradi
assert.strictEqual(ok({ phone_number: '12345' }).field, 'phone_number');       // 9 raqamdan kam — ro'yxatdan o'tishda tanib bo'lmaydi
// bazadagi hamma raqam bir xil ko'rinishda: +998XXXXXXXXX (qanday yozilsa ham)
for (const p of ['901234567', '998901234567', '+998 (90) 123 45 67', '8 90 123-45-67']) assert.strictEqual(ok({ phone_number: p }).value.phone, '+998901234567', p);
assert.strictEqual(ok({ phone_number: '+7 916 123 45 67' }).value.phone, '+79161234567'); // chet el raqami tegilmaydi
assert.strictEqual(ok({ department_id: '' }).error, undefined);                // ishchi bo'limsiz mumkin (ofis, haydovchi)
assert.strictEqual(ok({ role: 'brigadier', department_id: '' }).field, 'department_id'); // brigada bo'limsiz tuzilmaydi
assert.strictEqual(ok({ department_id: 99 }).field, 'department_id');
assert.strictEqual(ok({ role: 'seller', department_id: '' }).error, undefined); // sotuvchi bo'limsiz bo'lishi mumkin
assert.strictEqual(ok({ role: 'boss' }).field, 'role');
assert.strictEqual(ok({ role: 'brigadier', brigade_id: 3 }).value.brigadeId, null); // brigadir brigadani tanlamaydi — o'zi yaratiladi
assert.strictEqual(ok({ trello_username: '@abdulloh77' }).value.trello, 'abdulloh77');
assert.strictEqual(ok({ full_name: 'A'.repeat(151) }).field, 'full_name'); // bazadagi ustun 150 belgi — 500 emas, tushunarli xato

assert.strictEqual(normalizePhone('+998 (90) 123-45-67'), '901234567');
assert.strictEqual(normalizePhone('901234567'), normalizePhone('998901234567'));

const v = { role: 'brigadier', departmentId: 5, brigadeId: null, fullName: 'Karimov Aziz' };
const dep = deps[0];
assert.deepStrictEqual(planBrigade(v, dep, []), { brigade: { create: 'Kroychi — Karimov Aziz' }, linkWorkers: true });
assert.deepStrictEqual(planBrigade(v, dep, [{ id: 1, brigadier_id: 9 }, { id: 2, brigadier_id: null }]), { brigade: { adopt: 2 }, linkWorkers: true });
const w = { ...v, role: 'worker' };
assert.deepStrictEqual(planBrigade(w, dep, [{ id: 1, brigadier_id: 9 }]).brigade, { id: 1 });          // yagona brigada — o'zi ulanadi
assert.strictEqual(planBrigade(w, dep, [{ id: 1 }, { id: 2 }]).brigade, null);                        // ikkita — noaniq, tegilmaydi
assert.deepStrictEqual(planBrigade({ ...w, brigadeId: 2 }, dep, [{ id: 1 }, { id: 2 }]).brigade, { id: 2 });
assert.strictEqual(planBrigade({ ...v, role: 'seller' }, dep, [{ id: 1 }]).brigade, null);
console.log('test_employee_add: OK');

// Tahrirlash: botga faqat o'zgargan maydonlar boradi
const { editFields } = require('../src/routes/employees');
const cur = { full_name: 'Karimov Aziz', phone_number: '+998 90 123 45 67', role: 'worker', department_id: 5, brigade_id: 1, trello_username: 'Aziz77' };
const same = ok({ trello_username: 'aziz77' }).value;
assert.deepStrictEqual(editFields(cur, same), {});                                            // format/registr farqi — o'zgarish emas
assert.deepStrictEqual(editFields(cur, { ...same, departmentId: 7 }), { department_id: 7 });   // brigada berilmaydi — bot qayta bog'laydi
assert.deepStrictEqual(editFields(cur, { ...same, brigadeId: 2 }), { brigade_id: 2 });
assert.deepStrictEqual(editFields(cur, { ...same, trello: '', titleId: null }), { trello_username: null });  // Trello'dan uzish
assert.deepStrictEqual(editFields(cur, { ...same, phone: '+998901234568', role: 'brigadier' }), { phone_number: '+998901234568', role: 'brigadier' });
assert.strictEqual(ok({ full_name: 'Jasur' }).error, undefined);                             // botda ikki so'z qoidasi yo'q
// Jurnal: eski -> yangi, bo'lim/brigada nomi bilan
const { changeLog } = require('../src/routes/employees');
const logDeps = [{ id: 5, name: 'Kroychi', brigades: [{ id: 1, name: 'Kroychi — Aziz' }] }, { id: 7, name: 'Sklat', brigades: [{ id: 2, name: 'Sklat — Vali' }] }];
assert.deepStrictEqual(changeLog({ ...cur, department: 'Kroychi' }, { department_id: 7, brigade_id: 2, phone_number: '+998911112233' }, logDeps),
  { department: ['Kroychi', 'Sklat'], brigade: ['Kroychi — Aziz', 'Sklat — Vali'], phone_number: ['+998 90 123 45 67', '+998911112233'] });
assert.deepStrictEqual(changeLog({ ...cur, department: null, department_id: null }, { department_id: 99 }, logDeps), { department: [null, null] });
assert.deepStrictEqual(changeLog(cur, { trello_username: null }, logDeps), { trello_username: ['Aziz77', null] });
console.log('test_employee_add (tahrirlash): OK');
