require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const store = require('../whatsapp/store');
const i18n = require('../core/i18n');
const cmd = require('../commands/grouplang');

const G = '120363000000000099@g.us';
const run = async (...args) => { let out = ''; await cmd.run({ jid: G, args, reply: async (t) => { out = t; }, prefix: '.' }); return out; };

test('a group picks its own language, and goes back to the bot language with auto', async () => {
  assert.strictEqual(store.getGroup(G).lang, null);
  assert.match(await run('french'), /Français/);
  assert.strictEqual(store.getGroup(G).lang, 'fr');
  assert.match(await run('zz'), /do not know that language/);
  assert.strictEqual(store.getGroup(G).lang, 'fr', 'a wrong word changes nothing');
  assert.match(await run('auto'), /bot's language/);
  assert.strictEqual(store.getGroup(G).lang, null);
});

test('the handler passes the group language to the translator for replies and styled text', () => {
  const src = fs.readFileSync(path.join(__dirname, '../whatsapp/handler.js'), 'utf8');
  assert.strictEqual((src.match(/i18n\.translate\([^)]*groupLang \|\| undefined(?:, prefix)?\)/g) || []).length, 2);
  assert.notStrictEqual(i18n.translate('Please give the number with its country code.', 'fr'), 'Please give the number with its country code.');
  assert.strictEqual(i18n.translate('hello', undefined), 'hello');
});
