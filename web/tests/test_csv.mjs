// node tests/test_csv.mjs — lib.js sof yordamchilari: CSV formula himoyasi, fmtAgo, login oynasi (kerakli sahifa, xabar matni).
import assert from 'assert';
import { csvCell, fmtAgo, loginMessage, pagesMissing, withNeededPages } from '../client/src/lib.js';

assert.strictEqual(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
assert.strictEqual(csvCell('+998901234567'), '+998901234567'); // telefon — sof son, tegilmaydi
assert.strictEqual(csvCell('+cmd|x'), "'+cmd|x");
assert.strictEqual(csvCell('@SUM(A1)'), "'@SUM(A1)");
assert.strictEqual(csvCell('-cmd|x'), "'-cmd|x");
assert.strictEqual(csvCell('-1.5'), '-1.5');     // manfiy ball — son bo'lib qoladi
assert.strictEqual(csvCell(-3), '-3');
assert.strictEqual(csvCell('Ali; Vali'), '"Ali; Vali"');
assert.strictEqual(csvCell(null), '');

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
console.log('test_csv: OK');
