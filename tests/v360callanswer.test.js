'use strict';
// Calls are answered with the saved video or audio, then hung up. The calling library is a stand-in.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const store = require('../whatsapp/store');
const ca = require('../whatsapp/callanswer');
const guard = require('../whatsapp/adminguard');

const Status = { Active: 'active', Ended: 'ended' };
const made = [];
const player = (type) => () => { const p = new EventEmitter(); p.play = () => { made.push(type); setImmediate(() => p.emit('idle')); }; p.stop = () => {}; return p; };
const lib = { CallStatus: Status, entersState: async () => {}, createVideoPlayer: player('video'), createAudioPlayer: player('audio'), createVideoResource: () => ({}), createAudioResource: () => ({}) };
const sockFor = () => { const s = { sent: [], rejected: 0, user: { id: '27899999999:1@s.whatsapp.net' } }; s.sendMessage = async (to, c) => s.sent.push(c); s.rejectCall = async () => { s.rejected++; }; return s; };
const offerFor = (isVideo, n) => {
  const o = { id: n, from: `${n}@s.whatsapp.net`, caller: `${n}@s.whatsapp.net`, isVideo, isGroup: false, accepted: null, hung: 0, rejected: 0 };
  o.reject = async () => { o.rejected++; };
  o.accept = async (opts) => { o.accepted = opts; const c = new EventEmitter(); c.subscribe = () => {}; c.hangup = async () => { o.hung++; }; return c; };
  return o;
};

test('a video call gets the video, a voice call the audio, both are hung up and nothing is sent', async () => {
  ca.save('video', Buffer.from('v'), { width: 360, height: 640, sound: true });
  ca.save('audio', Buffer.from('a'));
  for (const [isVideo, n, want] of [[true, '2348011110001', ['video', 'audio']], [false, '2348011110002', ['audio']]]) {
    made.length = 0;
    store.setAnticall('answer');
    const s = sockFor(); const o = offerFor(isVideo, n);
    await ca.onIncoming(s, lib, o);
    assert.deepStrictEqual(made, want);
    assert.deepStrictEqual(o.accepted, isVideo ? { video: true, fps: 15 } : {});
    assert.strictEqual(o.hung, 1);
    assert.strictEqual(s.sent.length, 0);
  }
});

test('with nothing saved for that kind of call it is rejected with the text message', async () => {
  ca.remove('video');
  store.setAnticall('answer');
  const s = sockFor(); const o = offerFor(true, '2348011110003');
  await ca.onIncoming(s, lib, o);
  assert.strictEqual(o.rejected, 1);
  assert.strictEqual(o.accepted, null);
  assert.strictEqual(s.sent[0].text, store.DEFAULT_ANTICALL_TEXT);
});

test('if the server cannot answer calls, answer mode still rejects them', async () => {
  const s = sockFor();
  ca.setLoaderForTests(async () => { throw new Error('not installed'); });
  await ca.attach(s);
  assert.strictEqual(ca.ready(s), false);
  await guard.handleCalls(s, [{ id: 'x', from: '2348011110004@s.whatsapp.net', status: 'offer' }]);
  assert.strictEqual(s.rejected, 1);
  store.setAnticall('off');
});

test('the picture has the shape of a tall phone screen', () => {
  assert.deepStrictEqual(ca.FRAME, { width: 360, height: 800 });
});

test('saving a file shows the loading reaction on the command', async () => {
  const media = require('../whatsapp/media');
  const cmd = require('../commands/anticall');
  const real = media.download;
  media.download = () => new Promise((r) => setTimeout(() => r(Buffer.from('a')), 40)); // a real download takes a moment
  const s = sockFor(); s.ev = new EventEmitter();
  const msg = { key: { remoteJid: 'x@s.whatsapp.net', id: '1' }, message: { extendedTextMessage: { text: '.anticall audio', contextInfo: { stanzaId: '2', participant: 'x@s.whatsapp.net', quotedMessage: { audioMessage: {} } } } } };
  try {
    await cmd.run({ sock: s, msg, jid: 'x@s.whatsapp.net', botIds: [], args: ['audio'], rest: 'audio', prefix: '.', reply: async () => {} });
    await new Promise((r) => setTimeout(r, 30));
  } finally {
    media.download = real;
    store.setAnticall('off');
  }
  assert.ok(s.sent.some((c) => c.react && c.react.text === '\u23f3'));
});

test('reject switches audio and video answering off', async () => {
  ca.save('audio', Buffer.from('a'));
  ca.save('video', Buffer.from('v'), { width: 360, height: 800 });
  store.setAnticall('reject');
  for (const isVideo of [true, false]) {
    const o = offerFor(isVideo, '2348011110005');
    await ca.onIncoming(sockFor(), lib, o);
    assert.strictEqual(o.accepted, null);
  }
  const s = sockFor();
  await guard.handleCalls(s, [{ id: 'z', from: '2348011110007@s.whatsapp.net', status: 'offer' }]);
  assert.strictEqual(s.rejected, 1);
});

test('the bot waits the chosen delay, and leaves a call that stopped ringing', async () => {
  store.setAnticall('answer');
  ca.save('audio', Buffer.from('a'));
  ca.setDelay(1);
  const started = Date.now();
  const o = offerFor(false, '2348011110008');
  await ca.onIncoming(sockFor(), lib, o);
  assert.ok(Date.now() - started >= 950);
  assert.ok(o.accepted);
  const gone = offerFor(false, '2348011110009');
  const s = sockFor();
  await ca.onIncoming(s, lib, gone, () => false);
  assert.strictEqual(gone.accepted, null);
  assert.strictEqual(s.sent.length, 0);
  ca.setDelay(0);
  store.setAnticall('off');
});

test('switching on from a command (a copy of the connection) also covers the real connection', async () => {
  store.setAnticall('off');
  let built;
  ca.setLoaderForTests(async () => ({ createCallManager: (sock) => { built = sock; return new EventEmitter(); }, createUdpDialer: () => {}, createNodeDatachannelDialer: () => {} }));
  const real = sockFor(); real.ev = new EventEmitter();
  await ca.attach(real); // at connect, anti-call off: nothing is built
  assert.strictEqual(ca.ready(real), false);
  store.setAnticall('answer');
  await ca.attach(Object.create(real));
  assert.strictEqual(ca.ready(real), true);
  assert.strictEqual(built, real);
  await guard.handleCalls(real, [{ id: 'y', from: '2348011110006@s.whatsapp.net', status: 'offer' }]);
  assert.strictEqual(real.rejected, 0);
  store.setAnticall('off');
});

test('a group call that rings is joined and played', async () => {
  ca.save('audio', Buffer.from('a'));
  store.setAnticall('answer');
  made.length = 0;
  const s = sockFor(); const o = offerFor(false, '2348011110009'); o.isGroup = true;
  await ca.onIncoming(s, lib, o);
  assert.deepStrictEqual(made, ['audio']);
  assert.strictEqual(o.rejected, 0);
  assert.strictEqual(o.hung, 1);
  store.setAnticall('off');
});
