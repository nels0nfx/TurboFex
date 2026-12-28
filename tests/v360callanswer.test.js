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
  store.setAnticall('answer');
  ca.save('video', Buffer.from('v'), { width: 360, height: 640, sound: true });
  ca.save('audio', Buffer.from('a'));
  for (const [isVideo, n, want] of [[true, '2348011110001', ['video', 'audio']], [false, '2348011110002', ['audio']]]) {
    made.length = 0;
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

test('the picture keeps its shape and uses even numbers', () => {
  assert.deepStrictEqual(ca.frameSize(720, 1280), { width: 360, height: 640 });
  assert.deepStrictEqual(ca.frameSize(1920, 1080), { width: 640, height: 360 });
});
