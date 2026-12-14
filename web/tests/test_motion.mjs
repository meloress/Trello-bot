// node tests/test_motion.mjs — raqam sanash (Metric): formatlangan qiymatdan son ajratish va formatni saqlab qayta yozish.
import assert from 'assert';
import { formatParts, numberParts, raceFrames } from '../client/src/lib.js';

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

// Oy poygasi: kun sayin yig'iladi, ro'yxatda yo'q odam e'tiborsiz, teng ballda kirish tartibi saqlanadi, kasr yaxlitlanadi
{
  const r = raceFrames([{ id: 1 }, { id: 2 }, { id: 3 }],
    [{ id: 1, day: '2026-12-01', score: -1 }, { id: 2, day: '2026-12-02', score: -2.5 }, { id: 1, day: '2026-12-03', score: 0.1 },
      { id: 1, day: '2026-12-03', score: 0.2 }, { id: 9, day: '2026-12-01', score: 5 }],
    '2026-12-01', '2026-12-03');
  assert.deepStrictEqual(r.days, ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.deepStrictEqual(r.frames[0], [{ id: 2, v: 0 }, { id: 3, v: 0 }, { id: 1, v: -1 }]);
  assert.deepStrictEqual(r.frames[1].map((f) => f.id), [3, 1, 2]);
  assert.deepStrictEqual(r.frames[2].find((f) => f.id === 1), { id: 1, v: -0.8 });
  assert.strictEqual(raceFrames([], [], '2026-12-05', '2026-12-05').frames.length, 1);
}

// Oy poygasi oralig'i: kun orasida ball chiziqli o'tadi, o'rin shu ondagi ballga qarab; teng ballda — berilgan tartib
import { raceAt } from '../client/src/lib.js';
{
  const r = raceFrames([{ id: 1 }, { id: 2 }, { id: 3 }],
    [{ id: 1, day: '2026-12-01', score: -1 }, { id: 2, day: '2026-12-02', score: -2.5 }], '2026-12-01', '2026-12-03');
  const order = [1, 2, 3];
  assert.deepStrictEqual(raceAt(r.frames, order, 0), r.frames[0]);
  assert.deepStrictEqual(raceAt(r.frames, order, 2), r.frames[2]);
  assert.deepStrictEqual(raceAt(r.frames, order, 9), r.frames[2]); // chegaradan tashqari — oxirgi kun
  assert.deepStrictEqual(raceAt(r.frames, order, -1), r.frames[0]);
  const mid = raceAt(r.frames, order, 0.5);
  assert.deepStrictEqual(mid.map((f) => f.id), [3, 1, 2]);
  assert.strictEqual(mid.find((f) => f.id === 2).v, -1.25);
  assert.deepStrictEqual(raceAt(r.frames, order, 0.2).map((f) => f.id), [3, 2, 1]); // -0.5 hali -1 dan yuqori
}
console.log('test_motion raceAt: OK');
