// v2.0.9: the bot tells the pairing site that it is online (core/onlineping.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-ping-'));
const ping = require('../core/onlineping');

const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const sock = { user: { id: '27821234567:5@s.whatsapp.net' } };
const cfg = { pairSiteUrl: 'https://pair.example.com/' };

test('a token is saved only when it looks right', () => {
  assert.strictEqual(ping.saveToken('nope'), false);
  assert.strictEqual(ping.saveToken(''), false);
  assert.strictEqual(ping.saveToken(TOKEN), true);
  assert.strictEqual(fs.readFileSync(ping.FILE(), 'utf8').trim(), TOKEN);
});

test('send posts the token and number once, then forgets the token', async () => {
  ping.saveToken(TOKEN);
  const calls = [];
  const ok = await ping.send(sock, cfg, async (url, opts) => { calls.push([url, JSON.parse(opts.body)]); return { ok: true }; });
  assert.strictEqual(ok, true);
  assert.strictEqual(calls[0][0], 'https://pair.example.com/api/bot/online');
  assert.deepStrictEqual(calls[0][1], { token: TOKEN, jid: sock.user.id });
  assert.strictEqual(fs.existsSync(ping.FILE()), false);
  assert.strictEqual(await ping.send(sock, cfg, async () => { throw new Error('must not be called'); }), false);
});

test('a site that refuses or is down keeps the token for the next try', async () => {
  ping.saveToken(TOKEN);
  assert.strictEqual(await ping.send(sock, cfg, async () => ({ ok: false })), false);
  assert.strictEqual(fs.existsSync(ping.FILE()), true);
  assert.strictEqual(await ping.send(sock, cfg, async () => { throw new Error('offline'); }), false);
  assert.strictEqual(fs.existsSync(ping.FILE()), true);
});

test('nothing is sent without a good number or site address', async () => {
  ping.saveToken(TOKEN);
  const never = async () => { throw new Error('must not be called'); };
  assert.strictEqual(await ping.send({ user: { id: 'bad' } }, cfg, never), false);
  assert.strictEqual(await ping.send(sock, { pairSiteUrl: '' }, never), false);
  assert.strictEqual(await ping.send(null, cfg, never), false);
});

test('the one-file launcher still reads as valid and keeps the login step', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'deploy-index.js'), 'utf8');
  assert.ok(src.includes('__TFX_SESSION_ID__') && src.includes('__TFX_SITE_URL__') && src.includes('__TFX_ZIP_SHA256__'));
  assert.ok(src.includes('x-tfx-online-token'));
});
