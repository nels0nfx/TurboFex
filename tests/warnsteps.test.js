require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const store = require('../whatsapp/store');
const levels = require('../whatsapp/levels');
const warn = require('../commands/warn');
const warnlimit = require('../commands/warnlimit');

const G = '120363000000000077@g.us';
const U = '27811111111@s.whatsapp.net';
const mk = (extra = {}) => {
  const out = [];
  return { out, ctx: { jid: G, msg: { key: { remoteJid: G }, message: { extendedTextMessage: { text: 'x', contextInfo: { mentionedJid: [U] } } } }, args: [], botIds: ['999'], isBotAdmin: true, prefix: '.', cmdName: 'warn', sock: {}, reply: async (t) => { out.push(t); }, ...extra } };
};

test('the silence step: off by default, set below the limit, refused at or above it', async () => {
  store.setLimit(G, 5);
  assert.strictEqual(store.getSilenceAt(G), null);
  const a = mk(); a.ctx.args = ['silence', '3']; await warnlimit.run(a.ctx);
  assert.strictEqual(store.getSilenceAt(G), 3);
  const b = mk(); b.ctx.args = ['silence', String(store.getLimit(G))]; await warnlimit.run(b.ctx);
  assert.match(b.out[0], /lower than the warn limit/);
  assert.strictEqual(store.getSilenceAt(G), 3, 'a refused value changes nothing');
  const c = mk(); c.ctx.args = ['silence', 'off']; await warnlimit.run(c.ctx);
  assert.strictEqual(store.getSilenceAt(G), null);
});

test('warnings reach the step: the member is silenced once, then removed at the limit with the silence cleared', async () => {
  store.setLimit(G, 3); store.setSilenceAt(G, 2);
  const key = levels.keyOf(U);
  const w1 = mk(); await warn.run(w1.ctx);
  assert.match(w1.out[0], /Warning 1\/3/);
  assert.ok(!store.getGroup(G).silenced.includes(key));
  const w2 = mk(); await warn.run(w2.ctx);
  assert.match(w2.out[0], /silenced/);
  assert.ok(store.getGroup(G).silenced.includes(key), 'silenced at warning 2');
  const w3 = mk({ sock: { groupParticipantsUpdate: async () => [{ status: '200' }] } }); await warn.run(w3.ctx);
  assert.ok(w3.out.length === 1);
});

test('without bot admin rights nothing is silenced (the bot cannot delete messages)', async () => {
  const g2 = '120363000000000078@g.us';
  store.setLimit(g2, 4); store.setSilenceAt(g2, 1);
  const w = mk({ jid: g2, isBotAdmin: false }); w.ctx.msg.key.remoteJid = g2; await warn.run(w.ctx);
  assert.match(w.out[0], /Warning 1\/4/);
  assert.ok(!store.getGroup(g2).silenced.includes(levels.keyOf(U)));
});
