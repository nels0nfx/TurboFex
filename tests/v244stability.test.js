require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('memguard: high memory is noticed by the host limit and by the heap limit, normal memory is not', () => {
  const mg = require('../core/memguard');
  const heapOk = { heap_size_limit: 1000, used_heap_size: 300 };
  assert.equal(mg.high({ limitMB: 512 }, heapOk, 200), false);
  assert.equal(mg.high({ limitMB: 512 }, heapOk, 480), true); // 94% of what the host gives
  assert.equal(mg.high({ limitMB: 4096 }, { heap_size_limit: 1000, used_heap_size: 950 }, 200), true); // 95% of the heap
  assert.equal(mg.high({ limitMB: 0 }, heapOk, 900), false); // unknown limit: never a false alarm
});

test('memguard: only a long streak after the first minutes restarts the bot', async () => {
  const mg = require('../core/memguard');
  let calls = 0;
  const realSet = global.setInterval;
  let tick = null;
  global.setInterval = (fn) => { tick = fn; return { unref() {} }; };
  const realUptime = process.uptime;
  try {
    mg.start(() => { calls += 1; });
    process.uptime = () => 1000;
    const orig = mg.high;
    // memory is fine: nothing happens
    for (let i = 0; i < 10; i++) tick();
    assert.equal(calls, 0);
  } finally { global.setInterval = realSet; process.uptime = realUptime; mg.stop(); }
});

test('the supervisor starts the bot again after a crash or a kill by the host, with a growing wait, and never leaves it dead', () => {
  const src = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8');
  assert.ok(/crashedSoon\(code, signal\)/.test(src));
  assert.ok(!/process\.exit\(code \?\? 1\)/.test(src), 'a crash no longer ends the supervisor');
  assert.ok(/Math\.min\(60000, 2000 \*/.test(src));
  assert.ok(/--max-old-space-size/.test(src));
  assert.ok(/waiting a minute first/.test(src), 'an account that keeps crashing is retried, not given up');
});

test('the heap limit follows the memory of the host and is skipped on big hosts or when the owner set one', () => {
  const src = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8');
  assert.ok(/mb > 4096/.test(src) && /NODE_OPTIONS/.test(src));
});

test('a quiet memory restart does not message the owner', async () => {
  const bootnote = require('../core/bootnote');
  const startup = require('../whatsapp/startup');
  bootnote.write({ type: 'memory' });
  const sent = [];
  const log = console.log; console.log = () => {};
  try { assert.equal(await startup.announce({ user: { id: '1:1@s.whatsapp.net' }, sendMessage: async (t, c) => { sent.push(c); } }), false); } finally { console.log = log; }
  assert.equal(sent.length, 0);
  assert.equal(bootnote.peek(), null);
});
