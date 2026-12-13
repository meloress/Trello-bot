// Birlashgan bot manzili (manage.js botUrl): bo'lim Trello botga ko'chganda Trello bot + /vazifa|/checklist.
const assert = require('assert');
const { botUrl, BOTS } = require('../src/routes/manage');

const env = { RAILWAY_SERVICE_TRELLO_BOT_URL: 't.app', RAILWAY_SERVICE_VAZIFA_BOT_URL: 'v.app', VAZIFA_INTERNAL_URL: '' };
assert.strictEqual(botUrl(BOTS.trello, env), 'https://t.app');
assert.strictEqual(botUrl({ ...BOTS.vazifa, merged: false }, env), 'https://v.app');      // alohida bot bo'lsa
assert.strictEqual(botUrl({ ...BOTS.checklist, merged: false }, env), null);               // sozlanmagan -> 503
// 2026-12-12: ikkala bo'lim Trello botga ko'chdi (bot/utils/sections.py bayroqlari bilan bir commit'da)
assert.strictEqual(botUrl(BOTS.vazifa, env), 'https://t.app/vazifa');
assert.strictEqual(botUrl(BOTS.checklist, env), 'https://t.app/checklist');
assert.strictEqual(botUrl({ ...BOTS.vazifa, merged: true }, env), 'https://t.app/vazifa');
assert.strictEqual(botUrl({ ...BOTS.checklist, merged: true }, { BOT_INTERNAL_URL: 'http://x/' }), 'http://x/checklist');
assert.strictEqual(botUrl({ ...BOTS.checklist, merged: true }, {}), null);
assert.strictEqual(BOTS.vazifa.secret, 'WEB_SESSION_SECRET');            // baza paroli almashsa ham kalit o'zgarmaydi (audit H-1)
console.log('test_bot_url: OK');
