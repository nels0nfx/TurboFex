require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const log = require('../core/dashlog');
const cmd = require('../commands/dashboard');

test('the dashboard log keeps the action kind, time and result only, newest first, and skips sign-in codes', () => {
  log.clear();
  assert.deepStrictEqual(log.recent(), []);
  log.add('signin.code', true);
  log.add('settings.set', true);
  log.add('restart', false);
  const r = log.recent();
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].type, 'restart');
  assert.strictEqual(r[0].ok, false);
  assert.deepStrictEqual(Object.keys(r[0]).sort(), ['ok', 't', 'type']);
});

test('the log is capped at 30', () => {
  log.clear();
  for (let i = 0; i < 45; i++) log.add('x' + i, true);
  assert.strictEqual(log.recent(100).length, log.MAX);
  assert.strictEqual(log.recent(1)[0].type, 'x44');
});

test('.dashboard log lists the actions, and says so when there are none', async () => {
  let out = '';
  const ctx = { args: ['log'], reply: async (t) => { out = t; }, prefix: '.', isGroup: false, config: {}, sock: {} };
  log.clear(); await cmd.run(ctx);
  assert.match(out, /Nothing yet/);
  log.add('restart', true); await cmd.run(ctx);
  assert.match(out, /restart.*✅/);
  assert.ok(!/signin/.test(out));
  log.clear();
});
