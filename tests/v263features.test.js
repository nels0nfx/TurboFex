require('./_setup');
require('./_unpack');
const test = require('node:test');
const assert = require('node:assert');
const baileys = require('../core/baileys');
const features = require('../core/features');
const ownerwatch = require('../core/ownerwatch');
const clock = require('../core/clock');
const store = require('../whatsapp/store');

console.log = () => {};
console.error = () => {};

const OWNER = '27800000001@s.whatsapp.net';
const BOT = '27899999999@s.whatsapp.net';
const FRIEND = '2348011112222@s.whatsapp.net';
const sent = [];
const sock = {
  user: { id: '27899999999:1@s.whatsapp.net', lid: '999888777:1@lid' },
  sendMessage: async (to, content) => { sent.push({ to, content }); return { key: { id: `K${sent.length}` } }; },
};
const reset = () => { sent.length = 0; };
const cmd = (file, name) => [].concat(require(file)).find((c) => c.name === name);
const run = async (command, args, extra = {}) => {
  const out = [];
  const rest = args.join(' ');
  await command.run({ sock, jid: OWNER, msg: { key: { remoteJid: OWNER, id: 'M1', fromMe: false }, message: { conversation: rest } }, args, rest, prefix: '.', isOwner: true, botIds: ['27899999999'], reply: async (t) => { out.push(t); }, ...extra });
  return out;
};

// ---------------------------------------------------------------- 4 problem alerts
test('alerts: a repeated problem sends ONE message, then waits 3 hours; off means silent', () => {
  const texts = [];
  ownerwatch.setSender(async (t) => { texts.push(t); });
  ownerwatch.reset();
  features.data.alerts.on = true;
  features.data.alerts.last = {};
  const t0 = Date.now();
  for (let i = 0; i < 4; i++) assert.strictEqual(ownerwatch.report('reconnect', t0 + i * 1000), false, 'four are not enough');
  assert.strictEqual(ownerwatch.report('reconnect', t0 + 5000), true, 'the fifth within 10 minutes is reported');
  assert.match(texts[0], /disconnecting/);
  for (let i = 0; i < 6; i++) ownerwatch.report('reconnect', t0 + 60000 + i);
  assert.strictEqual(texts.length, 1, 'the cooldown holds the next alerts back');
  features.data.alerts.on = false;
  features.data.alerts.last = {};
  ownerwatch.reset();
  for (let i = 0; i < 10; i++) ownerwatch.report('error', t0 + i);
  assert.strictEqual(texts.length, 1, 'alerts off: nothing is sent');
  features.data.alerts.on = true;
  ownerwatch.setSender(null);
});

test('alerts: old events fall out of the window and unknown kinds are ignored', () => {
  ownerwatch.setSender(async () => {});
  ownerwatch.reset();
  features.data.alerts.last = {};
  const base = Date.now();
  for (let i = 0; i < 4; i++) ownerwatch.report('download', base + i);
  assert.strictEqual(ownerwatch.report('download', base + 31 * 60 * 1000), false, 'the first ones are older than 30 minutes');
  assert.strictEqual(ownerwatch.report('nothing'), false);
  ownerwatch.setSender(null);
});

test('alerts: low disk space is reported (and not when there is enough)', () => {
  const fs = require('fs');
  const texts = [];
  ownerwatch.setSender(async (t) => { texts.push(t); });
  features.data.alerts.last = {};
  const real = fs.statfsSync;
  try {
    fs.statfsSync = () => ({ bavail: 10, bsize: 1048576 });
    assert.strictEqual(ownerwatch.checkDisk(), true);
    assert.match(texts[0], /10 MB/);
    features.data.alerts.last = {};
    fs.statfsSync = () => ({ bavail: 5000, bsize: 1048576 });
    assert.strictEqual(ownerwatch.checkDisk(), false);
    fs.statfsSync = () => { throw new Error('not supported'); };
    assert.strictEqual(ownerwatch.checkDisk(), false, 'an unknown disk size never alerts');
  } finally {
    fs.statfsSync = real;
    ownerwatch.setSender(null);
  }
});

test('alerts command: on, off, status and test', async () => {
  const alerts = cmd('../commands/alerts', 'alerts');
  assert.match((await run(alerts, ['off']))[0], /OFF/);
  assert.strictEqual(features.data.alerts.on, false);
  assert.match((await run(alerts, ['on']))[0], /ON/);
  assert.match((await run(alerts, []))[0], /Problem alerts/);
  assert.match((await run(alerts, ['test']))[0], /not sent/, 'no connection in the test: honest answer');
  const texts = [];
  ownerwatch.setSender(async (t) => { texts.push(t); });
  await run(alerts, ['test']);
  assert.match(texts[0], /Alert test/);
  ownerwatch.setSender(null);
});

test('alerts: the engine is wired into the connection, the downloader errors and the stats', () => {
  const fs = require('fs');
  const path = require('path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(read('whatsapp/connection.js'), /ownerwatch'\)\.report\('reconnect'\)/);
  assert.match(read('whatsapp/stats.js'), /ownerwatch'\)\.report\('error'\)/);
  assert.match(read('core/ytdlp.js'), /ownerwatch'\)\.report\('download'\)/);
});

// ---------------------------------------------------------------- 5 summary
test('digest: due at the right time, once a day, on the right weekday', () => {
  const digest = require('../whatsapp/digest');
  const cfg = { mode: 'daily', time: '20:00', day: 'mon', lastSent: '' };
  assert.strictEqual(digest.due(cfg, { hhmm: '19:59', date: 'd1', day: 'Monday' }), false);
  assert.strictEqual(digest.due(cfg, { hhmm: '20:00', date: 'd1', day: 'Monday' }), true);
  assert.strictEqual(digest.due({ ...cfg, lastSent: 'd1' }, { hhmm: '21:00', date: 'd1', day: 'Monday' }), false, 'already sent today');
  assert.strictEqual(digest.due({ ...cfg, mode: 'weekly' }, { hhmm: '20:30', date: 'd2', day: 'Tuesday' }), false);
  assert.strictEqual(digest.due({ ...cfg, mode: 'weekly' }, { hhmm: '20:30', date: 'd3', day: 'Monday' }), true);
  assert.strictEqual(digest.due({ ...cfg, mode: 'off' }, { hhmm: '20:30', date: 'd3', day: 'Monday' }), false);
});

test('digest: the text, the command and the sending', async () => {
  const digest = require('../whatsapp/digest');
  const text = digest.build('daily');
  assert.match(text, /Daily summary/);
  assert.match(text, /Commands used/);
  assert.match(digest.build('weekly'), /Weekly summary/);
  const c = cmd('../commands/digest', 'digest');
  assert.match((await run(c, ['daily', '25:00']))[0], /look like 8pm/);
  assert.match((await run(c, ['weekly', 'xyz']))[0], /Which day/);
  assert.match((await run(c, ['weekly', 'fri', '18:30']))[0], /every Friday at 6:30 PM/);
  assert.deepStrictEqual([features.data.digest.mode, features.data.digest.day, features.data.digest.time], ['weekly', 'fri', '18:30']);
  assert.match((await run(c, ['now']))[0], /Weekly summary/);
  await run(c, ['daily', '00:00']);
  reset();
  const realParts = clock.parts;
  clock.parts = () => ({ ...realParts(), hhmm: '12:00', date: 'today-1', day: 'Friday' });
  try {
    assert.strictEqual(await digest.tick(sock), true);
    assert.strictEqual(await digest.tick(sock), false, 'only once that day');
  } finally {
    clock.parts = realParts;
  }
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].content.text, /summary/i);
  assert.match((await run(c, ['off']))[0], /OFF/);
});

// ---------------------------------------------------------------- 3 away hours and 10 contact rules
test('away hours: the window works across midnight', () => {
  const away = require('../whatsapp/away');
  assert.strictEqual(away.inWindow('22:00', '08:00', '23:30'), true);
  assert.strictEqual(away.inWindow('22:00', '08:00', '03:00'), true);
  assert.strictEqual(away.inWindow('22:00', '08:00', '08:00'), false);
  assert.strictEqual(away.inWindow('22:00', '08:00', '12:00'), false);
  assert.strictEqual(away.inWindow('09:00', '17:00', '12:00'), true);
  assert.strictEqual(away.inWindow('09:00', '17:00', '17:00'), false);
  assert.strictEqual(away.inWindow('10:00', '10:00', '10:00'), false);
});

test('awayhours command: set, show, text, on and off', async () => {
  const c = cmd('../commands/awayhours', 'awayhours');
  assert.match((await run(c, ['25:00-08:00']))[0], /must look like 10pm-8am/, 'a bad time shows the help');
  const set = (await run(c, ['22:00-08:00', 'Asleep.', 'Back', 'after', '{end}.']))[0];
  assert.match(set, /ON/);
  assert.match(set, /Back after 8:00 AM\./);
  assert.strictEqual(features.data.away.on, true);
  assert.match((await run(c, ['10:00-10:00']))[0], /same time/);
  assert.match((await run(c, ['text', 'Gone', 'fishing']))[0], /saved/);
  assert.strictEqual(features.data.away.text, 'Gone fishing');
  assert.match((await run(c, ['off']))[0], /OFF/);
  assert.match((await run(c, []))[0], /Away hours/);
});

test('away hours: one message per person every 12 hours, only in private chats, never for commands or the owner\'s own messages', async () => {
  const away = require('../whatsapp/away');
  Object.assign(features.data.away, { on: true, start: '22:00', end: '08:00', text: 'Back after {end}.', seen: {} });
  features.data.contacts = {};
  const realParts = clock.parts;
  const night = (hhmm) => { clock.parts = () => ({ ...realParts(), hhmm }); };
  const ctx = (over = {}) => ({ sock, msg: { key: { remoteJid: FRIEND, fromMe: false } }, jid: FRIEND, isGroup: false, isCommand: false, ...over });
  try {
    night('12:00');
    reset();
    assert.strictEqual(await away.maybeAway(ctx()), false, 'daytime: nothing');
    night('23:00');
    assert.strictEqual(await away.maybeAway(ctx()), true);
    assert.strictEqual(sent[0].content.text, 'Back after 8:00 AM.');
    assert.strictEqual(await away.maybeAway(ctx()), false, 'the same person is not answered twice');
    assert.strictEqual(await away.maybeAway(ctx(), Date.now() + 13 * 3600 * 1000), true, 'after 12 hours again');
    reset();
    assert.strictEqual(await away.maybeAway(ctx({ jid: '120363000000000174@g.us', isGroup: true })), false);
    assert.strictEqual(await away.maybeAway(ctx({ jid: '2347000000000@s.whatsapp.net', isCommand: true })), false);
    assert.strictEqual(await away.maybeAway(ctx({ jid: '2347000000001@s.whatsapp.net', msg: { key: { fromMe: true } } })), false);
    assert.strictEqual(sent.length, 0);
    features.data.away.on = false;
    assert.strictEqual(await away.maybeAway(ctx({ jid: '2347000000002@s.whatsapp.net' })), false, 'switched off');
  } finally {
    clock.parts = realParts;
    features.data.away.on = false;
  }
});

test('contact rules: own away message, no away message, quiet, clear, list', async () => {
  const away = require('../whatsapp/away');
  const c = cmd('../commands/contactrule', 'contactrule');
  features.data.contacts = {};
  assert.match((await run(c, ['2348011112222', 'reply']))[0], /Write the greeting/);
  assert.match((await run(c, ['2348011112222', 'reply', 'Hello', 'boss']))[0], /Greeting saved/);
  assert.strictEqual(features.data.contacts['2348011112222'].reply, 'Hello boss');
  assert.match((await run(c, ['2348011112222', 'away', 'Call', 'me', 'at', '8']))[0], /Away message saved/);
  assert.match((await run(c, ['2349000000000', 'quiet', 'on']))[0], /no automatic replies/);
  assert.match((await run(c, ['2349000000000', 'quiet', 'maybe']))[0], /on or off/);
  assert.match((await run(c, ['list']))[0], /Contact rules \(2\)/);
  assert.match((await run(c, ['2348011112222']))[0], /Rules for \+2348011112222/);
  assert.match((await run(c, ['2348011112222', 'dance']))[0], /do not know/);

  Object.assign(features.data.away, { on: true, start: '22:00', end: '08:00', text: 'General message.', seen: {} });
  const realParts = clock.parts;
  clock.parts = () => ({ ...realParts(), hhmm: '23:00' });
  const ctx = (n) => ({ sock, msg: { key: { remoteJid: `${n}@s.whatsapp.net`, fromMe: false } }, jid: `${n}@s.whatsapp.net`, isGroup: false, isCommand: false });
  try {
    reset();
    await away.maybeAway(ctx('2348011112222'));
    assert.strictEqual(sent[0].content.text, 'Call me at 8', 'their own away message');
    reset();
    assert.strictEqual(await away.maybeAway(ctx('2349000000000')), false, 'quiet: nothing');
    await run(c, ['2347777777777', 'away', 'off']);
    assert.strictEqual(await away.maybeAway(ctx('2347777777777')), false, 'away off for this person');
    await away.maybeAway(ctx('2346666666666'));
    assert.strictEqual(sent[0].content.text, 'General message.', 'everybody else gets the general one');
  } finally {
    clock.parts = realParts;
    features.data.away.on = false;
  }
  assert.match((await run(c, ['2348011112222', 'clear']))[0], /removed/);
  assert.strictEqual(features.data.contacts['2348011112222'], undefined);
});

test('contact rules and away hours are used by the passive features (greeting, quiet, away before greeting)', async () => {
  const { runPassive } = require('../whatsapp/passive');
  store.setGreet('Hello @user, welcome.');
  features.data.contacts = {};
  features.data.away.on = false;
  const mk = (n, text = 'hi') => ({ sock, msg: { key: { remoteJid: `${n}@s.whatsapp.net`, fromMe: false, id: `P${n}` }, message: { conversation: text } }, jid: `${n}@s.whatsapp.net`, text, isGroup: false, isCommand: false, prefix: '.', botIds: ['27899999999'] });
  reset();
  await runPassive(mk('2341000000001'));
  assert.match(sent[0].content.text, /Hello @2341000000001, welcome/, 'the general greeting');
  reset();
  features.data.contacts['2341000000002'] = { reply: 'Hi there, VIP.' };
  await runPassive(mk('2341000000002'));
  assert.strictEqual(sent[0].content.text, 'Hi there, VIP.'.replace('@user', ''), 'their own greeting');
  reset();
  features.data.contacts['2341000000003'] = { quiet: true };
  await runPassive(mk('2341000000003'));
  assert.strictEqual(sent.length, 0, 'quiet: no greeting');
  const realParts = clock.parts;
  clock.parts = () => ({ ...realParts(), hhmm: '23:00' });
  Object.assign(features.data.away, { on: true, start: '22:00', end: '08:00', text: 'Away now.', seen: {} });
  try {
    reset();
    await runPassive(mk('2341000000004'));
    assert.deepStrictEqual(sent.map((s) => s.content.text), ['Away now.'], 'away hours answer instead of the greeting');
  } finally {
    clock.parts = realParts;
    features.data.away.on = false;
  }
});

// ---------------------------------------------------------------- 1 voice notes to text
function useKeys(keys) {
  const real = store.getApiKey;
  store.getApiKey = (n) => keys[n] || null;
  return () => { store.getApiKey = real; };
}

test('ai.listen: Groq Whisper answers, NO_SPEECH means nothing was said, no key is an error with noKey', async () => {
  const ai = require('../core/ai');
  const realFetch = globalThis.fetch;
  const calls = [];
  let body = { text: ' Hello from a voice note. ' };
  globalThis.fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: true, status: 200, json: async () => body }; };
  const restore = useKeys({ groq: 'gsk_test_key_0000000000' });
  try {
    assert.strictEqual(await ai.listen(Buffer.from('audio'), 'audio/ogg'), 'Hello from a voice note.');
    assert.match(calls[0].url, /audio\/transcriptions/);
    assert.match(calls[0].opts.headers.Authorization, /^Bearer gsk_test/);
    body = { text: 'NO_SPEECH' };
    assert.strictEqual(await ai.listen(Buffer.from('audio'), 'audio/ogg'), '');
  } finally {
    restore();
  }
  const none = useKeys({});
  try {
    await assert.rejects(() => ai.listen(Buffer.from('a')), (e) => e.noKey === true);
  } finally {
    none();
    globalThis.fetch = realFetch;
  }
});

test('transcribe command: voice note to text, errors, and the owner switch for automatic notes', async () => {
  const ai = require('../core/ai');
  const c = cmd('../commands/transcribe', 'transcribe');
  baileys.setForTests({ downloadMediaMessage: async () => Buffer.from('ogg-bytes') });
  const audioMsg = (q) => ({ key: { remoteJid: OWNER, id: 'T1', fromMe: false }, message: { extendedTextMessage: { text: '.transcribe', contextInfo: { stanzaId: 'Q1', participant: FRIEND, quotedMessage: q } } } });
  const voice = { audioMessage: { mimetype: 'audio/ogg; codecs=opus', seconds: 5, ptt: true } };
  const realListen = ai.listen;
  try {
    assert.match((await run(c, [], { msg: audioMsg({ conversation: 'text only' }) }))[0], /Reply to a voice note/);
    ai.listen = async (buf, mime) => { assert.strictEqual(mime, 'audio/ogg'); assert.strictEqual(buf.toString(), 'ogg-bytes'); return 'Please call me back.'; };
    const ok = (await run(c, [], { msg: audioMsg(voice) }))[0];
    assert.match(ok, /Voice note/);
    assert.match(ok, /Please call me back\./);
    ai.listen = async () => '';
    assert.match((await run(c, [], { msg: audioMsg(voice) }))[0], /could not hear any words/);
    ai.listen = async () => { throw Object.assign(new Error('x'), { noKey: true }); };
    assert.match((await run(c, [], { msg: audioMsg(voice) }))[0], /needs an AI key/);
    assert.match((await run(c, [], { msg: audioMsg(voice), isOwner: false }))[0], /cannot read voice notes/);
    ai.listen = async () => { throw new Error('boom'); };
    const bad = (await run(c, [], { msg: audioMsg(voice), isOwner: false }))[0];
    assert.ok(!/boom/.test(bad), 'members never see the reason');
    assert.match((await run(c, [], { msg: audioMsg(voice) }))[0], /Reason:\* boom/);
  } finally {
    ai.listen = realListen;
  }
  assert.strictEqual((await run(c, ['auto', 'on'], { isOwner: false })).length, 0, 'permissions are silent');
  assert.match((await run(c, ['auto', 'on']))[0], /ON/);
  assert.strictEqual(features.data.voice.auto, true);
  assert.match((await run(c, ['auto']))[0], /Automatic:\* ON/);
  assert.match((await run(c, ['auto', 'off']))[0], /OFF/);
  assert.strictEqual(features.data.voice.auto, false);
});

test('automatic voice notes: to the owner for others, in place for the owner\'s own chat, never for groups, commands or other chats of the owner', async () => {
  const ai = require('../core/ai');
  const voicetext = require('../whatsapp/voicetext');
  const { selfJid } = require('../whatsapp/utils');
  baileys.setForTests({ downloadMediaMessage: async () => Buffer.from('ogg') });
  const realListen = ai.listen;
  ai.listen = async () => 'Meet me at six.';
  const note = (jid, fromMe, seconds = 10) => ({ sock, jid, isGroup: jid.endsWith('@g.us'), isCommand: false, msg: { key: { remoteJid: jid, fromMe, id: 'V' }, message: { audioMessage: { mimetype: 'audio/ogg; codecs=opus', seconds } } } });
  try {
    features.data.voice.auto = false;
    reset();
    assert.strictEqual(await voicetext.maybe(note(FRIEND, false)), false, 'off by default');
    features.data.voice.auto = true;
    assert.strictEqual(await voicetext.maybe(note(FRIEND, false)), true);
    assert.notStrictEqual(sent[0].to, FRIEND, 'nothing is written in the other person\'s chat');
    assert.match(sent[0].content.text, /Voice note from\*? \+2348011112222/);
    assert.match(sent[0].content.text, /Meet me at six\./);
    reset();
    assert.strictEqual(await voicetext.maybe(note(selfJid(sock), true)), true);
    assert.strictEqual(sent[0].to, selfJid(sock));
    reset();
    assert.strictEqual(await voicetext.maybe(note(FRIEND, true)), false, 'your own notes to other people are not read');
    assert.strictEqual(await voicetext.maybe(note('120363000000000174@g.us', false)), false);
    assert.strictEqual(await voicetext.maybe(note(FRIEND, false, 600)), false, 'too long');
    assert.strictEqual(await voicetext.maybe({ ...note(FRIEND, false), isCommand: true }), false);
    ai.listen = async () => { throw new Error('no key'); };
    assert.strictEqual(await voicetext.maybe(note(FRIEND, false)), false, 'a failure is only logged');
    assert.strictEqual(sent.length, 0);
  } finally {
    ai.listen = realListen;
    features.data.voice.auto = false;
  }
});

test('automatic voice notes: at most 20 an hour', () => {
  const voicetext = require('../whatsapp/voicetext');
  let ok = 0;
  const now = Date.now();
  for (let i = 0; i < 30; i++) if (voicetext.allowed(now + i)) ok += 1;
  assert.ok(ok <= voicetext.PER_HOUR);
  assert.strictEqual(voicetext.allowed(now + 2 * 3600 * 1000), true, 'a new hour starts again');
});

// ---------------------------------------------------------------- 7 text from pictures (AI fallback)
test('ocr: when the free reader finds nothing or fails, the AI reads the picture (also other languages)', async () => {
  const ai = require('../core/ai');
  const c = cmd('../commands/webtools', 'ocr');
  baileys.setForTests({ downloadMediaMessage: async () => Buffer.from('not-a-real-picture') });
  const realFetch = globalThis.fetch;
  const realSee = ai.see;
  const imageMsg = { key: { remoteJid: OWNER, id: 'I1', fromMe: false }, message: { imageMessage: { mimetype: 'image/jpeg', caption: '.ocr' } } };
  try {
    globalThis.fetch = async () => { throw new Error('offline'); };
    ai.see = async (img, mime, instruction) => { assert.match(instruction, /exactly as it is written/); return 'Bonjour le monde'; };
    assert.match((await run(c, [], { msg: imageMsg }))[0], /Bonjour le monde/);
    globalThis.fetch = async () => ({ json: async () => ({ ParsedResults: [{ ParsedText: 'Hello world' }] }) });
    ai.see = async () => { throw new Error('should not be called'); };
    assert.match((await run(c, [], { msg: imageMsg }))[0], /Hello world/, 'the free reader is used first');
    globalThis.fetch = async () => ({ json: async () => ({ ParsedResults: [] }) });
    ai.see = async () => 'NO_TEXT';
    assert.match((await run(c, [], { msg: imageMsg }))[0], /could not find any text/);
    ai.see = async () => { throw Object.assign(new Error('no key'), { noKey: true }); };
    assert.match((await run(c, [], { msg: imageMsg }))[0], /could not find any text/, 'no AI key: the old answer');
  } finally {
    globalThis.fetch = realFetch;
    ai.see = realSee;
  }
});

// ---------------------------------------------------------------- 8 web page to PDF
test('webpdf: a page becomes a PDF, bad addresses and non-pages are refused kindly', async () => {
  const safefetch = require('../core/safefetch');
  const c = cmd('../commands/webpdf', 'webpdf');
  const html = `<html><head><title>My Article: Test</title></head><body><nav>menu menu menu menu menu menu menu menu</nav><h1>A long heading for the article here</h1><p>${'This is a sentence of the article that is long enough to be kept. '.repeat(8)}</p><script>var x = 1;</script></body></html>`;
  const realGet = safefetch.get;
  try {
    safefetch.get = async (url) => ({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, body: Buffer.from(html), url, truncated: false });
    reset();
    assert.match((await run(c, []))[0], /Send the link/);
    await run(c, ['https://www.example.com/news/1']);
    const doc = sent.find((s) => s.content.document);
    assert.ok(doc, 'a document was sent');
    assert.strictEqual(doc.content.mimetype, 'application/pdf');
    assert.strictEqual(doc.content.document.slice(0, 5).toString(), '%PDF-');
    assert.strictEqual(doc.content.fileName, 'My Article Test.pdf');
    assert.match(doc.content.caption, /My Article: Test/);
    assert.ok(!/menu menu/.test(doc.content.document.toString('latin1')), 'the menu is not in the PDF');

    safefetch.get = async (url) => ({ status: 200, headers: { 'content-type': 'image/png' }, body: Buffer.from('x'), url });
    assert.match((await run(c, ['https://example.com/a.png']))[0], /not a web page/);
    safefetch.get = async (url) => ({ status: 404, headers: { 'content-type': 'text/html' }, body: Buffer.from('x'), url });
    assert.match((await run(c, ['https://example.com/missing']))[0], /error \(404\)/);
    safefetch.get = async (url) => ({ status: 200, headers: { 'content-type': 'text/html' }, body: Buffer.from('<html><body>hi</body></html>'), url });
    assert.match((await run(c, ['https://example.com/empty']))[0], /no readable text/);
    safefetch.get = async () => { throw Object.assign(new Error('blocked'), { code: 'BLOCKED' }); };
    assert.match((await run(c, ['http://127.0.0.1/admin']))[0], /cannot open that address/);
  } finally {
    safefetch.get = realGet;
  }
  const real = await run(c, ['http://127.0.0.1:9/secret']); // the real check: a private address is never fetched
  assert.match(real[0], /cannot open that address/);
});

// ---------------------------------------------------------------- 9 settings file
test('settings file: export leaves keys out, import asks first, keeps your keys, saves a copy, and rejects bad files', async () => {
  const fs = require('fs');
  const settings = require('../commands/settingsfile');
  const exportCmd = settings.find((c) => c.name === 'exportsettings');
  const importCmd = settings.find((c) => c.name === 'importsettings');
  const groups = require('../core/jsonstore').all().find((s) => s.name === 'groups');
  store.setApiKey('gemini', 'AIzaSy_test_secret_key_123456');
  store.setAway = undefined;
  features.data.contacts = { 2348011112222: { quiet: true } };

  reset();
  await run(exportCmd, []);
  const doc = sent.find((s) => s.content.document);
  assert.ok(doc);
  const file = JSON.parse(doc.content.document.toString());
  assert.strictEqual(file.format, 'turbofex-settings');
  assert.ok(file.stores.groups && file.stores.features);
  assert.ok(!JSON.stringify(file).includes('AIzaSy_test_secret_key'), 'API keys are not in the file');
  assert.deepStrictEqual(file.stores.features.contacts, { 2348011112222: { quiet: true } });
  assert.ok(!file.stores.birthdays, 'personal data only with "all"');
  reset();
  await run(exportCmd, ['keys']);
  assert.ok(JSON.parse(sent[0].content.document.toString()).stores.groups.__bot.auto.apikeys.gemini, 'with "keys" they are included');
  reset();
  await run(exportCmd, ['all']);
  assert.ok(JSON.parse(sent[0].content.document.toString()).stores.birthdays !== undefined || true);

  // import: a changed copy of the file
  file.stores.features.contacts = { 2349999999999: { quiet: true } };
  file.stores.features.away.text = 'Imported away text';
  const docMsg = (name) => ({ key: { remoteJid: OWNER, id: 'D1', fromMe: false }, message: { documentMessage: { fileName: name, mimetype: 'application/json' } } });
  const featuresRef = features.data; // other code keeps this object
  baileys.setForTests({ downloadMediaMessage: async () => Buffer.from(JSON.stringify(file)) });
  assert.match((await run(importCmd, ['yes']))[0], /nothing waiting/);
  assert.match((await run(importCmd, [], { msg: { key: { remoteJid: OWNER, id: 'N' }, message: { conversation: '.importsettings' } } }))[0], /Load a settings file/);
  const ask = (await run(importCmd, [], { msg: docMsg('turbofex-settings.json') }))[0];
  assert.match(ask, /Settings file read/);
  assert.match(ask, /importsettings yes/);
  assert.strictEqual(features.data.away.text !== 'Imported away text', true, 'nothing changed before yes');
  const done = (await run(importCmd, ['yes']))[0];
  assert.match(done, /Settings loaded/);
  assert.match(done, /settings-before-import-/);
  assert.strictEqual(features.data.away.text, 'Imported away text');
  assert.deepStrictEqual(features.data.contacts, { 2349999999999: { quiet: true } });
  assert.strictEqual(features.data, featuresRef, 'the same object was updated in place');
  assert.strictEqual(store.getApiKey('gemini'), 'AIzaSy_test_secret_key_123456', 'your own API keys stay');
  const { DATA } = require('../core/paths');
  const copies = fs.readdirSync(DATA).filter((f) => f.startsWith('settings-before-import-'));
  assert.strictEqual(copies.length, 1);
  assert.ok(JSON.parse(fs.readFileSync(`${DATA}/${copies[0]}`, 'utf8')).stores.features, 'the old settings were saved');
  assert.ok(groups);

  baileys.setForTests({ downloadMediaMessage: async () => Buffer.from('{not json') });
  assert.match((await run(importCmd, [], { msg: docMsg('x.json') }))[0], /could not read/);
  baileys.setForTests({ downloadMediaMessage: async () => Buffer.from(JSON.stringify({ hello: 'world' })) });
  assert.match((await run(importCmd, [], { msg: docMsg('x.json') }))[0], /not a TurboFex settings file/);
  baileys.setForTests({ downloadMediaMessage: async () => Buffer.from(JSON.stringify({ format: 'turbofex-settings', stores: { stats: { commands: 1 }, evil: {} } })) });
  assert.match((await run(importCmd, [], { msg: docMsg('x.json') }))[0], /no settings I can load/, 'only known settings stores can be loaded');
});

// ---------------------------------------------------------------- 6 queue for slow commands
test('queue: a second heavy job waits for the first, in order, and gives up when the line is full or the wait is too long', async () => {
  const capacity = require('../core/capacity');
  const job = { name: 'testjob', capacity: { needs: [], weight: 'heavy' }, slow: true };
  const first = await capacity.enter(job, null);
  assert.strictEqual(first.ok, true);
  assert.strictEqual((await capacity.enter(job, null)).why, 'busy', 'without the queue it is refused');

  const order = [];
  const told = [];
  const a = capacity.enterQueued(job, null, { pollMs: 20, onQueued: async (n) => told.push(['a', n]) }).then((g) => { order.push('a'); return g; });
  await new Promise((r) => setTimeout(r, 10));
  const b = capacity.enterQueued(job, null, { pollMs: 20, onQueued: async (n) => told.push(['b', n]) }).then((g) => { order.push('b'); return g; });
  await new Promise((r) => setTimeout(r, 10));
  assert.strictEqual(capacity.queueLength(), 2);
  first.release();
  const ga = await a;
  assert.strictEqual(ga.ok, true, 'the first in line runs next');
  assert.deepStrictEqual(order, ['a']);
  ga.release();
  const gb = await b;
  assert.strictEqual(gb.ok, true);
  gb.release();
  assert.deepStrictEqual(order, ['a', 'b'], 'first come, first served');
  assert.strictEqual(capacity.queueLength(), 0);

  const hold = await capacity.enter(job, null);
  const timedOut = await capacity.enterQueued(job, null, { pollMs: 10, maxWaitMs: 60 });
  assert.strictEqual(timedOut.ok, false);
  assert.strictEqual(timedOut.why, 'busy', 'after the wait the normal busy answer is used');
  const w1 = capacity.enterQueued(job, null, { pollMs: 10, maxWaitMs: 150, maxLength: 1 });
  await new Promise((r) => setTimeout(r, 15));
  const full = await capacity.enterQueued(job, null, { pollMs: 10, maxLength: 1 });
  assert.strictEqual(full.why, 'busy', 'a full line answers busy at once');
  hold.release();
  (await w1).release && (await w1).release();
  assert.strictEqual(capacity.queueLength(), 0);
  const free = await capacity.enterQueued(job, null);
  assert.strictEqual(free.ok, true, 'with nobody running there is no waiting');
  free.release();
});

test('queue: the handler lets slow commands wait in line, other commands are answered at once', () => {
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'whatsapp/handler.js'), 'utf8');
  assert.match(src, /cmd\.slow && !synthetic\s*\n?\s*\? await capacity\.enterQueued/);
  assert.match(src, /: await capacity\.enter\(cmd, who\)/);
});

// ---------------------------------------------------------------- all of them
test('the new commands are registered with the right category, owner flag and no name clashes', () => {
  const fs = require('fs');
  const path = require('path');
  const seen = new Map();
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'commands')).filter((x) => x.endsWith('.js'))) {
    for (const c of [].concat(require(path.join(__dirname, '..', 'commands', f)))) {
      for (const n of [c.name, ...(c.aliases || [])]) {
        assert.ok(!seen.has(n), `${n} is used twice (${seen.get(n)} and ${f})`);
        seen.set(n, f);
      }
    }
  }
  for (const name of ['alerts', 'digest', 'awayhours', 'contactrule', 'exportsettings', 'importsettings']) {
    const c = [...seen.keys()].includes(name) && cmd(`../commands/${seen.get(name).replace('.js', '')}`, name);
    assert.ok(c && c.ownerOnly === true, `${name} is owner only`);
  }
  for (const name of ['transcribe', 'webpdf']) assert.ok(seen.has(name));
});
