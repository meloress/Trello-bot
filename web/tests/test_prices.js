/** Narx bazasi formasi (src/prices.js): noto'g'ri narx jimgina yozilmasin. node tests/test_prices.js */
const assert = require('assert');
const { item, section, material, link, groups, linkLog, diff } = require('../src/prices');

const I = (narx) => item({ nom: ' Шпон ', bolim: 'Распил', narx });
assert.deepStrictEqual(I('4,5').value, { nom: 'Шпон', bolim: 'Распил', narx: 4.5 });
assert.strictEqual(I('0.1255').value.narx, 0.1255);
for (const empty of ['', '  ', null, undefined]) assert.strictEqual(I(empty).value.narx, null); // noma'lum, 0 emas
for (const x of ['0', '0,00', '-4', '4,5,1', '1.23456', '1234567', '1e3', 'abc', 'Infinity', '1 000']) assert.strictEqual(I(x).field, 'narx', x);
assert.strictEqual(item({ nom: ' ', bolim: 'Распил' }).field, 'nom');
for (const bolim of ['', ' ', null, undefined]) assert.strictEqual(item({ nom: 'a', bolim }).field, 'bolim'); // bor-yo'qligini baza biladi (routes/prices.js sectionName)
assert.strictEqual(item(undefined).field, 'nom');
assert.strictEqual(item({ nom: 'Уголог осма ( ок)', bolim: 'Распил' }).value.nom, 'Уголог осма ( ок)'); // 1C nomi o'zgarmaydi
assert.strictEqual(material({ nom: '' }).field, 'nom');
assert.deepStrictEqual(section({ nom: ' Oyna ', izoh: ' ' }).value, { nom: 'Oyna', izoh: null });
assert.deepStrictEqual(section({ nom: 'Oyna', izoh: " ko'zgu, vitraj " }).value, { nom: 'Oyna', izoh: "ko'zgu, vitraj" });
assert.deepStrictEqual([section({ nom: ' ' }), section(undefined), section({ nom: 'x'.repeat(31) }), section({ nom: 'x', izoh: 'y'.repeat(81) })].map((x) => x.field), ['nom', 'nom', 'nom', 'izoh']);

// Bitta Bazis nomi — bir nechta detal: kvadrat va izoh faqat birinchi qatorda (Bazis bot birinchi to'lganini oladi)
const D = { plan: 'ЛМДФ Стандарт', birlik: 'list', list_m2: '5,796' };
const base = { bazis: 'ЛМДФ  KOPUCHINO', holat: 'bor', detallar: [D, { plan: 'Распил ХДФ', birlik: 'dona', list_m2: '7' }], kvadrat: 'МДФ', izoh: ' AA2504 ' };
assert.deepStrictEqual(link(base).value, [
  { bazis: 'ЛМДФ  KOPUCHINO', plan: 'ЛМДФ Стандарт', birlik: 'list', list_m2: 5.796, plan_kerakmas: false, kvadrat: 'МДФ', izoh: 'AA2504' },
  { bazis: 'ЛМДФ  KOPUCHINO', plan: 'Распил ХДФ', birlik: 'dona', list_m2: null, plan_kerakmas: false, kvadrat: null, izoh: null }]); // dona'ga list o'lchami yozilmaydi
const L = (d, more) => link({ ...base, detallar: [D, { plan: 'Распил ХДФ', ...d }], ...more }).field;
assert.strictEqual(L({ birlik: 'list', list_m2: '' }), 'list_m2.1'); // list hisobi m²siz bo'lmaydi
for (const x of ['0', '100000', '5,0325', 'abc']) assert.strictEqual(L({ birlik: 'list', list_m2: x }), 'list_m2.1', x);
assert.strictEqual(L({ birlik: '' }), 'birlik.1');
assert.strictEqual(L({ plan: '', birlik: 'm2' }), 'plan.1');
assert.strictEqual(L({ plan: 'ЛМДФ Стандарт', birlik: 'm2' }), 'plan.1'); // ikki marta
for (const detallar of [[], undefined, 'x']) assert.strictEqual(link({ ...base, detallar }).field, 'plan.0');
assert.strictEqual(link({ ...base, holat: 'x' }).field, 'holat');
assert.strictEqual(link({ ...base, bazis: ' ' }).field, 'bazis');
for (const holat of ['kerakmas', 'nomalum']) { // detal tanlanmagan holatda eski tanlov qolib ketmaydi
  assert.deepStrictEqual(link({ ...base, holat }).value, [{ bazis: 'ЛМДФ  KOPUCHINO', plan: null, birlik: null, list_m2: null, plan_kerakmas: holat === 'kerakmas', kvadrat: 'МДФ', izoh: 'AA2504' }]);
}

// Qatorlar -> bitta yozuv va aksi: saqlangan narsa ekranda xuddi shunday chiqadi
const [g] = groups(link(base).value.map((r, i) => ({ id: i + 1, ...r })));
assert.deepStrictEqual(g, { bazis: 'ЛМДФ  KOPUCHINO', ids: [1, 2], holat: 'bor', kvadrat: 'МДФ', izoh: 'AA2504',
  detallar: [{ plan: 'ЛМДФ Стандарт', birlik: 'list', list_m2: 5.796 }, { plan: 'Распил ХДФ', birlik: 'dona', list_m2: null }] });
assert.strictEqual(linkLog(g).plan, 'ЛМДФ Стандарт (list 5,796 m²) + Распил ХДФ (dona)');
const row = (bazis, o) => ({ id: 1, bazis, plan: null, plan_kerakmas: false, kvadrat: null, izoh: null, ...o });
assert.deepStrictEqual(groups([row('a'), row('b', { plan_kerakmas: true }), row('c', { plan: 'x' }), row('c', { plan: 'y', kvadrat: 'k', izoh: 'i' })]).map((x) => [x.bazis, x.holat, x.kvadrat, x.izoh]),
  [['a', 'nomalum', null, null], ['b', 'kerakmas', null, null], ['c', 'bor', 'k', 'i']]);
assert.deepStrictEqual(groups([row('a', { plan: 'x', izoh: '1' }), row('a', { plan: 'y', izoh: '2' }), row('a', { plan: 'z', izoh: '1' })])[0].izoh, '1; 2'); // eski izohlar yo'qolmaydi
assert.deepStrictEqual(diff(linkLog(g), linkLog({ ...g, ids: [8, 9] })), {});

assert.deepStrictEqual(diff({ narx: 4.5, nom: 'a', izoh: null }, { narx: 5, nom: 'a', izoh: null }), { narx: [4.5, 5] });
assert.deepStrictEqual(diff({ narx: null }, { narx: null }), {});
console.log('OK');
