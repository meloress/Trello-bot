// 3D buyumlar: kodda so'ralgan har nom chizilgan bo'lsin va kichik atlas katakchalari soni mos tushsin (yangi buyum qo'shib,
// pack3d.py'ni hammasi bilan qayta yurgizish unutilsa — menyuda boshqa narsaning rasmi chiqadi, xato esa bermaydi).
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '../client/src');
const dir = path.join(src, 'assets/obj');
const names = fs.readdirSync(dir).filter((f) => f.endsWith('.webp') && f !== 'small.webp').map((f) => f.slice(0, -5)).sort();
/** WebP o'lchami (VP8X sarlavhasi — shaffof rasmlar shunday yoziladi). */
const size = (f) => {
  const b = fs.readFileSync(path.join(dir, f));
  const at = b.toString('latin1', 12, 16);
  if (at === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  assert.equal(at, 'VP8L', `${f}: ${at}`);
  const v = b.readUInt32LE(21);
  return [1 + (v & 0x3fff), 1 + ((v >>> 14) & 0x3fff)];
};

const files = ['App.jsx', ...['components', 'pages'].flatMap((d) => fs.readdirSync(path.join(src, d)).map((f) => `${d}/${f}`))].filter((f) => f.endsWith('.jsx'));
const code = files.map((f) => fs.readFileSync(path.join(src, f), 'utf8')).join('\n');
const used = new Set([...code.matchAll(/\bobj(?::|=)\s*['"]([\w-]+)['"]/g), ...code.matchAll(/<Obj name=['"]([\w-]+)['"]/g)].map((m) => m[1]));
for (const m of code.matchAll(/(?:\bobj=|<Obj name=)\{[^}]*\? '([\w-]+)' : '([\w-]+)'\}/g)) { used.add(m[1]); used.add(m[2]); }
for (const m of code.match(/STAGE_OBJ = \{([^}]*)\}/)[1].matchAll(/'([\w-]+)'/g)) used.add(m[1]);
assert.ok(used.size >= 24, `kodda topilgan buyumlar kam: ${used.size}`);
for (const n of used) assert.ok(names.includes(n), `"${n}" chizilmagan`);

const [w, h] = size('small.webp');
assert.equal(w, 7 * 112);
assert.equal(h / 112, Math.ceil(names.length / 7), 'small.webp eski: pack3d.py obj ni hamma buyum bilan qayta yurgizing');
for (const n of names) { const [a, b] = size(`${n}.webp`); assert.equal(a, b * 25, `${n}: 25 kadr emas`); }
console.log('OK', names.length, 'buyum,', used.size, 'tasi ishlatilgan');
