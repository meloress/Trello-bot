// Lavozimlar (2026-12-09): nom tekshiruvi va lavozim–rol mosligi. `node tests/test_titles.js` — bazasiz.
const assert = require('assert');
const { checkTitle, titleError } = require('../src/titles');
const { validate } = require('../src/routes/employees');

const titles = [{ id: 1, name: 'Haydovchi', role: 'worker' }, { id: 2, name: 'Bosh hisobchi', role: 'observer' }];
assert.deepStrictEqual(checkTitle({ name: '  Omborchi   katta ', role: 'worker' }, titles), { value: { name: 'Omborchi katta', role: 'worker' } });
assert.strictEqual(checkTitle({ name: 'haydovchi', role: 'worker' }, titles).field, 'name'); // registrsiz dublikat
assert.strictEqual(checkTitle({ name: 'Ishchi', role: 'worker' }, titles).field, 'name'); // rol nomi bilan bir xil
assert.strictEqual(checkTitle({ name: 'A', role: 'worker' }, titles).field, 'name');
assert.strictEqual(checkTitle({ name: 'x'.repeat(61), role: 'worker' }, titles).field, 'name');
assert.strictEqual(checkTitle({ name: 'Usta', role: 'boss' }, titles).field, 'role');

assert.strictEqual(titleError(null, 'worker', titles), null);
assert.strictEqual(titleError(1, 'worker', titles), null);
assert.match(titleError(1, 'brigadier', titles).error, /Haydovchi.*Ishchi/);
assert.strictEqual(titleError(9, 'worker', titles).field, 'role');

const base = { full_name: 'Ali Valiyev', phone_number: '+998901234567', role: 'worker' };
assert.strictEqual(validate({ ...base, title_id: '1' }, []).value.titleId, 1);
assert.strictEqual(validate(base, []).value.titleId, null);
console.log('test_titles: OK');
