require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const store = require('../whatsapp/store');
const status = require('../whatsapp/status');
const statuspost = require('../whatsapp/statuspost');

test('two likes on a status repost it once; one like does not', async () => {
  const posted = [];
  const real = statuspost.post;
  statuspost.post = async (sock, content) => { posted.push(content); return { parts: 1, people: 1 }; };
  store.updateStatusCfg((c) => { c.repostOnLike = true; });
  const sock = { user: { id: '27899999999:1@s.whatsapp.net' }, sendMessage: async () => ({}) };
  const now = Math.floor(Date.now() / 1000);
  await status.handleStatus(sock, { key: { remoteJid: 'status@broadcast', id: 'S1', participant: '2348011112222@s.whatsapp.net' }, message: { conversation: 'hello' }, messageTimestamp: now });
  const like = (id, text) => status.handleStatus(sock, { key: { remoteJid: 'status@broadcast', id, fromMe: true }, message: { reactionMessage: { key: { remoteJid: 'status@broadcast', id: 'S1' }, text } } });
  const settle = () => new Promise((r) => setTimeout(r, 30));
  await like('r1', '💚'); await like('r1', '💚'); await like('r2', ''); await settle();
  assert.equal(posted.length, 0);
  await like('r3', '💚'); await settle();
  await like('r4', '💚'); await like('r5', '💚'); await settle();
  assert.deepEqual(posted, [{ text: 'hello' }]);
  store.updateStatusCfg((c) => { c.repostOnLike = false; });
  statuspost.post = real;
});
