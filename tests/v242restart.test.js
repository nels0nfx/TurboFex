require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

test('a restart saves everything, closes the WhatsApp connection, then exits with the restart code', async () => {
  const connPath = require.resolve('../whatsapp/connection');
  const order = [];
  require.cache[connPath] = { id: connPath, filename: connPath, loaded: true, exports: { closeForRestart: async () => { order.push('closed'); } } };
  const flush = require('../core/flush');
  flush.onFlushSync(() => order.push('saved'));
  const realExit = process.exit;
  let code = null;
  process.exit = (c) => { code = c; order.push('exit'); };
  try {
    const { restartBot, RESTART_CODE } = require('../core/restart');
    restartBot(10);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(code, RESTART_CODE);
    assert.ok(order.indexOf('saved') < order.indexOf('closed') && order.indexOf('closed') < order.indexOf('exit'), order.join(','));
  } finally {
    process.exit = realExit;
    delete require.cache[connPath];
  }
});

test('a restart still happens when the connection cannot be closed', async () => {
  const connPath = require.resolve('../whatsapp/connection');
  require.cache[connPath] = { id: connPath, filename: connPath, loaded: true, exports: { closeForRestart: async () => { throw new Error('boom'); } } };
  const realExit = process.exit;
  let code = null;
  process.exit = (c) => { code = c; };
  try {
    require('../core/restart').restartBot(10);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(code, 42);
  } finally {
    process.exit = realExit;
    delete require.cache[connPath];
  }
});
