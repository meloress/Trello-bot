// Kirish sahifasi kadrlari (client/src/components/film.js): oqimdan ajratish, kadr qadami, tayyor .film fayllari butunligi
import assert from 'node:assert';
import fs from 'node:fs';
import { takeFrames, nextFrame, canStart, denyFrames, BUILT, LIT, END, DENIED } from '../client/src/components/film.js';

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
assert.equal(nextFrame(END - 2, END, 6), END);

// sekin tarmoq: qolgani o'ynab bo'lguncha yetib kelmasa yig'ilish boshlanmaydi (aks holda bo'lak-bo'lak o'ynaydi)
assert.equal(canStart(4, 50), true); // tez tarmoq — darhol
assert.equal(canStart(3, 1), false);
assert.equal(canStart(10, 1000), false); // sekundiga 10 kadr: 35 tasi yana 3,5 s
assert.equal(canStart(32, 3200), true);
assert.equal(canStart(BUILT + 1, 60000), true); // hammasi shu yerda

// xato parol: eshik turgan joyidan yopiladi, oxirgi kadrgacha uzilmaydi; kadrlar kelmagan bo'lsa yorishish teskari
const ALL = END + DENIED + 1, first = (pos) => denyFrames(pos, ALL)[0] - END - 1;
assert.deepEqual([first(LIT), first(END), first(BUILT)], [0, 0, 6]);
for (let p = BUILT; p < LIT; p += 1) assert.ok(first(p) >= first(p + 1), `ochiqroq eshik ko'proq yopiladi: ${p}`);
const seq = denyFrames(LIT, ALL);
assert.deepEqual([seq.length, seq.at(-1)], [DENIED, END + DENIED]);
assert.deepEqual(denyFrames(BUILT + 5, ALL - 1), [BUILT + 3, BUILT + 1, BUILT]);
assert.deepEqual(denyFrames(BUILT, END), []);

for (const name of ['login-wide', 'login-phone']) {
  let n = 0;
  const rest = takeFrames(new Uint8Array(fs.readFileSync(new URL(`../client/src/assets/${name}.film`, import.meta.url))), (f) => {
    assert.equal(Buffer.from(f.subarray(8, 12)).toString(), 'WEBP'); n += 1;
  });
  assert.deepEqual([n, rest.length], [ALL, 0], name);
}
console.log('OK');

// kirish yorug'ligi: boshida yopiq (teshik nuqta), nuqtalar soni doim bir xil — aks holda brauzer orasini chizmaydi
{
  const { hexHole } = await import('../client/src/components/light.js');
  const points = (s) => s.split(',').length;
  assert.equal(points(hexHole(390, 664, 0, -60)), points(hexHole(390, 664, 500, 0)));
  assert.ok(hexHole(390, 664, 0, 0).endsWith('195.0px 332.0px)'));
  assert.ok(hexHole(100, 100, 50, 0).includes('50.0px 0.0px')); // uchi tepada — belgidagidek
}
