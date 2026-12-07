// node tests/test_csv.mjs — CSV eksportida formula kiritish (lib.js csvCell).
import assert from 'assert';
import { csvCell } from '../client/src/lib.js';

assert.strictEqual(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
assert.strictEqual(csvCell('+998901234567'), '+998901234567'); // telefon — sof son, tegilmaydi
assert.strictEqual(csvCell('+cmd|x'), "'+cmd|x");
assert.strictEqual(csvCell('@SUM(A1)'), "'@SUM(A1)");
assert.strictEqual(csvCell('-cmd|x'), "'-cmd|x");
assert.strictEqual(csvCell('-1.5'), '-1.5');     // manfiy ball — son bo'lib qoladi
assert.strictEqual(csvCell(-3), '-3');
assert.strictEqual(csvCell('Ali; Vali'), '"Ali; Vali"');
assert.strictEqual(csvCell(null), '');
console.log('test_csv: OK');
