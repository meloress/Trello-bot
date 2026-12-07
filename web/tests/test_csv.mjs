// node tests/test_csv.mjs — CSV eksportida formula kiritish (lib.js csvCell).
import assert from 'assert';
import { csvCell, fmtAgo } from '../client/src/lib.js';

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
console.log('test_csv: OK');
