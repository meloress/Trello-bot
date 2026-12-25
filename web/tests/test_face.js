const assert = require('assert');
const { cleanName, parsePhoto, seesOthers, MAX_PHOTO } = require('../src/face');
const { rightFor, rightsOf } = require('../src/access');

assert.deepStrictEqual(cleanName('  Ali   usta '), { value: 'Ali usta' });
assert.deepStrictEqual(cleanName(null), { value: null });
assert.deepStrictEqual(cleanName('   '), { value: null });
assert.deepStrictEqual(cleanName('A\u202eli\u0000\u200b'), { value: 'Ali' }); // ko'rinmas belgilar olib tashlanadi
assert(cleanName('A').error && cleanName('x'.repeat(41)).error && cleanName(5).error && cleanName(undefined).error);

const jpg = (n) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n)]).toString('base64');
assert(Buffer.isBuffer(parsePhoto(jpg(1000)).value));
assert.deepStrictEqual(parsePhoto(null), { value: null });
assert(parsePhoto(jpg(MAX_PHOTO)).error);
assert(parsePhoto(Buffer.from(`<svg onload=alert(1)>${' '.repeat(200)}`).toString('base64')).error); // rasm emas
assert(parsePhoto(`data:image/jpeg;base64,${jpg(1000)}`).error && parsePhoto('').error && parsePhoto(7).error);
assert(JSON.stringify({ photo: Buffer.alloc(MAX_PHOTO).toString('base64') }).length < 100 * 1024); // server.js express.json chegarasi

assert(!seesOthers(rightsOf({ employee_role: 'worker', pages: [], actions: [] })));
assert(seesOthers(rightsOf({ employee_role: 'worker', pages: ['orders'], actions: [] })) && seesOthers(rightsOf({ employee_role: 'admin' })));

assert.strictEqual(rightFor('GET', '/api/faces'), 'any');
assert.strictEqual(rightFor('GET', '/api/faces/12'), 'any');
assert.strictEqual(rightFor('POST', '/api/me/profile'), 'any');
assert.strictEqual(rightFor('POST', '/api/faces/12'), null); // birovnikini o'zgartirish yo'li yo'q
console.log('test_face: OK');
