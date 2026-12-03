// v2.2.7: settings backup on the dashboard (core/dashbackup.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-db-'));
const store = require('../whatsapp/store');
const reset = require('../whatsapp/settingsreset');
const db = require('../core/dashbackup');
const H = db.HANDLERS;
const told = [];
const env = () => ({ tell: async (t) => { told.push(t); return true; } });
const KEY = 'AIzaSyABCDEFGHIJKLMNOP123456';

test('download gives the whole settings file, packed, and tells the owner', async () => {
  store.setMode('public'); store.setApiKey('gemini', KEY);
  const r = await H['backup.get']({}, env());
  assert.strictEqual(r.ok, true);
  const j = JSON.parse(zlib.gunzipSync(Buffer.from(r.data.b64, 'base64')).toString());
  assert.strictEqual(j.__bot.mode, 'public');
  assert.strictEqual(j.__bot.auto.apikeys.gemini, KEY);
  assert.ok(told.at(-1).includes('backup') && !told.at(-1).includes(KEY));
});

test('preview shows names only and changes nothing', async () => {
  const text = JSON.stringify({ __bot: { mode: 'private', prefix: '!', auto: { chatbot: { on: true }, apikeys: { groq: 'gsk_abcdefgh1234' } } } });
  const r = await H['backup.preview']({ text });
  assert.strictEqual(r.ok, true);
  const names = r.data.items.map((i) => i.n);
  assert.ok(names.includes('mode') && names.includes('prefix') && names.includes('key groq') && names.includes('key gemini'));
  assert.ok(!JSON.stringify(r).includes('gsk_abcdefgh1234'));
  assert.strictEqual(store.getMode(), 'public');
  assert.strictEqual(store.getApiKey('groq'), null);
});

test('apply needs the right code, restores settings and keys, and can be undone', async () => {
  const text = JSON.stringify({ bot: { mode: 'private', prefix: '!' }, auto: { apikeys: { groq: 'gsk_abcdefgh1234' } } });
  const p = await H['backup.preview']({ text });
  assert.strictEqual((await H['backup.apply']({ code: 'nope' }, env())).ok, false);
  assert.strictEqual(store.getMode(), 'public');
  const a = await H['backup.apply']({ code: p.data.code }, env());
  assert.strictEqual(a.ok, true);
  assert.strictEqual(store.getMode(), 'private');
  assert.strictEqual(store.effectivePrefix(), '!');
  assert.strictEqual(store.getApiKey('groq'), 'gsk_abcdefgh1234');
  assert.strictEqual(store.getApiKey('gemini'), null);
  assert.strictEqual((await H['backup.apply']({ code: p.data.code }, env())).ok, false, 'a code works once');
  const snap = reset.undoable(); assert.ok(snap);
  reset.restore(snap); reset.clearUndo();
  assert.strictEqual(store.getMode(), 'public');
  assert.notStrictEqual(store.effectivePrefix(), '!');
  assert.strictEqual(store.getApiKey('gemini'), KEY);
  assert.strictEqual(store.getApiKey('groq'), null);
});

test('the page\'s shape and a whole backup file are read the same way', () => {
  const a = db.parse(JSON.stringify({ bot: { mode: 'private' }, auto: {} })), b = db.parse(JSON.stringify({ __bot: { mode: 'private' } }));
  assert.deepStrictEqual(a.bot, { mode: 'private' }); assert.deepStrictEqual(b.bot, { mode: 'private' });
});

test('bad files are refused', async () => {
  const bads = ['', 'nope', '[]', '{}', '{"mode":"banana"}', '{"prefix":"toolong"}', '{"mode":5}', JSON.stringify({ auto: { apikeys: { groq: 'bad key' } } }),
    '{"mode":"public","x":' + 'a'.repeat(4000) + '}', JSON.stringify({ watch: { a: { b: { c: { d: { e: { f: { g: { h: 1 } } } } } } } } })];
  for (const text of bads) assert.strictEqual((await H['backup.preview']({ text })).ok, false, text.slice(0, 40));
  assert.strictEqual((await H['backup.apply']({ code: 'x' }, env())).ok, false);
});

test('an expired preview is refused', async () => {
  const p = await H['backup.preview']({ text: '{"mode":"private"}' });
  const real = Date.now; Date.now = () => real() + 3 * 60 * 1000;
  try { assert.strictEqual((await H['backup.apply']({ code: p.data.code }, env())).ok, false); } finally { Date.now = real; }
});
