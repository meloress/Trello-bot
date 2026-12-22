// node tests/test_gantt.mjs — zakazlar kalendari (bo'laklar, oraliq) va Ctrl+K qidiruvi.
import assert from 'assert';
import { ganttScale, orderBars, searchHits } from '../client/src/gantt.js';

const now = Date.parse('2026-12-22T12:00:00Z');
const d = (x) => `2026-12-${x}T00:00:00Z`;
const st = (key, real_s, real_e, plan_e, late_days, done = Boolean(real_e)) => ({ key, real_s, real_e, plan_e, late_days, done });
const v = {
  current: 'KROY', stage_late: 2, deadline: '2026-12-30T00:00:00+05:00', start: d('01'),
  stages: [st('KONTROL', d('01'), d('05'), d('03'), 2), st('KROY', d('05'), null, d('20'), null, false), st('RASPIL', null, null, null, null, true), st('SEH', null, null, null, null, false)],
};
let b = orderBars(v, now);
assert.deepStrictEqual(b.map((x) => [x.key, x.kind, x.late, x.track]), [['KONTROL', 'late', true, 0], ['KROY', 'now', true, 0]]); // o'tkazilgan/boshlanmagan chizilmaydi
assert.strictEqual(b[0].cut, Date.parse(d('03'))); // rejadan keyingi qism — kechikish
assert.strictEqual(b[1].e, now); // hozirgi bosqich bugungacha
// bot "kech" demagan bo'lsa reja soatidan ozgina o'tgani ham qizil bo'lmaydi
b = orderBars({ ...v, stages: [st('KONTROL', d('01'), d('05'), '2026-12-04T20:00:00Z', 0)] }, now);
assert.strictEqual(b[0].kind, 'ontime'); assert.strictEqual(b[0].cut, b[0].e);
// reja bosqich boshlanmasdan tugagan — butun bo'lak kech
b = orderBars({ ...v, stages: [st('KONTROL', d('05'), d('08'), d('02'), 6)] }, now);
assert.strictEqual(b[0].cut, b[0].s);
// parallel bosqich (FASAD) — ikkinchi yo'l; rejasi yo'q — 'none'
b = orderBars({ ...v, current: 'SEH', stage_late: 0, stages: [st('RASPIL', d('05'), d('15'), null, null), st('SEH', d('08'), null, null, null, false)] }, now);
assert.deepStrictEqual(b.map((x) => [x.key, x.track, x.kind]), [['RASPIL', 0, 'none'], ['SEH', 1, 'now']]);
// hozirgi bosqich hali boshlanmagan (raspil material kutyapti): reja boshidan bugungacha 'wait', kechikkan qismi bilan
b = orderBars({ ...v, current: 'RASPIL', stage_late: 5, stages: [{ ...st('RASPIL', null, null, d('17'), null, false), plan_s: d('14') }] }, now);
assert.deepStrictEqual([b[0].kind, b[0].s, b[0].cut, b[0].e], ['wait', Date.parse(d('14')), Date.parse(d('17')), now]);
// topshirilgan zakaz yopilgan kunda tugaydi
b = orderBars({ ...v, finished: true, current: null, closed: d('18'), stages: [st('UST', d('15'), null, null, null, false)] }, now);
assert.strictEqual(b[0].e, Date.parse(d('18')));

const s = ganttScale([v], now);
assert.ok(s.from <= Date.parse(d('01')) && s.to > Date.parse(v.deadline));
assert.ok(s.at(now) > 0 && s.at(now) < 100 && s.at(0) === 0 && s.at(now * 2) === 100);
assert.ok(s.ticks.length >= 3 && s.ticks.every((t) => t > s.from && t < s.to));
assert.ok(ganttScale([], now).to > now); // bo'sh ro'yxat yiqitmaydi
assert.ok(ganttScale([{ ...v, start: '2020-01-01T00:00:00Z' }], now).from >= now - 121 * 86400e3); // eski zakaz kalendarni siqib qo'ymaydi

const items = [{ text: '2669 Mahmud aka Tuzel kuxnya' }, { text: "2675 Rovshan aka Yengi O'zbekiston zal" }, { text: 'Mahmudov Ali' }];
assert.deepStrictEqual(searchHits(items, ''), []);
assert.strictEqual(searchHits(items, '2675')[0], items[1]);
assert.strictEqual(searchHits(items, 'ozbekiston zal')[0], items[1]); // tutuq belgisi ahamiyatsiz
assert.strictEqual(searchHits(items, 'o‘zbek').length, 1);
assert.deepStrictEqual(searchHits(items, 'mahmud'), [items[2], items[0]]); // boshidan mos kelgani tepada
assert.deepStrictEqual(searchHits(items, 'mahmud raspil'), []); // har so'z shart
console.log('test_gantt: OK');
