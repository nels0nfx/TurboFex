'use strict';
// X / Twitter downloads: every usual link form is understood, the file is checked before it is sent, failures are never reported as success.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const x = require('../core/xmedia');

console.error = () => {};
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(2000, 1)]);
const jpg = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(500, 2)]);
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
const file = (b, status = 200) => new Response(b, { status, headers: { 'content-length': String(b.length) } });

test('all the usual link forms give the post id', () => {
  for (const l of ['https://x.com/jack/status/20', 'https://x.com/jack/status/1234567890123456789?s=20&t=abc', 'https://twitter.com/jack/status/1234567890123456789/video/1',
    'https://mobile.twitter.com/jack/status/1234567890123456789', 'https://x.com/i/status/1234567890123456789', 'https://x.com/i/web/status/1234567890123456789', 'x.com/jack/status/1234567890123456789', 'https://fxtwitter.com/jack/status/1234567890123456789']) {
    if (l.endsWith('/20')) assert.equal(x.parse(l), null, 'ids this short are not posts'); else assert.equal(x.parse(l).id, '1234567890123456789', l);
  }
  assert.equal(x.parse('https://example.com/jack/status/1234567890123456789'), null);
  assert.equal(x.parse('https://x.com/jack'), null);
});

test('a video post: the mp4 is downloaded, checked and returned', async () => {
  const fetchFn = async (url) => (url.includes('fxtwitter') ? json({ code: 200, tweet: { text: 'hello', author: { name: 'Jack' }, media: { videos: [{ url: 'https://video.twimg.com/a.mp4', type: 'video' }] } } }) : file(mp4));
  const r = await x.get('https://x.com/jack/status/1234567890123456789', fetchFn);
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'video');
  assert.equal(r.author, 'Jack');
  assert.ok(x.isMp4(r.buffer));
});

test('a GIF is sent as a looping video, a picture-only post gives the picture', async () => {
  let r = await x.get('https://x.com/a/status/1234567890123456789', async (u) => (u.includes('fxtwitter') ? json({ tweet: { media: { videos: [{ url: 'https://video.twimg.com/g.mp4', type: 'gif' }] } } }) : file(mp4)));
  assert.equal(r.gif, true);
  r = await x.get('https://x.com/a/status/1234567890123456789', async (u) => (u.includes('fxtwitter') ? json({ tweet: { media: { photos: [{ url: 'https://pbs.twimg.com/p.jpg' }] } } }) : file(jpg)));
  assert.equal(r.kind, 'image');
});

test('the second service is used when the first is down', async () => {
  const fetchFn = async (u) => (u.includes('api.fxtwitter') ? new Response('', { status: 502 }) : u.includes('vxtwitter') ? json({ text: 't', user_name: 'N', media_extended: [{ type: 'video', url: 'https://video.twimg.com/v.mp4' }] }) : file(mp4));
  assert.equal((await x.get('https://x.com/a/status/1234567890123456789', fetchFn)).ok, true);
});

test('failures are reported as failures: no media, missing post, not a video file, too big, services down', async () => {
  const link = 'https://x.com/a/status/1234567890123456789';
  assert.equal((await x.get(link, async () => json({ tweet: { media: {} } }))).why, 'nomedia');
  assert.equal((await x.get(link, async () => json({ code: 404 }, 404))).why, 'missing');
  assert.equal((await x.get(link, async (u) => (u.includes('fxtwitter') ? json({ tweet: { media: { videos: [{ url: 'https://video.twimg.com/a.mp4' }] } } }) : file(Buffer.from('<html>not a video</html>'.repeat(100)))))).why, 'bad');
  const huge = new Response('x', { status: 200, headers: { 'content-length': String(x.MAX_BYTES + 1) } });
  assert.equal((await x.get(link, async (u) => (u.includes('fxtwitter') ? json({ tweet: { media: { videos: [{ url: 'https://video.twimg.com/a.mp4' }] } } }) : huge))).why, 'big');
  assert.equal((await x.get(link, async () => { throw new Error('offline'); })).why, 'down');
  assert.equal((await x.get('https://example.com/x', async () => json({}))).why, 'link');
});
