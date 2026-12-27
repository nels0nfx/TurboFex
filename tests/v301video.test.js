'use strict';
// 3.0.1: downloaded videos go out as H.264/AAC with a preview, length and size.
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const videoprep = require('../whatsapp/videoprep');
const media = require('../whatsapp/media');

function sample(codec, extra = []) {
  const f = path.join(os.tmpdir(), `tfx-test-${process.pid}-${codec}.mp4`);
  execFileSync(media.ffmpegBinary(), ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x568:duration=3:rate=15', '-f', 'lavfi', '-i', 'sine=duration=3', '-c:v', codec, ...extra, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', f]);
  const b = fs.readFileSync(f);
  fs.rmSync(f, { force: true });
  return b;
}
async function codecOf(buffer) {
  const f = path.join(os.tmpdir(), `tfx-test-${process.pid}-out.mp4`);
  fs.writeFileSync(f, buffer);
  let text = '';
  try { execFileSync(media.ffmpegBinary(), ['-hide_banner', '-i', f], { stdio: 'pipe' }); } catch (err) { text = String(err.stderr); }
  fs.rmSync(f, { force: true });
  return videoprep.details(text);
}

test('an H.264 video keeps its picture and gets a preview, length and size', async () => {
  const out = await videoprep.prepare(sample('libx264'));
  assert.strictEqual(out.width, 320); assert.strictEqual(out.height, 568); assert.strictEqual(out.seconds, 3);
  assert.ok(out.jpegThumbnail && out.jpegThumbnail[0] === 0xff);
  assert.strictEqual((await codecOf(out.video)).vcodec, 'h264');
  assert.ok(out.video.indexOf('moov') < out.video.indexOf('mdat'), 'the index is at the start');
});

test('another kind of video is turned into H.264 with AAC', async () => {
  const out = await videoprep.prepare(sample('mpeg4'));
  const d = await codecOf(out.video);
  assert.strictEqual(d.vcodec, 'h264'); assert.strictEqual(d.acodec, 'aac');
});

test('something that is not a video is passed on unchanged', async () => {
  const junk = Buffer.from('not a video');
  assert.deepStrictEqual(await videoprep.prepare(junk), { video: junk });
});
