// v2.5.6: stickers with sound. Real ffmpeg and the real Baileys media code run here; only the upload to WhatsApp is faked.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const media = require('../whatsapp/media');
const ss = require('../whatsapp/soundsticker');
const baileys = require('../core/baileys');

const ffmpeg = media.ffmpegBinary();
const have = (() => { try { execFileSync(ffmpeg, ['-version'], { stdio: 'ignore' }); return true; } catch (e) { return false; } })();
const skip = have ? false : 'ffmpeg is not installed here';
const tmp = (n) => path.join(os.tmpdir(), `tfx-test-${process.pid}-${n}`);
function makeVideo(name, { audio, seconds = 3 }) {
  const out = tmp(name);
  const args = ['-y', '-f', 'lavfi', '-i', `testsrc=duration=${seconds}:size=320x240:rate=15`];
  if (audio) args.push('-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`);
  args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p');
  if (audio) args.push('-c:a', 'aac', '-shortest');
  args.push('-f', 'mp4', out);
  execFileSync(ffmpeg, args, { stdio: 'ignore' });
  const buf = fs.readFileSync(out); fs.rmSync(out, { force: true }); return buf;
}

test('a video with sound becomes an animated WebP plus an Ogg Opus clip of the SAME length; a silent video does not', { skip }, async () => {
  const withSound = await ss.fromVideo(makeVideo('a', { audio: true, seconds: 3 }));
  assert.ok(withSound, 'a sound sticker was made');
  assert.strictEqual(withSound.webp.toString('latin1', 0, 4), 'RIFF'); assert.strictEqual(withSound.webp.toString('latin1', 8, 12), 'WEBP');
  assert.ok(withSound.webp.length <= ss.MAX_WEBP, `sticker ${withSound.webp.length} bytes`);
  assert.strictEqual(withSound.ogg.toString('latin1', 0, 4), 'OggS'); assert.ok(withSound.ogg.toString('latin1').includes('OpusHead'), 'it is Opus');
  assert.ok(withSound.seconds > 2.5 && withSound.seconds < 3.3, `animation ${withSound.seconds}s`);
  const f = tmp('o.ogg'); fs.writeFileSync(f, withSound.ogg);
  let described = '';
  try { execFileSync(ffmpeg, ['-hide_banner', '-i', f], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }); } catch (e) { described = String(e.stderr || ''); } // ffmpeg -i without an output always "fails": its description is what we read
  fs.rmSync(f, { force: true });
  const m = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(described);
  assert.ok(m, 'the audio length could be read'); assert.match(described, /Audio: opus, 48000 Hz, mono/);
  const oggSeconds = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  assert.ok(Math.abs(oggSeconds - withSound.seconds) < 0.25, `sound ${oggSeconds}s vs animation ${withSound.seconds}s`);
  assert.strictEqual(await ss.fromVideo(makeVideo('b', { audio: false })), null, 'no sound in the video: a normal sticker is made instead');
});

test('a long video is cut to 8 seconds, picture and sound together', { skip }, async () => {
  const r = await ss.fromVideo(makeVideo('c', { audio: true, seconds: 14 }));
  assert.ok(r && r.seconds <= 8.2 && r.seconds > 7, `animation ${r && r.seconds}s`);
});

test('the WebP length reader adds up the frame times', () => {
  const frame = (ms) => { const b = Buffer.alloc(8 + 16); b.write('ANMF', 0, 'latin1'); b.writeUInt32LE(16, 4); b.writeUIntLE(ms, 8 + 12, 3); return b; };
  const body = Buffer.concat([Buffer.from('WEBP'), frame(100), frame(250), frame(150)]);
  const head = Buffer.alloc(8); head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(body.length, 4);
  assert.strictEqual(ss.webpSeconds(Buffer.concat([head, body])), 0.5); assert.strictEqual(ss.webpSeconds(Buffer.from('not a webp at all')), 0);
});

test('the send hook turns a sticker that carries sound into the WhatsApp sound-sticker wrapper (134 > sticker > audio), and touches nothing else', async () => {
  const lib = await baileys.load();
  const P = lib.proto;
  const audio = { url: 'https://x/a', mimetype: ss.MIME, seconds: 3, ptt: false };
  const patched = ss.patch({ messageContextInfo: { deviceListMetadata: {} }, stickerMessage: { url: 'https://x/s', mimetype: 'image/webp', isAnimated: true, audioMessage: audio } });
  assert.ok(!patched.stickerMessage, 'no plain sticker is left'); assert.ok(patched.messageContextInfo, 'other parts stay');
  const back = P.Message.decode(P.Message.encode(P.Message.create(patched)).finish());
  const inner = back.audioStickerMessage.message.stickerMessage;
  assert.strictEqual(inner.audioMessage.mimetype, 'audio/ogg; codecs=opus'); assert.strictEqual(inner.audioMessage.seconds, 3); assert.ok(inner.isAnimated);
  assert.ok(Buffer.from(P.Message.StickerMessage.encode(P.Message.StickerMessage.create(patched.audioStickerMessage.message.stickerMessage)).finish()).toString('hex').includes('c00100'), 'field 24 is written as 0');
  const plain = { stickerMessage: { url: 'u', mimetype: 'image/webp' } };
  assert.strictEqual(ss.patch(plain), plain, 'a normal sticker is untouched'); const text = { conversation: 'hi' };
  assert.strictEqual(ss.patch(text), text); assert.strictEqual(ss.patch(undefined), undefined);
});

test('send(): both files are prepared with the real Baileys code, linked together, labelled correctly, and sent as ONE message', { skip }, async () => {
  const r = await ss.fromVideo(makeVideo('d', { audio: true, seconds: 2 }));
  const uploads = []; const relayed = [];
  const sock = { user: { id: '2349000000000:1@s.whatsapp.net' }, logger: { debug() {}, info() {}, warn() {}, error() {}, child() { return this; } },
    waUploadToServer: async (stream, opts) => { uploads.push(opts.mediaType); return { mediaUrl: `https://mmg.whatsapp.net/${opts.mediaType}/x`, directPath: `/v/${opts.mediaType}` }; },
    relayMessage: async (jid, message, o) => { relayed.push({ jid, message, o }); } };
  await ss.send(sock, '2348000000000@s.whatsapp.net', undefined, r);
  assert.deepStrictEqual(uploads.sort(), ['audio', 'sticker'], 'the sticker and its sound were uploaded separately');
  assert.strictEqual(relayed.length, 1, 'one message, not two');
  const stk = relayed[0].message.stickerMessage;
  assert.ok(stk, 'a plain sticker is what Baileys sees, so it labels the message a sticker');
  assert.strictEqual(stk.audioMessage.mimetype, 'audio/ogg; codecs=opus'); assert.strictEqual(stk.audioMessage.ptt, false); assert.ok(stk.audioMessage.seconds >= 1);
  assert.ok(stk.audioMessage.mediaKey && stk.audioMessage.fileEncSha256 && stk.audioMessage.directPath, 'the audio has its own encryption details');
  assert.ok(stk.mediaKey && stk.directPath && stk.isAnimated, 'the sticker has its own');
  assert.notDeepStrictEqual(Buffer.from(stk.mediaKey), Buffer.from(stk.audioMessage.mediaKey), 'two different keys');
  const wire = ss.patch(relayed[0].message);
  assert.ok(wire.audioStickerMessage.message.stickerMessage.audioMessage);
});

test('the kill switch: STICKER_SOUND=off turns it off', () => {
  const was = process.env.STICKER_SOUND;
  try { process.env.STICKER_SOUND = 'off'; assert.strictEqual(ss.enabled(), false); process.env.STICKER_SOUND = ''; assert.strictEqual(ss.enabled(), true); delete process.env.STICKER_SOUND; assert.strictEqual(ss.enabled(), true); }
  finally { if (was === undefined) delete process.env.STICKER_SOUND; else process.env.STICKER_SOUND = was; }
});

test('the sticker command: a video with sound goes the sound way; silent video, "nosound", the switch, or any failure fall back to the normal sticker', async () => {
  const cmd = require('../commands/sticker');
  const handleOrig = media.handle; const toStickerOrig = media.toSticker;
  const sentNormal = []; const soundSent = [];
  const realSend = ss.send; const realFrom = ss.fromVideo;
  media.handle = async (ctx, kinds, hint, fn) => fn({ kind: ctx.kind }, Buffer.from('video'));
  media.toSticker = async () => Buffer.from('webp');
  const mk = (kind, rest = '') => ({ kind, rest, jid: 'j@s.whatsapp.net', msg: {}, sock: { sendMessage: async (j, c) => { sentNormal.push(c); } } });
  try {
    ss.fromVideo = async () => ({ webp: Buffer.from('w'), ogg: Buffer.from('o'), seconds: 2 }); ss.send = async () => { soundSent.push(1); };
    await cmd.run(mk('video')); assert.strictEqual(soundSent.length, 1); assert.strictEqual(sentNormal.length, 0);
    await cmd.run(mk('video', 'nosound')); assert.strictEqual(soundSent.length, 1, 'nosound: not again'); assert.strictEqual(sentNormal.length, 1);
    await cmd.run(mk('image')); assert.strictEqual(soundSent.length, 1, 'pictures never use sound'); assert.strictEqual(sentNormal.length, 2);
    ss.fromVideo = async () => null; await cmd.run(mk('video')); assert.strictEqual(sentNormal.length, 3, 'no sound track: normal sticker');
    ss.fromVideo = async () => { throw new Error('boom'); }; await cmd.run(mk('video')); assert.strictEqual(sentNormal.length, 4, 'a failure still gives a sticker');
    ss.fromVideo = async () => ({ webp: Buffer.from('w'), ogg: Buffer.from('o'), seconds: 2 }); ss.send = async () => { throw new Error('upload failed'); };
    await cmd.run(mk('video')); assert.strictEqual(sentNormal.length, 5, 'a failed send still gives a sticker');
  } finally { media.handle = handleOrig; media.toSticker = toStickerOrig; ss.send = realSend; ss.fromVideo = realFrom; }
});

test('the sound sticker gets the same pack name and author as a normal sticker, and the same fields (no explicit width or height)', { skip }, async () => {
  const store = require('../whatsapp/store');
  const { readExif } = (() => { try { return require('../core/webpexif'); } catch (e) { return {}; } })();
  const cfg = store.stickerCfg(); const was = { on: cfg.on, pack: cfg.pack, author: cfg.author };
  try {
    store.updateSticker((c) => { c.on = true; c.pack = 'My Pack'; c.author = 'Me'; });
    const r = await ss.fromVideo(makeVideo('e', { audio: true, seconds: 2 }));
    const withName = ss.credit(r.webp);
    assert.ok(withName.includes(Buffer.from('"sticker-pack-name":"My Pack"')) && withName.includes(Buffer.from('"sticker-pack-publisher":"Me"')), 'the pack name and author are inside the sticker');
    store.updateSticker((c) => { c.on = false; });
    assert.strictEqual(ss.credit(r.webp), r.webp, 'switched off in the settings: untouched, like a normal sticker');
    store.updateSticker((c) => { c.on = true; });
    const lib = await baileys.load();
    const up = { upload: async () => ({ mediaUrl: 'https://mmg/x', directPath: '/v/x' }), logger: { debug() {}, info() {}, warn() {}, error() {}, child() { return this; } } };
    const normal = await lib.prepareWAMessageMedia({ sticker: ss.credit(r.webp) }, up);
    const sent = []; const sock = { user: { id: '1:1@s.whatsapp.net' }, logger: up.logger, waUploadToServer: up.upload, relayMessage: async (j, m) => sent.push(m) };
    await ss.send(sock, '2348000000000@s.whatsapp.net', undefined, r);
    const mine = sent[0].stickerMessage;
    assert.strictEqual(mine.width, normal.stickerMessage.width); assert.strictEqual(mine.height, normal.stickerMessage.height); assert.ok(!mine.width && !mine.height, 'no explicit size');
    assert.ok(mine.fileLength > r.webp.length, 'the uploaded file is the one WITH the pack name');
  } finally { store.updateSticker((c) => { c.on = was.on; c.pack = was.pack; c.author = was.author; }); }
});

test('two stickers made from the SAME video are different files (picture and sound), so WhatsApp can never mix them up', { skip }, async () => {
  const crypto = require('crypto');
  const video = makeVideo('f', { audio: true, seconds: 2 });
  const a = await ss.fromVideo(video); const b = await ss.fromVideo(video);
  const h = (x) => crypto.createHash('sha256').update(x).digest('hex');
  assert.notStrictEqual(h(ss.credit(a.webp)), h(ss.credit(b.webp)), 'pictures differ (random pack id)');
  assert.notStrictEqual(h(a.ogg), h(b.ogg), 'sounds differ (random tag)');
});
