require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const buttons = require('../whatsapp/buttonmode');
const { getText } = require('../whatsapp/utils');

const tap = (stanzaId, selectedId) => ({ message: { templateButtonReplyMessage: { selectedId, contextInfo: { stanzaId } } } });

test('text is the default, buttons only when on, and only our own taps run', async () => {
  const sent = [];
  const ctx = { jid: 'a@s.whatsapp.net', reply: async (t) => sent.push(t), sock: { sendMessage: async (j, c) => { sent.push(c); return { key: { id: 'OURS' } }; } } };
  const content = { replyButtons: { body: 'x', buttons: [{ id: '.ping', text: 'Ping' }] } };
  await buttons.reply(ctx, content, 'plain');
  assert.strictEqual(sent.pop(), 'plain');
  buttons.setOn(true);
  await buttons.reply(ctx, content, 'plain');
  assert.strictEqual(sent.pop(), content);
  assert.strictEqual(getText(tap('OURS', '.ping')), '.ping');
  assert.strictEqual(getText(tap('OTHER', '.ping')), '');
  assert.strictEqual(getText(tap('OURS', '.restart')), '');
  ctx.sock.sendMessage = async () => { throw new Error('no'); };
  await buttons.reply(ctx, content, 'plain');
  assert.strictEqual(sent.pop(), 'plain');
  buttons.setOn(false);
});
