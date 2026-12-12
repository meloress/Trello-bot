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
