'use strict';
// Action GIFs: the right one is fetched and turned into a video, a broken source never stops the command.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const gifs = require('../core/gifs');

const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(300, 1)]);
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(900, 1)]);
const api = (urls) => new Response(JSON.stringify({ results: urls.map((url) => ({ url })) }), { status: 200 });
const fileOf = (b) => new Response(b, { status: 200, headers: { 'content-length': String(b.length) } });

test('the animation of the action is fetched, converted and returned', async () => {
  const asked = [];
  const r = await gifs.get('slap', { fetchFn: async (u) => { asked.push(u); return /nekos\.best\/api/.test(u) ? api(['https://nekos.best/x/1.gif']) : fileOf(gif); }, convert: async () => mp4 });
  assert.ok(r && r.video);
  assert.match(asked[0], /\/v2\/slap/);
});

test('a different one is used next time', async () => {
  const fetchFn = async (u) => (/nekos\.best\/api/.test(u) ? api(['https://nekos.best/x/a.gif', 'https://nekos.best/x/b.gif']) : fileOf(gif));
  const used = [];
  const spy = async (u) => { if (!/api/.test(u)) used.push(u); return fetchFn(u); };
  await gifs.get('kiss', { fetchFn: spy, convert: async () => mp4 });
  await gifs.get('kiss', { fetchFn: spy, convert: async () => mp4 });
  assert.notEqual(used[0], used[1]);
});

test('problems give nothing, never an error', async () => {
  assert.equal(await gifs.get('slap', { fetchFn: async () => { throw new Error('offline'); }, convert: async () => mp4 }), null);
  assert.equal(await gifs.get('slap', { fetchFn: async () => new Response('', { status: 500 }), convert: async () => mp4 }), null);
  assert.equal(await gifs.get('slap', { fetchFn: async (u) => (/api/.test(u) ? api(['https://nekos.best/x/1.gif']) : fileOf(Buffer.from('not a gif'.repeat(40)))), convert: async () => mp4 }), null);
  assert.equal(await gifs.get('slap', { fetchFn: async (u) => (/api/.test(u) ? api(['https://nekos.best/x/1.gif']) : fileOf(gif)), convert: async () => { throw new Error('no ffmpeg'); } }), null);
  assert.equal(await gifs.get('slap', { fetchFn: async (u) => (/api/.test(u) ? api(['http://insecure/1.gif']) : fileOf(gif)), convert: async () => mp4 }), null, 'only https');
  assert.equal(await gifs.get('unknownaction'), null);
});

test('hug, slap and kiss still answer with text when no animation can be made', async () => {
  const cmd = require('../whatsapp/handler').resolveCommand('slap');
  const out = [];
  const real = global.fetch;
  global.fetch = async () => { throw new Error('offline'); };
  try {
    await cmd.run({ reply: async (t) => out.push(t), sock: { sendMessage: async () => { throw new Error('no'); }, user: { id: '1:1@s.whatsapp.net' } }, jid: 'g@g.us', msg: { key: { remoteJid: 'g@g.us', participant: 'a@s.whatsapp.net' }, message: { extendedTextMessage: { text: '.slap @b', contextInfo: { mentionedJid: ['27822222222@s.whatsapp.net'] } } } }, args: [], prefix: '.', myJid: '27811111111@s.whatsapp.net' });
  } finally { global.fetch = real; }
  assert.ok(out.join('').length > 10);
});
