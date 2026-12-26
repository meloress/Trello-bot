// node tests/test_prices_ui.mjs — «Narxlar» sahifasi: qidiruv (lotin/kirill), yozilgan narx, shubhali o'zgarish, bog'lash misoli.
import assert from 'assert';
import { author, counts, example, fold, isImport, parsePrice, pct, pick, priceDoubt, search, sheetSize, similar, unitText } from '../client/src/prices.js';

const eq = assert.deepStrictEqual;
const items = ['Blum Петля Прямой с довод.', 'Blum Петля Вкладная без пружин.', 'Сушилка китай 1000', 'Сушилка китай 600', 'Аkfix Клей', 'Эксцентрик стяжка MESAN',
  'ҚЎҒИРЧОҚ НАҚШЛИ', 'Распил ХДФ', 'ЛХДФ 5,796кв Ультрадекор', 'ФРЕЗА ТОЖ ХЛИСТ 2,80 ЛИ', 'Опора регулир 100-130мм қора (ножка)', 'УЗБ ЛМДФ 5кв Стандарт', 'ЛМДФ Стандарт']
  .map((nom) => ({ nom, bolim: nom.startsWith('Blum') ? 'Запчасть BLUM' : 'Распил' }));
const find = (q, more) => search(items, q, (i) => i.nom, more).map((i) => i.nom);

// lotincha yozilgani kirillchani topadi va aksi; imlo variantlari bitta
eq(find('petlya pryamoy'), ['Blum Петля Прямой с довод.']);
eq(find('ПЕТЛЯ вклад'), ['Blum Петля Вкладная без пружин.']);
eq(find("qo'g'irchoq"), ['ҚЎҒИРЧОҚ НАҚШЛИ']);
eq(find('akfix'), ['Аkfix Клей']);
eq(find('kora nojka'), ['Опора регулир 100-130мм қора (ножка)']);
for (const q of ['xdf', 'hdf', 'хдф']) eq(find(q), ['Распил ХДФ', 'ЛХДФ 5,796кв Ультрадекор'], q);
for (const q of ['eksentrik', 'ekssentrik', 'ekstsentrik', 'эксцентрик']) eq(find(q), ['Эксцентрик стяжка MESAN'], q);
eq(find('5.796'), ['ЛХДФ 5,796кв Ультрадекор']);
eq(find('130mm'), ['Опора регулир 100-130мм қора (ножка)']);
eq(find('1000'), ['Сушилка китай 1000']); // raqamdagi qo'sh nol bittaga tushmaydi: 100 = 1000 bo'lib qolmasin
assert.notStrictEqual(fold('100'), fold('10'));
eq(find('  '), items.map((i) => i.nom));
eq(find('yoq bunday'), []);
// bo'lim nomi faqat nomdan topilmaganda qo'shiladi
eq(find('raspil', (i) => i.bolim), ['Распил ХДФ']);
eq(find('raspil akfix', (i) => i.bolim), ['Аkfix Клей']);

eq(similar('ЛМДФ Чёрний 5кв  16мм (кравтвуд)', items).map((i) => i.nom), ['УЗБ ЛМДФ 5кв Стандарт', 'ЛМДФ Стандарт']); // umumiy so'zi ko'pi oldinda
eq(similar('Блум клей', items).map((i) => i.nom).slice(0, 2), ['Аkfix Клей', 'Blum Петля Прямой с довод.']); // «клей» bitta nomda bor, «Blum» — ikkitasida: kam uchraydigani muhimroq
eq(similar('Ранг танланади', items), []);

for (const [t, v] of [['', null], [' ', null], ['4,5', 4.5], ['4.5', 4.5], ['200', 200], ['0,0001', 0.0001], ['0', undefined], ['0,00', undefined], ['4,5,5', undefined], ['4,', undefined], ['1,23456', undefined], ['1234567', undefined], ['abc', undefined]]) {
  assert.strictEqual(parsePrice(t), v, t);
}

eq([pct(4.5, 5), pct(5, 4.5), pct(null, 5), pct(5, null), pct(5, 5), pct(200, 200.01), pct(0.01, 0.02)], ['+11,1%', '−10%', '', '', '', '', '+100%']);

// so'raladi: narx yo'qolsa, 3 barobar va undan ko'p farq qilsa. Birinchi narx va oddiy o'zgarish so'ralmaydi
eq(priceDoubt(4.5, 45), "4,5 $ edi, endi 45 $: 10 barobar qimmat. To'g'rimi?");
eq(priceDoubt(45, 13), "45 $ edi, endi 13 $: 3,5 barobar arzon. To'g'rimi?");
eq(priceDoubt(4.5, null), "4,5 $ edi. Narxi o'chirilsinmi?");
assert(priceDoubt(10, 30) && !priceDoubt(10, 29.9) && !priceDoubt(10, 4) && !priceDoubt(null, 500) && !priceDoubt(5, 5));

// misol Bazis botdagi hisob bilan bir xil: list butunga, aniq bo'linsa ortiqcha list qo'shilmaydi
eq(example({ birlik: 'list', list_m2: '5,796' }, 56), '10 m² uchun 2 list × 56 $ = 112 $');
eq(example({ birlik: 'list', list_m2: 2.5 }, 10), '10 m² uchun 4 list × 10 $ = 40 $');
eq(example({ birlik: 'm2' }, 47), '10 m² × 47 $ = 470 $');
eq(example({ birlik: 'm' }, 0.46), '10 metr × 0,46 $ = 4,6 $');
for (const [d, n] of [[{ birlik: 'list', list_m2: '' }, 5], [{ birlik: '' }, 5], [{ birlik: 'dona' }, null]]) eq(example(d, n), null);
eq([sheetSize('Распил ЛМДФ/ЛДСП 5.796'), sheetSize('ЛХДФ 5,796кв Ультрадекор'), sheetSize('Ультрадекор ЛДСП 5,0325'), sheetSize('ЛМДФ Стандарт'), sheetSize('Труба 15,796')], ['5,796', '5,796', '', '', '']);
eq([unitText({ birlik: 'list', list_m2: 5.796 }), unitText({ birlik: 'dona', list_m2: null }), unitText({ birlik: null })], ['list hisobida, bitta list 5,796 m²', 'dona hisobida', '']);

eq([author('boshlangich: test baza 1C'), author('Sinov Rahbar (panel)'), author('postgres')], ['1C dan olingan', 'Sinov Rahbar', 'postgres']);
eq([isImport({ eski: null, kim: 'boshlangich: test baza 1C' }), isImport({ eski: null, kim: 'Ali (panel)' }), isImport({ eski: 4, kim: 'boshlangich: x' })], [true, false, false]);
// varaq: bo'lim + qidiruv + tartib; o'chirilgani faqat «Ishlatilmaydi»da
const names = { 'Распил': 'Raspil', b5: 'Oyna' };
const rows = [['Тандем 1000', 'b5', 9], ['Тандем 250', 'b5', null], ['Паз', 'Распил', 0.5], ['Шпон', 'Распил', 9], ['Паз eski', 'Распил', 1, false]]
  .map(([nom, bolim, narx, faol = true]) => ({ nom, bolim, bolim_nomi: names[bolim], narx, faol }));
const P = (section, q = '', sort = 'nom') => pick(rows, { section, q, sort }).map((r) => r.nom);
eq(P('all'), ['Паз', 'Тандем 250', 'Тандем 1000', 'Шпон']); // son bo'yicha: 250 < 1000
eq(P('all', '', 'desc'), ['Тандем 1000', 'Шпон', 'Паз', 'Тандем 250']); // narxi yo'q — ikkala tartibda ham pastda
eq(P('all', '', 'asc'), ['Паз', 'Тандем 1000', 'Шпон', 'Тандем 250']);
eq([P('none'), P('off'), P('Распил', 'paz'), P('off', 'paz'), P('Распил', 'tandem'), P('all', 'raspil'), P('all', 'oyna 250')], [['Тандем 250'], ['Паз eski'], ['Паз'], ['Паз eski'], [], ['Паз', 'Шпон'], ['Тандем 250']]);
const places = ['all', 'Распил', 'b5', 'yangi', 'none', 'off'].map((id) => ({ id })); // odam qo'shgan bo'lim ham, hali bo'shi ham
eq(counts(rows, '', places), { all: 4, 'Распил': 2, b5: 2, yangi: 0, none: 1, off: 1 });
eq(counts(rows, 'paz', places), { all: 1, 'Распил': 1, b5: 0, yangi: 0, none: 0, off: 1 });
console.log('OK');
