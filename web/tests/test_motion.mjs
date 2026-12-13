// node tests/test_motion.mjs — raqam sanash (Metric): formatlangan qiymatdan son ajratish va formatni saqlab qayta yozish.
import assert from 'assert';
import { formatParts, numberParts } from '../client/src/lib.js';

assert.strictEqual(numberParts('—'), null);
assert.strictEqual(numberParts('3 / 10'), null); // ikki son — sanalmaydi
assert.strictEqual(numberParts(null), null);
assert.strictEqual(numberParts(undefined), null);
assert.strictEqual(numberParts('2 soat 30 daq'), null);
assert.strictEqual(formatParts(numberParts('85,3%'), 85.3), '85,3%');
assert.strictEqual(formatParts(numberParts('85,3%'), 40), '40,0%');
assert.strictEqual(formatParts(numberParts('−12,5'), -6.25), '−6,3');
assert.strictEqual(formatParts(numberParts('−12,5'), -12.5), '−12,5');
assert.strictEqual(formatParts(numberParts('-3'), -1), '-1');
assert.strictEqual(formatParts(numberParts('1 234'), 1234), '1 234');
assert.strictEqual(formatParts(numberParts('1 234'), 56), '56');
assert.strictEqual(formatParts(numberParts(17), 9), '9');
assert.strictEqual(formatParts(numberParts(-4.5), -4.5), '-4.5');
assert.strictEqual(formatParts(numberParts('+4 ball'), 2), '+2 ball');
assert.strictEqual(formatParts(numberParts('0'), 0), '0');
assert.strictEqual(numberParts('85,3%').n, 85.3);
assert.strictEqual(numberParts('−12,5').n, -12.5);
console.log('test_motion: OK');

// --- Kichik grafik (Metric spark), o'sib boruvchi qiymatlar, shohsupa ---
import { podium, runningPct, runningSum, sparkPath } from '../client/src/lib.js';

assert.strictEqual(sparkPath([]), null);
assert.strictEqual(sparkPath([5]), null);
assert.strictEqual(sparkPath([null, 3, null]), null); // bitta haqiqiy nuqta
const sp = sparkPath([0, 10, 5], 28);
assert.strictEqual(sp.line, 'M0 26L50 2L100 14');
assert.strictEqual(sp.area, 'M0 26L50 2L100 14L100 28L0 28Z');
assert.deepStrictEqual(sp.last, { x: 100, y: 50 });
assert.strictEqual(sparkPath([4, 4]).line, 'M0 14L100 14'); // tekis — o'rtada
assert.strictEqual(sparkPath([null, 1, 3]).line, 'M50 26L100 2'); // bo'sh kun vaqt o'qida joy egallaydi

assert.deepStrictEqual(runningSum([{ v: -1 }, { v: 0.1 }, { v: 0.2 }], (r) => r.v), [-1, -0.9, -0.7]);
assert.deepStrictEqual(runningPct([{ a: 0, b: 0 }, { a: 1, b: 2 }, { a: 2, b: 2 }], (r) => r.a, (r) => r.b), [null, 50, 75]);

const P = (id, total, done = 0, late = 0, cl = null) => ({ id, full_name: `X${id}`, total, order_stages: { done, late }, checklist_asked: cl === null ? 0 : 1, checklist_pct: cl });
assert.deepStrictEqual(podium([P(1, 0, 4, 1), P(2, 2), P(3, -1, 9), P(4, 0, 4, 0), P(5, 0)]).map((r) => r.id), [2, 4, 1]); // jarimalisi va faoliyatsizi yo'q
assert.deepStrictEqual(podium([P(1, 0, 0, 0, 80), P(2, 0, 0, 0, 95)]).map((r) => r.id), [2, 1]);
assert.deepStrictEqual(podium([P(1, -3, 5)]), []);
console.log('test_motion (spark/podium): OK');
