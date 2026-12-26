// node tests/test_csv.mjs — lib.js sof yordamchilari: CSV formula himoyasi, fmtAgo, login oynasi (kerakli sahifa, xabar matni).
import assert from 'assert';
import {
  auditLines, cellText, csvCell, dayLabel, deviceName, fmtAgo, fmtDt, fmtWait, loginMessage, newPasswordState, pagesMissing, pickGroups, pickList, withNeededPages,
} from '../client/src/lib.js';

assert.strictEqual(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
assert.strictEqual(csvCell('+998901234567'), '+998901234567'); // telefon — sof son, tegilmaydi
assert.strictEqual(csvCell('+cmd|x'), "'+cmd|x");
assert.strictEqual(csvCell('@SUM(A1)'), "'@SUM(A1)");
assert.strictEqual(csvCell('-cmd|x'), "'-cmd|x");
assert.strictEqual(csvCell('-1.5'), '-1.5');     // manfiy ball — son bo'lib qoladi
assert.strictEqual(csvCell(-3), '-3');
assert.strictEqual(csvCell('Ali; Vali'), '"Ali; Vali"');
assert.strictEqual(csvCell(null), '');

// Vaqt ustuni: Excel va qidiruvda ham Toshkent vaqti (bazadan UTC satr keladi); oddiy matn va kun tegilmaydi
const at = { key: 'at' };
assert.strictEqual(cellText(at, { at: '2026-12-06T19:10:00.000Z' }, { year: true }), '07.12.2026 00:10');
assert.strictEqual(cellText(at, { at: '2026-12-06' }), '2026-12-06');
assert.strictEqual(cellText(at, { at: null }), '');
assert.strictEqual(cellText({ key: 'at', csv: () => -3 }, {}), -3);

// fmtAgo — "oxirgi kirish" (Toshkent vaqti). now = 2026-12-07 15:00 Toshkent = 10:00 UTC
const NOW = Date.parse('2026-12-07T10:00:00Z');
assert.strictEqual(fmtAgo(null, NOW), '—');
assert.strictEqual(fmtAgo('2026-12-07T09:59:30Z', NOW), 'hozirgina');
assert.strictEqual(fmtAgo('2026-12-07T09:35:00Z', NOW), '25 daqiqa oldin');
assert.strictEqual(fmtAgo('2026-12-07T03:10:00Z', NOW), 'bugun 08:10');
assert.strictEqual(fmtAgo('2026-12-06T18:50:00Z', NOW), 'kecha 23:50');
assert.strictEqual(fmtAgo('2026-12-06T19:10:00Z', NOW), 'bugun 00:10'); // Toshkentda allaqachon 7-dekabr
assert.strictEqual(fmtAgo('2026-12-03T10:00:00Z', NOW), '4 kun oldin');
assert.strictEqual(fmtAgo('2026-11-20T10:00:00Z', NOW), '20.11');

// Ish belgilansa — sahifasi ham (biri bor bo'lsa tegmaydi; bera olmasa — qo'shmaydi)
const add = { id: 'employee.add', needs: ['employees'] };
const pen = { id: 'penalty.cancel', needs: ['tasks', 'checklist', 'employees'] };
const um = { id: 'users.manage', needs: [] };
assert.deepStrictEqual(withNeededPages({ pages: ['orders'], actions: ['employee.add'] }, add),
  { value: { pages: ['orders', 'employees'], actions: ['employee.add'] }, added: 'employees' });
assert.strictEqual(withNeededPages({ pages: ['checklist'], actions: [] }, pen).added, null); // checklist yetadi
assert.strictEqual(withNeededPages({ pages: [], actions: [] }, um).added, null);
assert.strictEqual(withNeededPages({ pages: [], actions: [] }, pen, (p) => p !== 'tasks').added, 'checklist');
assert.strictEqual(withNeededPages({ pages: [], actions: [] }, add, () => false).added, null);
assert.strictEqual(pagesMissing({ pages: ['orders'], actions: ['employee.add'] }, add), true);
assert.strictEqual(pagesMissing({ pages: ['orders'], actions: [] }, add), false);
assert.strictEqual(pagesMissing({ pages: [], actions: ['users.manage'] }, um), false);

const msg = loginMessage({ name: 'Aziz Karimov', login: 'aziz.karimov', password: 'abc23xyz9k', origin: 'https://p.example', pages: 'Xodimlar, Vazifalar' });
assert(msg.startsWith('Assalomu alaykum, Aziz Karimov!\n'));
assert(msg.includes('\nPanel: https://p.example\nLogin: aziz.karimov\nParol: abc23xyz9k\n'));
assert(msg.includes("Ko'rasiz: Xodimlar, Vazifalar"));
assert(!loginMessage({ name: 'A', login: 'a', password: 'p', origin: 'o', pages: null }).includes("Ko'rasiz"));
assert(loginMessage({ name: 'A', login: 'a', password: 'p', origin: 'o', reset: true }).includes('parolingiz yangilandi'));
// Kim nima qildi: qurilma, kun sarlavhasi, tafsilot qatorlari
assert.strictEqual(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'), 'Chrome · Windows');
assert.strictEqual(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'), 'Edge · Windows');
assert.strictEqual(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'), 'Safari · iPhone');
assert.strictEqual(deviceName('Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'), 'Chrome · Android');
assert.strictEqual(deviceName(''), null);
assert.strictEqual(dayLabel('2026-12-07T03:10:00Z', NOW), 'Bugun');
assert.strictEqual(dayLabel('2026-12-06T18:50:00Z', NOW), 'Kecha');
assert.strictEqual(dayLabel('2026-12-06T19:10:00Z', NOW), 'Bugun'); // Toshkentda 7-dekabr
assert.strictEqual(dayLabel('2026-12-04T10:00:00Z', NOW), '4 dekabr, juma');
assert.strictEqual(dayLabel('2025-12-04T10:00:00Z', NOW), '4 dekabr 2025, payshanba');

const ctx = { pages: [{ id: 'packing', label: 'Upakovka' }, { id: 'checklist', label: 'Checklist' }, { id: 'tasks', label: 'Vazifalar' }],
  actions: [{ id: 'penalty.cancel', label: 'Jarimani bekor qila oladi' }], departments: { 5: 'Kroychi' } };
const L = (action, details) => auditLines({ action, details }, ctx);
assert.deepStrictEqual(L('login', { ip: '1.2.3.4', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36' }), ['Chrome · Windows · IP 1.2.3.4']);
assert.deepStrictEqual(L('login', {}), []); // eski yozuv
assert.deepStrictEqual(L('login', { ip: '::ffff:84.54.70.12', ua: 'curl/8' }), ['IP 84.54.70.12']);
assert.deepStrictEqual(L('employee.edit', { employee_id: 3, changes: { phone_number: ['+998901112233', '+998911112233'], role: ['worker', 'brigadier'], trello_username: ['aziz', null] } }),
  ['Telefon: +998901112233 → +998911112233', 'Rol: Ishchi → Brigadir', "Trello: aziz → yo'q"]);
assert.deepStrictEqual(L('employee.edit', { department_id: 5, role: 'worker' }), ["Bo'lim: → Kroychi", 'Rol: → Ishchi']); // eski yozuv: faqat yangi qiymat
assert.deepStrictEqual(L('employee.add', { role: 'worker', department_id: 5 }), ['Ishchi', 'Kroychi']);
assert.deepStrictEqual(L('employee.add', { employee_id: 9, role: 'worker', department: null }), ['Ishchi']);
assert.deepStrictEqual(L('user.edit', { user_id: 2, before: { pages: ['checklist', 'tasks'], actions: [] }, pages: ['tasks', 'packing'], actions: ['penalty.cancel'] }),
  ['Sahifa: +Upakovka, −Checklist', 'Ish: +Jarimani bekor qiladi']);
assert.deepStrictEqual(L('user.edit', { pages: ['tasks'], actions: [] }), ["Endi ko'radi: Vazifalar"]); // eski yozuv
assert.deepStrictEqual(L('user.edit', { user_id: 2, full_name: 'Yangi Ism' }), ['Ism: → Yangi Ism']);
assert.deepStrictEqual(L('user.create', { user_id: 2, pages: ['packing'], actions: [] }), ["Ko'radi: Upakovka"]);
// Sozlamalar (2026-12-09)
assert.deepStrictEqual(L('settings.edit', { bot: 'trello', section: 'department', changes: { default_sla_hours: [48, 72], trello_label: [null, 'muborak'], is_hidden: [false, true] } }),
  ['Reja (soat): 48 → 72', "Trello yorlig'i: yo'q → muborak", "Yashirin: yo'q → ha"]);
assert.deepStrictEqual(L('settings.edit', { section: 'department.add', changes: { name: [null, 'Raspil'], silent_penalty: [null, true] } }),
  ['Nomi: Raspil', 'Ballni xodimga aytmaslik: ha']);
assert.deepStrictEqual(L('settings.edit', { section: 'department.delete' }), ["Bo'lim o'chirildi"]);
// Vazifa bot (2026-12-09): paneldan berish/boshqarish va sozlamalari
assert.deepStrictEqual(L('vazifa.create', { task_ids: [41], to: 'Ali Valiyev', deadline: '2026-12-10T13:00:00Z', penalty_ball: 1, penalty_sum: 50000, file: 'chizma.png' }),
  ['Vazifa #41 → Ali Valiyev', `Muddat: ${fmtDt('2026-12-10T13:00:00Z')}`, "Kechiksa: −1 ball, 50000 so'm (sutkasiga)", 'Fayl: chizma.png']);
assert.deepStrictEqual(L('vazifa.create', { task_ids: [5, 6, 7], to: 'barchaga (3 kishi)' }), ['3 ta vazifa (#5–#7) → barchaga (3 kishi)']);
assert.deepStrictEqual(L('vazifa.control', { action: 'cancel', reason: 'kerak emas', who: 'Ali' }), ["Bekor qilindi (Ali): «kerak emas»"]);
assert.deepStrictEqual(L('vazifa.control', { action: 'reassign', who: 'Ali', to: 'Vali' }), ['Boshqaga berildi: Ali → Vali']);
assert.deepStrictEqual(L('vazifa.control', { action: 'approve' }), ['Qabul qilindi, yopildi']);
assert.deepStrictEqual(L('settings.edit', { bot: 'vazifa', section: 'settings', changes: { stats_times: [['09:00'], ['09:00', '18:00']], refuse_window_min: [180, 120] } }),
  ['Statistika vaqtlari: 09:00 → 09:00, 18:00', 'Rad etish vaqti (daqiqa): 180 → 120']);
assert.deepStrictEqual(L('settings.edit', { bot: 'vazifa', section: 'group.delete', department: 'Kroychi' }), ['Guruh uzildi (Kroychi)']);
assert.deepStrictEqual(L('settings.edit', { section: 'settings', changes: { report_time: ['21:30', '20:00'], penalize_all_assignees: [true, false] } }),
  ['Kechki hisobot vaqti: 21:30 → 20:00', "Ishni bir necha kishi qilsa, ball hammasiga yoziladi: ha → yo'q"]);
assert.deepStrictEqual(L('settings.edit', { section: 'reminders', before: '10:00 (info)', after: '10:00 (info), 19:00 (urgent)' }),
  ['10:00 (oddiy) → 10:00 (oddiy), 19:00 (shoshilinch)']);
assert.deepStrictEqual(L('settings.edit', { section: 'rules', before: null, after: 'Kroychi: 0–24 soat → -2' }), ["Qo'shildi: Kroychi: 0–24 soat → -2"]);
assert.deepStrictEqual(L('settings.edit', { section: 'rules', before: 'Umumiy: 96–∞ soat → -5', after: null }), ["O'chirildi: Umumiy: 96–∞ soat → -5"]);
// Checklist bot (2026-12-09): savollar, rahbar, nazoratchi, sozlamalar
assert.deepStrictEqual(L('checklist.question', { op: 'add', to: 'Ali, Vali', points: 0.5, readers: 'Bahrom', start: '10.12' }),
  ["Yangi savol → Ali, Vali", 'Javobsiz qolsa: −0,5 ball', "Javobni ko'radi: Bahrom", '10.12 dan har kuni']);
assert.deepStrictEqual(L('checklist.question', { op: 'edit', to: 'Ali', changes: { text: ['Eski?', 'Yangi?'], points: [null, 1] } }),
  ["O'zgardi (Ali)", 'Matn: «Eski?» → «Yangi?»', "Ball: umumiy stavka → −1"]);
assert.deepStrictEqual(L('checklist.question', { op: 'delete', to: 'Ali' }), ["O'chirildi (Ali) — ertadan so'ralmaydi"]);
assert.deepStrictEqual(L('settings.edit', { bot: 'checklist', section: 'leader', on: true }), ['Checklist rahbari qilindi']);
assert.deepStrictEqual(L('settings.edit', { bot: 'checklist', section: 'leader', on: false }), ['Checklist rahbarligidan olindi']);
assert.deepStrictEqual(L('settings.edit', { bot: 'checklist', section: 'viewer', added: ['Ali'], removed: ['Vali', 'Soli'] }),
  ["Kuzatadigan xodimlar: +Ali, −Vali, −Soli"]);
assert.deepStrictEqual(L('settings.edit', { bot: 'checklist', section: 'settings', changes: { start_time: ['19:00', '18:30'], points: [[0.2, 0.5], [0.2, 0.5, 1]] } }),
  ['Savol yuborish vaqti: 19:00 → 18:30', 'Ball variantlari: 0.2, 0.5 → 0.2, 0.5, 1']);
// Lavozimlar (2026-12-09)
assert.deepStrictEqual(L('employee.add', { role: 'worker', department: 'Kroychi', title: 'Haydovchi' }), ['Haydovchi (Ishchi kabi)', 'Kroychi']);
assert.deepStrictEqual(L('employee.edit', { changes: { title: [null, 'Haydovchi'] } }), ["Lavozim: yo'q → Haydovchi"]);
assert.deepStrictEqual(L('settings.edit', { section: 'title.add', role: 'worker' }), ['Yangi lavozim — Ishchi kabi ishlaydi']);
assert.deepStrictEqual(L('settings.edit', { section: 'title.delete', role: 'worker', staff: 2 }), ["Lavozim o'chirildi (2 xodim o'z rolida qoldi)"]);
assert.deepStrictEqual(L('user.create', { full: true }), ['Hamma narsa ochiq (admin yoki rahbar)']);
assert.deepStrictEqual(L('penalty.cancel', { bot: 'vazifa', id: 4 }), ['Vazifa boti']);
assert.deepStrictEqual(L('user.disable', { user_id: 2, is_active: false }), []);

// Login bloki: qolgan vaqt soniyalab
assert.strictEqual(fmtWait(45), '45 soniya');
assert.strictEqual(fmtWait(60), '1 daqiqa 00 soniya');
assert.strictEqual(fmtWait(14 * 60 + 5), '14 daqiqa 05 soniya');

// Yangi parol: yozayotganda holat, tugma faqat hammasi to'g'ri bo'lsa
const P = (old, next, again) => newPasswordState({ old, next, again });
assert.deepStrictEqual(P('', '', ''), { next: '', missing: 10, again: '', ready: false });
assert.strictEqual(P('a', 'abc', '').next, 'short');
assert.strictEqual(P('a', 'abc', '').missing, 7);
assert.strictEqual(P('eski-parol', 'eski-parol', 'eski-parol').next, 'same');
assert.strictEqual(P('eski-parol', 'eski-parol', 'eski-parol').ready, false);
assert.strictEqual(P('a', 'yangi-parol', 'yangi').again, 'typing'); // hali yozyapti — xato demaymiz
assert.strictEqual(P('a', 'yangi-parol', 'yangX').again, 'mismatch');
assert.strictEqual(P('a', 'yangi-parol', 'yangi-parol1').again, 'mismatch');
assert.deepStrictEqual(P('a', 'yangi-parol', 'yangi-parol'), { next: 'ok', missing: 0, again: 'match', ready: true });
assert.strictEqual(P('', 'yangi-parol', 'yangi-parol').ready, false); // hozirgi parol yozilmagan
// Qo'lda ball jurnali
assert.deepStrictEqual(L('ball.add', { score: 2, reason: "shanba ishladi" }), ['+2 ball', "Sabab: «shanba ishladi»"]);
assert.deepStrictEqual(L('packing.assign', { before: [], after: ['Ali', 'Vali'] }), ['Kimga: Ali, Vali']);
assert.deepStrictEqual(L('packing.assign', { before: ['Ali'], after: [] }), ["Bo'limning hammasiga qaytarildi", 'Avval: Ali']);
assert.deepStrictEqual(L('packing.rate', { before: 'norm', after: 'bad', amount: -500 }), ['Baho: Norma → Sifatsiz', "−500 so'm"]);
assert.deepStrictEqual(L('packing.settings', { changes: { base_price: [1500, 1800], checklist: [['a'], ['a', 'b']] } }),
  ['Narx: 1500 → 1800', 'Sifat nazorati: 1 → 2 qator']);
assert.deepStrictEqual(L('price.edit', { section: 'item', changes: { narx: [4.5, 1055.25], nom: ['a', 'b'] } }), ['Narxi: 4,5 $ → 1 055,25 $', 'Nomi: a → b']);
assert.deepStrictEqual(L('price.edit', { section: 'item', changes: { narx: [null, 3] } }), ["Narxi: yo'q → 3 $"]);
assert.deepStrictEqual(L('price.delete', { section: 'item', narx: 4.5, kept: true }), ['Narxi: 4,5 $', "«Ishlatilmaydi» ro'yxatiga o'tdi"]);
assert.deepStrictEqual(L('price.add', { section: 'link', plan: 'Шпон' }), ["Bazis nomini bog'lash", '1C dagi detal: Шпон']);
assert.deepStrictEqual(L('price.edit', { section: 'bolim', changes: { nom: ['Oyna', "Ko'zgu"] } }), ["Bo'lim", "Nomi: Oyna → Ko'zgu"]);
assert.deepStrictEqual(L('price.delete', { section: 'bolim', moved: 2 }), ["Bo'lim", "Ishlatilmaydigan 2 ta detali birinchi bo'limga o'tdi"]);
assert.deepStrictEqual(L('price.delete', { section: 'bolim', moved: 0 }), ["Bo'lim"]);
assert.ok(L('packing.packers', { before: [], after: ['Ali'] }).join(' ').includes('Ali'));
assert.deepStrictEqual(L('ball.edit', { before: -3, after: -1.5, reason: 'zavod', was: 'Zakaz 2600' }),
  ['Ball: −3 → −1,5', 'Sabab: «zavod»', 'Avvalgi yozuv: Zakaz 2600']);
assert.strictEqual(L('ball.edit', { before: -3, after: 0, reason: 'xato' })[0], "−3 ball o'chirildi");
// Vazifa «Kimga?»: bir nechta bo'lim — tartib bo'limlarniki, takror odam bir marta
const DEPS = [{ key: 'snab', people: [{ id: 1 }] }, { key: 'kroy', people: [{ id: 2 }, { id: 3 }] }, { key: 'rest', people: [{ id: 3 }, { id: 4 }] }];
const G = pickGroups(DEPS, ['rest', 'kroy']);
assert.deepStrictEqual(G.map((g) => [g.key, g.people.map((p) => p.id)]), [['kroy', [2, 3]], ['rest', [4]]]);
assert.deepStrictEqual(pickList(G, [4, 3, 1]), [{ dep: 'kroy', assignee_id: 3 }, { dep: 'rest', assignee_id: 4 }]); // 1 — bo'limi belgilanmagan
assert.deepStrictEqual(pickGroups(DEPS, []), []);
console.log('test_csv: OK');
