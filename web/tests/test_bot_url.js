// Birlashgan bot manzili (manage.js botUrl): bo'lim Trello botga ko'chganda Trello bot + /vazifa|/checklist.
const assert = require('assert');
const { botUrl, BOTS } = require('../src/routes/manage');

const env = { RAILWAY_SERVICE_TRELLO_BOT_URL: 't.app', RAILWAY_SERVICE_VAZIFA_BOT_URL: 'v.app', VAZIFA_INTERNAL_URL: '' };
assert.strictEqual(botUrl(BOTS.trello, env), 'https://t.app');
assert.strictEqual(botUrl(BOTS.vazifa, env), 'https://v.app');           // hali alohida bot
assert.strictEqual(botUrl(BOTS.checklist, env), null);                    // sozlanmagan -> 503
assert.strictEqual(botUrl({ ...BOTS.vazifa, merged: true }, env), 'https://t.app/vazifa');
assert.strictEqual(botUrl({ ...BOTS.checklist, merged: true }, { BOT_INTERNAL_URL: 'http://x/' }), 'http://x/checklist');
assert.strictEqual(botUrl({ ...BOTS.checklist, merged: true }, {}), null);
assert.strictEqual(BOTS.vazifa.secret, 'DATABASE_URL');                  // kalit birlashgandan keyin ham o'sha
console.log('test_bot_url: OK');
