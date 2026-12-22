// Kirish sahifasi kadrlari (client/src/components/film.js): oqimdan ajratish, kadr qadami, tayyor .film fayllari butunligi
import assert from 'node:assert';
import fs from 'node:fs';
import { takeFrames, nextFrame, BUILT, LIT, END } from '../client/src/components/film.js';

const webp = (n) => { const b = Buffer.alloc(8 + n, n); b.write('RIFF', 0); b.writeUInt32LE(n, 4); return b; };
const all = Buffer.concat([webp(20), webp(6), webp(300)]);
for (const chunk of [1, 7, 33, 1000]) { // tarmoq baytlarni istalgan joyidan bo'lib berishi mumkin
  const got = []; let rest = new Uint8Array(0);
  for (let i = 0; i < all.length; i += chunk) rest = takeFrames(new Uint8Array(Buffer.concat([rest, all.subarray(i, i + chunk)])), (f) => got.push(f.length));
  assert.deepEqual([got, rest.length], [[28, 14, 308], 0], `bo'lak ${chunk}`);
}

assert.equal(nextFrame(10, BUILT, 1), 11);
assert.equal(nextFrame(BUILT - 1, BUILT, 3), BUILT); // oshib ketmaydi
assert.equal(nextFrame(LIT, BUILT, 1), LIT - 1); // harf o'chirilsa eshik yopiladi
assert.equal(nextFrame(0, END, 1), 4); // parol tez kirsa yig'ilish kutdirmaydi
assert.equal(nextFrame(LIT, END, 1), LIT + 1);

for (const name of ['login-wide', 'login-phone']) {
  let n = 0;
  const rest = takeFrames(new Uint8Array(fs.readFileSync(new URL(`../client/src/assets/${name}.film`, import.meta.url))), (f) => {
    assert.equal(Buffer.from(f.subarray(8, 12)).toString(), 'WEBP'); n += 1;
  });
  assert.deepEqual([n, rest.length], [END + 1, 0], name);
}
console.log('OK');
