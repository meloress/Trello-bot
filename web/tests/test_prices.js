/** Narx bazasi formasi (src/prices.js): noto'g'ri narx jimgina yozilmasin. node tests/test_prices.js */
const assert = require('assert');
const { item, material, link, diff } = require('../src/prices');

const I = (narx) => item({ nom: ' Шпон ', bolim: 'Распил', narx });
assert.deepStrictEqual(I('4,5').value, { nom: 'Шпон', bolim: 'Распил', narx: 4.5 });
assert.strictEqual(I('0.1255').value.narx, 0.1255);
for (const empty of ['', '  ', null, undefined]) assert.strictEqual(I(empty).value.narx, null); // noma'lum, 0 emas
for (const x of ['0', '0,00', '-4', '4,5,1', '1.23456', '1234567', '1e3', 'abc', 'Infinity', '1 000']) assert.strictEqual(I(x).field, 'narx', x);
assert.strictEqual(item({ nom: ' ', bolim: 'Распил' }).field, 'nom');
assert.strictEqual(item({ nom: 'a', bolim: 'Kroy' }).field, 'bolim');
assert.strictEqual(item(undefined).field, 'nom');
assert.strictEqual(item({ nom: 'Уголог осма ( ок)', bolim: 'Распил' }).value.nom, 'Уголог осма ( ок)'); // 1C nomi o'zgarmaydi
assert.strictEqual(material({ nom: '' }).field, 'nom');

const base = { bazis: 'ХДФ белий', plan: 'Распил ХДФ', birlik: 'list', list_m2: '5,796' };
assert.deepStrictEqual(link(base).value, { bazis: 'ХДФ белий', kvadrat: null, plan: 'Распил ХДФ', plan_kerakmas: false, birlik: 'list', list_m2: 5.796, izoh: null });
assert.strictEqual(link({ ...base, list_m2: '' }).field, 'list_m2'); // list hisobi m²siz bo'lmaydi
assert.strictEqual(link({ ...base, list_m2: '0' }).field, 'list_m2');
assert.strictEqual(link({ ...base, list_m2: '100000' }).field, 'list_m2');
assert.strictEqual(link({ ...base, birlik: '' }).field, 'birlik');
assert.strictEqual(link({ ...base, birlik: 'm2' }).value.list_m2, null); // listga xos son qolib ketmaydi
assert.deepStrictEqual([link({ ...base, plan: '' }).value.birlik, link({ ...base, plan: '' }).value.plan], [null, null]);
const skip = link({ ...base, plan_kerakmas: true }).value;
assert.deepStrictEqual([skip.plan, skip.birlik, skip.list_m2, skip.plan_kerakmas], [null, null, null, true]);

assert.deepStrictEqual(diff({ narx: 4.5, nom: 'a', izoh: null }, { narx: 5, nom: 'a', izoh: null }), { narx: [4.5, 5] });
assert.deepStrictEqual(diff({ narx: null }, { narx: null }), {});
console.log('OK');
