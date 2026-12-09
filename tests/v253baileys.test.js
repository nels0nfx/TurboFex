// v2.5.3: Baileys 7.x. Guards for upgrades: every library function the bot uses must exist, and the status acknowledgement
// must be sent exactly once (by the bot on old libraries, by the library itself on 7.0.2 and later).
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const baileys = require('../core/baileys');
const ack = require('../whatsapp/ack');

test('the installed WhatsApp library has every function and value the bot uses', async () => {
  const lib = await baileys.load();
  for (const name of ['makeWASocket', 'useMultiFileAuthState', 'makeCacheableSignalKeyStore', 'fetchLatestBaileysVersion', 'fetchLatestWaWebVersion', 'generateWAMessageFromContent', 'downloadMediaMessage', 'prepareWAMessageMedia', 'generateMessageID', 'generateMessageIDV2', 'delay']) assert.strictEqual(typeof lib[name], 'function', name);
  for (const name of ['proto', 'DisconnectReason', 'Browsers']) assert.strictEqual(typeof lib[name], 'object', name);
});

test('the WhatsApp library is pinned to one exact version (no ^ or ~), so a server never gets a surprise update', () => {
  const v = require('../package.json').dependencies['@whiskeysockets/baileys'];
  assert.match(v, /^\d+\.\d+\.\d+(-rc\d+)?$/);
  assert.strictEqual(baileys.version(), v, 'the installed version is the pinned one');
});

test('status acknowledgement: sent by the bot on old libraries, left to the library from 7.0.2, never twice', () => {
  const make = () => { const on = {}; const sent = []; return { on, sent, sock: { ws: { on: (e, f) => { on[e] = f; } }, sendNode: async (n) => { sent.push(n); } } }; };
  const old = make();
  ack.installStatusAck(old.sock, '7.0.0-rc14');
  old.on['CB:status']({ attrs: { id: 'S1', from: 'status@broadcast', participant: '2348000000000@s.whatsapp.net' } });
  assert.strictEqual(old.sent.length, 1); assert.deepStrictEqual(old.sent[0].attrs, { id: 'S1', to: 'status@broadcast', class: 'status', participant: '2348000000000@s.whatsapp.net' });
  const fresh = make();
  ack.installStatusAck(fresh.sock, '7.0.2');
  assert.strictEqual(fresh.on['CB:status'], undefined, 'the bot does not add a second acknowledgement');
  for (const [v, want] of [['7.0.0-rc14', false], ['7.0.0', false], ['7.0.1', false], ['7.0.2', true], ['7.2.0', true], ['unknown', false], ['7.0.2-rc1', false]]) assert.strictEqual(ack.libraryAcksStatus(v), want, v);
});

test('a repair also removes the .bak and .tmp copies that Baileys 7.1+ keeps, so a broken session cannot be restored from them', () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const repair = require('../core/repair');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-keys-'));
  const files = ['session-2348011111111.0.json', 'session-2348011111111.0.json.bak', 'session-2348011111111.0.json.tmp', 'session-2349000000000.0.json', 'session-2349000000000.0.json.bak', 'creds.json', 'creds.json.bak', 'sender-key-120363111111111111@g.us--2348011111111--0.json', 'sender-key-120363111111111111@g.us--2348011111111--0.json.bak'];
  for (const f of files) fs.writeFileSync(path.join(dir, f), '{}');
  const removed = repair.clearChat(dir, '2348011111111@s.whatsapp.net');
  assert.strictEqual(removed, 3, 'the session, its .bak and its .tmp');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), files.filter((f) => !f.startsWith('session-2348011111111')).sort(), 'other people and the login are untouched');
  assert.strictEqual(repair.clearChat(dir, '120363111111111111@g.us'), 2, 'a group: its sender keys and their .bak');
  assert.ok(fs.existsSync(path.join(dir, 'creds.json')) && fs.existsSync(path.join(dir, 'creds.json.bak')), 'creds are never touched');
  fs.rmSync(dir, { recursive: true, force: true });
});
