'use strict';
// Anti-call: the owner sets, views and resets the message a caller gets, and the rejected caller really receives it.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const store = require('../whatsapp/store');
const guard = require('../whatsapp/adminguard');
const cmd = require('../commands/anticall');

const run = async (rest) => {
  const out = [];
  await cmd.run({ args: rest.split(/\s+/).filter(Boolean), rest, reply: async (t) => out.push(t), prefix: '.' });
  return out.join('\n');
};
const call = async (from) => {
  const sent = []; let rejected = 0; let blocked = 0;
  const sock = { user: { id: '27899999999:1@s.whatsapp.net' }, rejectCall: async () => { rejected++; }, updateBlockStatus: async () => { blocked++; }, sendMessage: async (to, c) => { sent.push({ to, text: c.text }); } };
  await guard.handleCalls(sock, [{ id: 'c1', from, status: 'offer' }]);
  return { sent, rejected, blocked };
};

test('the owner can view, set and reset the call message', async () => {
  store.setAnticallText('');
  assert.match(await run('message'), /default/);
  assert.match(await run('message I do not take calls. Write to me.'), /Saved/);
  assert.equal(store.getAnticallText(), 'I do not take calls. Write to me.');
  assert.match(await run('message'), /yours[\s\S]*I do not take calls/);
  assert.match(await run('message ' + 'x'.repeat(501)), /too long/);
  assert.match(await run('message reset'), /default/);
  assert.equal(store.getAnticallText(), '');
});

test('a rejected call gets the custom message, or the default one', async () => {
  store.setAnticall('reject');
  store.setAnticallText('Sorry, no calls. Send a message.');
  let r = await call('2348011111111@s.whatsapp.net');
  assert.equal(r.rejected, 1);
  assert.equal(r.sent[0].text, 'Sorry, no calls. Send a message.');
  store.setAnticallText('');
  r = await call('2348022222222@s.whatsapp.net');
  assert.equal(r.sent[0].text, store.DEFAULT_ANTICALL_TEXT);
  store.setAnticall('off');
  r = await call('2348033333333@s.whatsapp.net');
  assert.equal(r.rejected, 0);
  assert.equal(r.sent.length, 0);
});

test('the call message survives a restart', () => {
  store.setAnticallText('Back at 9am. Message me.');
  for (const k of Object.keys(require.cache)) if (/whatsapp[\\/]store\.js$|core[\\/]jsonstore\.js$/.test(k)) delete require.cache[k];
  const reloaded = require('../whatsapp/store');
  assert.equal(reloaded.getAnticallText(), 'Back at 9am. Message me.');
  reloaded.setAnticallText('');
});
