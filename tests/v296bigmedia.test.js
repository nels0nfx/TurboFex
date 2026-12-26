// v2.9.6: big videos are saved (deleted messages and statuses), and a TikTok refusal is explained plainly.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const baileys = require('../core/baileys');
const store = require('../whatsapp/store');
const watchers = require('../whatsapp/watchers');
const status = require('../whatsapp/status');
const cache = require('../whatsapp/msgcache');
const ytdlp = require('../core/ytdlp');

const BIG = Buffer.alloc(30 * 1024 * 1024, 1);
const fetched = [];
baileys.setForTests({ downloadMediaMessage: async (m) => { fetched.push(m.key.id); return BIG; } });
const mkSock = () => { const sent = []; return { sent, user: { id: '111:1@s.whatsapp.net' }, sendMessage: async (to, c) => sent.push(c) }; };

test('a deleted video bigger than what is kept on arrival is fetched and sent', async () => {
  store.updateWatch('delete', (c) => { c.mode = 'all'; });
  const sock = mkSock();
  const from = '222@s.whatsapp.net';
  await watchers.run(sock, { key: { remoteJid: from, id: 'BIG1' }, message: { videoMessage: { fileLength: BIG.length, mimetype: 'video/mp4' } } });
  assert.deepStrictEqual(fetched, [], 'not downloaded on arrival');
  await watchers.run(sock, { key: { remoteJid: from, id: 'x' }, message: { protocolMessage: { type: 0, key: { id: 'BIG1' } } } });
  const copy = sock.sent.find((c) => c.video);
  assert.ok(copy, 'the video is sent');
  assert.strictEqual(copy.video.length, BIG.length);
  assert.ok(!copy.caption.includes('could not be saved'));
});

test('a status with a 30 MB video is saved', async () => {
  const sock = mkSock();
  await status.saveStatus(sock, { key: { remoteJid: 'status@broadcast', id: 'S1' }, message: { videoMessage: {} } }, '111@s.whatsapp.net', '222@s.whatsapp.net');
  assert.strictEqual(sock.sent[0].video.length, BIG.length);
});

test('going over the memory limit drops old files, not their messages', () => {
  const half = Buffer.alloc(20 * 1024 * 1024);
  cache.remember('a', { kind: 'video', text: 'first', buffer: half });
  cache.remember('b', { kind: 'video', buffer: half });
  assert.strictEqual(cache.get('a').text, 'first');
  assert.strictEqual(cache.get('a').buffer, undefined);
  assert.ok(cache.get('b').buffer);
});

test('TikTok refusing a video is said plainly, without the tool text', () => {
  const raw = 'ERROR: [TikTok] 7721362556241300756: Video not available, status code 10231; please report this issue on https://github.com/yt-dlp';
  assert.strictEqual(ytdlp.classify(raw), 'REFUSED');
  const said = ytdlp.explain(Object.assign(new Error(raw), { code: 'REFUSED' }), { isOwner: true, prefix: '.', what: 'that link' });
  assert.match(said, /would not give me this video/);
  assert.ok(!/github|10231|ERROR/.test(said));
  assert.ok(!/github|ERROR:/.test(ytdlp.explain(new Error('ERROR: odd; please report this issue on https://github.com/x'), { isOwner: true })));
});
