// node tests/test_analytics.js — davr filtri (Toshkent kuni) qoidalari.
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://unused';
const assert = require('assert');
const { parseRange, prevRange } = require('../src/routes/analytics');

// 2026-12-05 21:30 UTC = 2026-12-06 02:30 Toshkent -> joriy oy Toshkent bo'yicha
const lateNight = new Date('2026-12-05T21:30:00Z');
assert.deepStrictEqual(parseRange({}, lateNight), { from: '2026-12-01', to: '2026-12-06' });
// 1-kuni Toshkentda, UTC'da hali o'tgan oy
assert.deepStrictEqual(parseRange({}, new Date('2026-11-30T20:00:00Z')), { from: '2026-12-01', to: '2026-12-01' });
// to'g'ri qiymatlar o'zgarmaydi, teskarisi almashtiriladi
assert.deepStrictEqual(parseRange({ from: '2026-11-01', to: '2026-11-30' }), { from: '2026-11-01', to: '2026-11-30' });
assert.deepStrictEqual(parseRange({ from: '2026-11-30', to: '2026-11-01' }), { from: '2026-11-01', to: '2026-11-30' });
// SQL'ga noto'g'ri qiymat o'tmaydi
assert.deepStrictEqual(parseRange({ from: "2026-11-01'; drop", to: 'x' }, lateNight), { from: '2026-12-01', to: '2026-12-06' });
assert.deepStrictEqual(parseRange({ from: '2026-13-45', to: '2026-11-30' }, lateNight), { from: '2026-12-01', to: '2026-12-06' });
// faqat sof YYYY-MM-DD (vaqt qo'shilgani ham rad)
assert.deepStrictEqual(parseRange({ from: '2026-11-01T05:00', to: '2026-11-30' }, lateNight), { from: '2026-11-30', to: '2026-12-01' });
// oldingi davr — shu uzunlikda, darhol oldin (oy chegarasidan o'tadi)
assert.deepStrictEqual(prevRange(['2026-12-01', '2026-12-06']), ['2026-11-25', '2026-11-30']);
assert.deepStrictEqual(prevRange(['2026-12-01', '2026-12-31']), ['2026-10-31', '2026-11-30']);
assert.deepStrictEqual(prevRange(['2026-03-01', '2026-03-01']), ['2026-02-28', '2026-02-28']);
console.log('test_analytics: OK');
