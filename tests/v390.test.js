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

test('saving on like and saving on reply are switched separately', async () => {
  const cmd = require('../commands/statuscmds').find((c) => c.name === 'savestatus');
  const run = (...args) => cmd.run({ args, reply: async () => {}, prefix: '.' });
  await run('reply', 'on');
  assert.deepEqual([store.statusCfg().replySave, store.statusCfg().saveOnLike], [true, false]);
  await run('like', 'on'); await run('reply', 'off');
  assert.deepEqual([store.statusCfg().replySave, store.statusCfg().saveOnLike], [false, true]);
});

test('a like that arrives under the poster chat is still recognised', () => {
  const like = { key: { remoteJid: '2348011112222@s.whatsapp.net', fromMe: true, id: 'x' }, message: { reactionMessage: { key: { remoteJid: 'status@broadcast', id: 'S9' }, text: '💚' } } };
  assert.equal(status.isOwnStatusLike(like), true);
  assert.equal(status.isOwnStatusLike({ key: { fromMe: false }, message: like.message }), false);
});

test('several football leagues are switched in one command', async () => {
  const football = require('../whatsapp/football');
  const cmd = require('../commands/football');
  const run = (...args) => cmd.run({ jid: 'multi@g.us', args, reply: async () => {}, prefix: '.' });
  await run('on', 'epl', 'laliga,', 'ucl');
  assert.deepEqual(football.leaguesOf('multi@g.us'), ['epl', 'laliga', 'ucl']);
  await run('off', 'epl', 'ucl');
  assert.deepEqual(football.leaguesOf('multi@g.us'), ['laliga']);
  await run('on', 'epl', 'nothing');
  assert.deepEqual(football.leaguesOf('multi@g.us'), ['laliga']);
  await run('off');
  assert.deepEqual(football.leaguesOf('multi@g.us'), []);
});

test('the match list shows the date and time', () => {
  const football = require('../whatsapp/football');
  const line = football.listLine({ date: '2026-12-31T19:30Z', state: 'pre', home: 'Arsenal', away: 'Chelsea' });
  assert.match(line, /31 Dec, \d{1,2}:30 [AP]M\nArsenal vs Chelsea/);
});

test('a picture or video status is reposted even after a key packet with the same id', async () => {
  require('../core/baileys').setForTests({ downloadMediaMessage: async () => Buffer.from('MEDIA') });
  const posted = [];
  const real = statuspost.post;
  statuspost.post = async (sock, content) => { posted.push(content); return { parts: 1, people: 1 }; };
  store.updateStatusCfg((c) => { c.repostOnLike = true; });
  const sock = { user: { id: '27899999999:1@s.whatsapp.net' }, sendMessage: async () => ({}) };
  const who = '2348011112222@s.whatsapp.net';
  const send = (id, message, fromMe = false) => status.handleStatus(sock, { key: { remoteJid: 'status@broadcast', id, participant: who, fromMe }, message, messageTimestamp: Math.floor(Date.now() / 1000) });
  for (const [id, kind] of [['P1', 'image'], ['V1', 'video']]) {
    await send(id, { [`${kind}Message`]: { caption: kind, mimetype: `${kind}/x` } });
    await send(id, { senderKeyDistributionMessage: {}, messageContextInfo: {} });
    for (const n of [1, 2]) await send(`${id}-like${n}`, { reactionMessage: { key: { remoteJid: 'status@broadcast', id }, text: '💚' } }, true);
    await new Promise((r) => setTimeout(r, 30));
  }
  assert.deepEqual(posted.map((c) => Object.keys(c)[0]), ['image', 'video']);
  store.updateStatusCfg((c) => { c.repostOnLike = false; });
  statuspost.post = real;
});
