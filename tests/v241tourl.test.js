'use strict';
// tourl: a file becomes a working https link, checked before it is given out; clear failures; the size limit.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const tourl = require('../core/tourl');

console.error = () => {};
const data = Buffer.from('hello world, this is a picture');
const res = (status, body = '', headers = {}) => new Response(body, { status, headers });

test('a file is uploaded, its link is opened and checked, then given out', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push(url);
    if (opts.method === 'POST') { assert.match(url, /litterbox/); return res(200, 'https://litter.catbox.moe/abc123.jpg\n'); }
    return res(206, 'h', { 'content-range': `bytes 0-0/${data.length}` });
  };
  const r = await tourl.upload(data, { name: 'a.jpg', mime: 'image/jpeg', expiry: '12h', fetchFn });
  assert.equal(r.ok, true);
  assert.equal(r.url, 'https://litter.catbox.moe/abc123.jpg');
  assert.equal(r.expires, '12 hours');
  assert.equal(calls.length, 2, 'uploaded once, then checked once');
});

test('when the first host is down the next one is used', async () => {
  const fetchFn = async (url, opts) => {
    if (opts.method === 'POST' && /litterbox/.test(url)) return res(503);
    if (opts.method === 'POST') return res(200, JSON.stringify({ success: true, files: [{ url: 'https://n.uguu.se/xyz.jpg' }] }));
    return res(200, 'x'.repeat(data.length), { 'content-length': String(data.length) });
  };
  const r = await tourl.upload(data, { name: 'a.jpg', fetchFn });
  assert.equal(r.ok, true);
  assert.equal(r.host, 'uguu');
});

test('a link that does not open, a link that is not https, and every host down are all failures', async () => {
  let r = await tourl.upload(data, { fetchFn: async (u, o) => (o.method === 'POST' ? res(200, 'https://litter.catbox.moe/a.jpg') : res(404)) });
  assert.deepEqual(r, { ok: false, why: 'down' });
  r = await tourl.upload(data, { fetchFn: async (u, o) => (o.method === 'POST' ? res(200, '/tmp/local/file.jpg') : res(200)) });
  assert.equal(r.ok, false, 'a local path is never a link');
  r = await tourl.upload(data, { fetchFn: async () => { throw new Error('offline'); } });
  assert.equal(r.ok, false);
});

test('a link whose size is wrong is not given out', async () => {
  const fetchFn = async (u, o) => (o.method === 'POST' ? res(200, 'https://litter.catbox.moe/a.jpg') : res(206, 'h', { 'content-range': 'bytes 0-0/5' }));
  assert.equal((await tourl.upload(data, { fetchFn })).ok, false);
});

test('empty and oversized files are refused before any upload', async () => {
  const fetchFn = async () => { throw new Error('must not be called'); };
  assert.deepEqual(await tourl.upload(Buffer.alloc(0), { fetchFn }), { ok: false, why: 'empty' });
  assert.deepEqual(await tourl.upload(Buffer.alloc(tourl.MAX_BYTES + 1), { fetchFn }), { ok: false, why: 'big' });
});

test('permanent links use the permanent host', () => {
  assert.match(tourl.hosts('permanent')[0].url, /catbox\.moe\/user\/api/);
  assert.equal(tourl.hosts('1h')[0].fields.time, '1h');
});
