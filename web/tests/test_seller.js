// Sotuvchi kirganda o'z zakazlari (src/seller.js): kartadagi "( Ism )" qaysi loginniki.
const assert = require('assert');
const { sellerNames } = require('../src/seller');

const user = (o) => ({ rights: { full: false }, employee_role: null, employee_name: null, full_name: '', login: '', ...o });
const cards = ['Abdurahm', 'Husniddin', 'Jasur', null, ''];

// ulanmagan loginlar (haqiqiy holat 2026-12-12): login yoki login egasi ismi bo'yicha
assert.deepStrictEqual(sellerNames(user({ login: 'abdurahm', full_name: 'Abdurahm' }), cards), ['Abdurahm']);
assert.deepStrictEqual(sellerNames(user({ login: 'jasur.komilov', full_name: 'Komilov Jasur' }), cards), ['Jasur']);
assert.deepStrictEqual(sellerNames(user({ login: 'husniddin', full_name: 'HUSNIDDIN' }), cards), ['Husniddin']);
// xodimga ulangan sotuvchi — xodim ismi ham hisob
assert.deepStrictEqual(sellerNames(user({ login: 'x1', full_name: 'X', employee_role: 'seller', employee_name: 'Husniddin Latipov' }), cards), ['Husniddin']);
// kartada hech biri yo'q — sotuvchi emas (hammasini ko'radi)
assert.deepStrictEqual(sellerNames(user({ login: 'komola.nosirova', full_name: 'Nosirova Komola' }), cards), []);
// admin/rahbar va sotuvchi bo'lmagan ulangan xodim — hech qachon filtrlanmaydi
assert.deepStrictEqual(sellerNames(user({ login: 'jasur', full_name: 'Jasur', rights: { full: true } }), cards), []);
assert.deepStrictEqual(sellerNames(user({ login: 'jasur', full_name: 'Jasur', employee_role: 'worker', employee_name: 'Jasur' }), cards), []);
// ism qismi emas, butun so'z: "Jas" Jasur emas; ikki so'zli kartada ikkalasi ham kerak
assert.deepStrictEqual(sellerNames(user({ login: 'jas' }), cards), []);
assert.deepStrictEqual(sellerNames(user({ full_name: 'Jasur' }), ['Jasur Komilov']), []);
assert.deepStrictEqual(sellerNames(user({ full_name: "Komilov Jasur" }), ['jasur komilov', 'Jasur']), ['jasur komilov', 'Jasur']);
// apostrof farqi: O'tkir / Oʻtkir
assert.deepStrictEqual(sellerNames(user({ full_name: "O'tkir" }), ['Oʻtkir']), ['Oʻtkir']);

console.log('test_seller OK');
