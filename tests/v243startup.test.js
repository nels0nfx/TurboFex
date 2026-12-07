require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('a restart nobody wrote a note for still leaves one, so the owner hears the bot is back', async () => {
  const bootnote = require('../core/bootnote');
  bootnote.clear();
  const realExit = process.exit; process.exit = () => {};
  try {
    require('../core/restart').restartBot(10);
    const n = bootnote.peek();
    assert.ok(n && n.type === 'restart');
    bootnote.write({ type: 'update', chat: 'x@s.whatsapp.net', from: '1', to: '2' });
    require('../core/restart').restartBot(10);
    assert.equal(bootnote.peek().type, 'update', 'an existing note is kept');
    await new Promise((r) => setTimeout(r, 2500)); // both restarts have run their (stubbed) exit
  } finally { process.exit = realExit; bootnote.clear(); }
});

test('link previews: the first minutes after a start get a longer budget, a failure is only remembered for a minute', async () => {
  const lp = require('../core/linkpreview');
  assert.equal(typeof lp.prime, 'function');
  lp.cache.clear();
  const out = await lp.getUrlInfo('see http://127.0.0.1:1/x', {}, undefined, 300); // nothing listens there: no preview, no crash
  assert.equal(out, undefined);
  const hit = lp.cache.get('http://127.0.0.1:1/x');
  assert.ok(hit && hit.value === null);
  const src = fs.readFileSync(path.join(__dirname, '../core/linkpreview.js'), 'utf8');
  assert.ok(/startupBudget/.test(src) && /: 60000\)/.test(src));
});

test('the connection retries the restart note and prepares the link cards of the welcome message', () => {
  const src = fs.readFileSync(path.join(__dirname, '../whatsapp/connection.js'), 'utf8');
  assert.ok(/linkpreview\.prime\(/.test(src));
  assert.ok(/i < 5 && alive\(\)/.test(src));
});
