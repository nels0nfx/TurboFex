'use strict';
// dmall: an admin sends one private message to every member, after a preview and a confirmation, and nobody gets it twice.
process.env.TURBOFEX_FAST = '1';
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const baileys = require('../core/baileys');
const store = require('../whatsapp/store');
const handler = require('../whatsapp/handler');

baileys.setForTests({});
console.error = () => {};

const OWNER = '27800000001@s.whatsapp.net';
const BOT = '27899999999@s.whatsapp.net';
const M1 = '27811111111@s.whatsapp.net';
const M2 = '27822222222@s.whatsapp.net';
const ADMIN2 = '27833333333@s.whatsapp.net';
const G = '120363000000000555@g.us';
const sent = [];
const sock = {
  user: { id: '27899999999:1@s.whatsapp.net', lid: '999888777:1@lid' },
  sendMessage: async (j, c) => { sent.push({ j, c }); return { key: { id: `K${sent.length}` } }; },
  groupMetadata: async (j) => ({ id: j, subject: 'Test Club', participants: [{ id: OWNER, admin: 'admin' }, { id: BOT, admin: 'admin' }, { id: ADMIN2, admin: 'admin' }, { id: M1 }, { id: M2 }] }),
  sendPresenceUpdate: async () => {}, presenceSubscribe: async () => {}, readMessages: async () => {},
};
let n = 0;
const gm = (t, who) => ({ key: { remoteJid: G, participant: who, id: `D${++n}`, fromMe: false }, message: { conversation: t }, messageTimestamp: Math.floor(Date.now() / 1000) });
const say = async (t, who) => { sent.length = 0; await handler.handleMessage(sock, gm(t, who)); await handler.idle(); await new Promise((r) => setTimeout(r, 80)); return sent.slice(); };
const texts = (list) => list.map((x) => x.c.text || '').join(' | ');

test('a member cannot use dmall, in public mode too', async () => {
  store.setMode('public');
  const out = await say('.dmall hello everyone', M1);
  assert.equal(out.length, 1, 'one short line and nothing sent');
  assert.match(out[0].c.text, /only\.$/);
  assert.equal(out.filter((x) => !/only\.$/.test(x.c.text || '')).length, 0, 'no message to members');
  assert.equal((await say('.dmall confirm', M1)).filter((x) => !/only\.$/.test(x.c.text || '')).length, 0);
});

test('an admin previews, confirms, and every other member gets the message once', async () => {
  store.setMode('public');
  let out = await say('.dmall The meeting moved to 8 pm', ADMIN2);
  assert.match(texts(out), /private message to 3 members/);
  assert.equal(out.filter((x) => x.j !== G).length, 0, 'nothing is sent before the confirmation');
  out = await say('.dmall confirm', ADMIN2);
  await new Promise((r) => setTimeout(r, 200));
  const dms = sent.filter((x) => x.j !== G);
  assert.deepEqual(dms.map((x) => x.j).sort(), [OWNER, M1, M2].sort(), 'everybody except the sender and the bot');
  assert.match(dms[0].c.text, /Test Club[\s\S]*The meeting moved to 8 pm/);
  assert.match(texts(sent), /Done\. 3 sent/);
});

test('the same message is not sent to the same people again, and a confirm with nothing waiting does nothing', async () => {
  await say('.dmall The meeting moved to 8 pm', ADMIN2);
  const out = await say('.dmall confirm', ADMIN2);
  assert.match(texts(out), /already received/);
  assert.match(texts(await say('.dmall confirm', ADMIN2)), /Nothing is waiting/);
  await say('.dmall Another note', ADMIN2);
  assert.match(texts(await say('.dmall cancel', ADMIN2)), /Cancelled/);
  assert.match(texts(await say('.dmall confirm', ADMIN2)), /Nothing is waiting/);
});
