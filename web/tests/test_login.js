// node tests/test_login.js — parolni terib topishga qarshi blok (auth.js).
const assert = require('assert');
const { lockLeft, recordFail, MAX_FAILS, WINDOW_MS } = require('../src/auth');

const t0 = 1_000_000;
for (let i = 1; i < MAX_FAILS; i++) assert.strictEqual(recordFail('a', t0 + (i - 1) * 1000), MAX_FAILS - i);
assert.strictEqual(lockLeft('a', t0 + 10), 0);                      // 4 ta xato — hali blok yo'q
assert.strictEqual(recordFail('a', t0 + 10), 0);                    // 5-xato
assert.strictEqual(lockLeft('a', t0 + 60e3), (WINDOW_MS - 60e3) / 1000); // birinchi xatodan 15 daqiqa
assert.strictEqual(lockLeft('b', t0 + 60e3), 0);                    // boshqa IP bloklanmaydi
assert.strictEqual(lockLeft('a', t0 + WINDOW_MS), 0);               // oyna tugadi
assert.strictEqual(recordFail('a', t0 + WINDOW_MS), MAX_FAILS - 1); // hisob yangidan
console.log('test_login: OK');
