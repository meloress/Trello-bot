// Qo'lda ball: manba, tahrirlash mumkinligi, ball va sabab tekshiruvi. node tests/test_ball.js
const assert = require('assert');
const { sourceOf, editable, checkScore, checkNote, manualReason, editedReason } = require('../src/ball');

assert.strictEqual(sourceOf('Checklist: 3 savol'), 'checklist');
assert.strictEqual(sourceOf('Vazifa: #5'), 'vazifa');
assert.strictEqual(sourceOf("Qo'lda: yaxshi ish"), 'manual');
assert.strictEqual(sourceOf('Zakaz 2600: 30 soat kech'), 'trello');
assert.strictEqual(sourceOf(manualReason('bonus')), 'manual');

assert.strictEqual(editable('Vazifa: #5'), false);
assert.strictEqual(editable('Checklist: x'), false);
assert.strictEqual(editable('Zakaz 2600'), true);
assert.strictEqual(editable("Qo'lda: x"), true);

assert.strictEqual(checkScore('5', false), 5);
assert.strictEqual(checkScore('-1,5', false), -1.5);
assert.strictEqual(checkScore('−2', false), -2);
assert.strictEqual(checkScore(0.25, false), 0.25);
assert.strictEqual(checkScore('1.234', false), null);
assert.strictEqual(checkScore('0', false), null);
assert.strictEqual(checkScore('0', true), 0);
assert.strictEqual(checkScore('', true), null);
assert.strictEqual(checkScore(null, true), null);
assert.strictEqual(checkScore('abc', false), null);
assert.strictEqual(checkScore('1001', false), null);
assert.strictEqual(checkScore('-1000', false), -1000);

assert.strictEqual(checkNote('  ok  '), null);
assert.strictEqual(checkNote('  yaxshi   ish '), 'yaxshi ish');
assert.strictEqual(checkNote('x'.repeat(301)), null);
assert.strictEqual(checkNote(undefined), null);

const r = editedReason('Zakaz 2600: kech', -3, -1.5, 'kechikish sababi zavodda');
assert.ok(r.startsWith('Zakaz 2600: kech'));
assert.ok(r.includes('−3 → −1,5'));
assert.strictEqual(sourceOf(editedReason(manualReason('a b c'), 2, 3, 'xato')), 'manual');

console.log('test_ball OK');
