// v2.9.4: the owner can pick one of 15 letter styles; links, commands, tags and codes stay as written.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fonts = require('../core/fonts');
const store = require('../whatsapp/store');
const cmd = require('../commands/font');

test('there are 15 styles and each one changes letters but not digits', () => {
  assert.strictEqual(fonts.STYLES.length, 15);
  const all = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const seen = new Set();
  for (const [key] of fonts.STYLES) {
    const out = fonts.apply(all, key);
    assert.notStrictEqual(out, all, key);
    assert.ok(!/\p{Cn}/u.test(out), key + ' has no missing letters');
    assert.strictEqual([...out].length, 52, key);
    assert.strictEqual(fonts.apply('12 345', key), '12 345');
    seen.add(out);
  }
  assert.strictEqual(seen.size, 15);
});

test('things that must keep working are not restyled', () => {
  const keep = ['https://example.com/a?b=c', 'www.site.org', 'me@mail.com', '@2348012345678', '`code here`', '```block```', '/sticker', 'TFX-K7M2-9QXA', 'turbofex.duckdns.org'];
  for (const k of keep) assert.ok(fonts.apply(`see ${k} now`, 'bold', '/').includes(k), k);
  assert.strictEqual(fonts.apply('hello', 'nothing'), 'hello');
});

test('the font command lists, sets and turns off', async () => {
  const said = [];
  const run = (args) => cmd.run({ args, reply: async (t) => said.push(t), prefix: '/' });
  await run([]); assert.match(said.pop(), /15\. /);
  await run(['3']); assert.strictEqual(store.getFont(), 'bolditalic');
  await run(['small', 'caps']); assert.strictEqual(store.getFont(), 'smallcaps');
  await run(['off']); assert.strictEqual(store.getFont(), '');
});
