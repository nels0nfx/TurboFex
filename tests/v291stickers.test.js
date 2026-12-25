// v2.9.1: stickers have no black gaps, keep their shape and keep see-through areas. Real sharp and ffmpeg.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const media = require('../whatsapp/media');

let sharp = null;
try { sharp = require('sharp'); } catch (e) { /* skipped below */ }
const ffmpeg = media.ffmpegBinary();
const have = (() => { try { execFileSync(ffmpeg, ['-version'], { stdio: 'ignore' }); return true; } catch (e) { return false; } })();
const skip = sharp && have ? false : 'sharp or ffmpeg is not installed here';

const RED = { r: 220, g: 40, b: 40, alpha: 1 };
const BLACK = { r: 0, g: 0, b: 0, alpha: 1 };
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
const FULL = { full: true }; // the whole picture, not cut to a square
// a picture of size w x h in colour bg, with a box of iw x ih in colour fg in the middle
const picture = (w, h, fg, iw, ih, bg = fg) => sharp({ create: { width: w, height: h, channels: 4, background: bg } })
  .composite([{ input: { create: { width: iw, height: ih, channels: 4, background: fg } } }]);

function video(name, args) {
  const out = path.join(os.tmpdir(), `tfx-test-${process.pid}-${name}`);
  execFileSync(ffmpeg, ['-y', ...args, out], { stdio: 'ignore' });
  const buf = fs.readFileSync(out);
  fs.rmSync(out, { force: true });
  return buf;
}
const plain = (size, extra = []) => ['-f', 'lavfi', '-i', `color=c=red:size=${size}:rate=10:duration=1`, ...extra, '-pix_fmt', 'yuv420p'];

// size of the visible part of each frame, and how many visible pixels are black
async function look(webp) {
  const meta = await sharp(webp, { animated: true }).metadata();
  const height = meta.pageHeight || meta.height;
  const data = await sharp(webp, { animated: true }).ensureAlpha().raw().toBuffer();
  const frames = [];
  for (let p = 0; p < (meta.pages || 1); p += 1) {
    let x0 = meta.width; let y0 = height; let x1 = -1; let y1 = -1; let black = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < meta.width; x += 1) {
        const i = ((p * height + y) * meta.width + x) * 4;
        if (data[i + 3] <= 8) continue;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        if (data[i] < 24 && data[i + 1] < 24 && data[i + 2] < 24) black += 1;
      }
    }
    frames.push({ w: x1 - x0 + 1, h: y1 - y0 + 1, black });
  }
  return { width: meta.width, height, frames };
}

async function expect(webp, w, h, what) {
  const got = await look(webp);
  assert.deepStrictEqual([got.width, got.height], [512, 512], what);
  for (const f of got.frames) {
    assert.ok(Math.abs(f.w - w) <= 4 && Math.abs(f.h - h) <= 4, `${what}: picture is ${f.w}x${f.h}, wanted ${w}x${h}`);
    assert.strictEqual(f.black, 0, `${what}: has black areas`);
  }
}

test('with "full", pictures keep their shape, with see-through space around them', { skip }, async () => {
  await expect(await media.toSticker('image', await picture(600, 600, RED, 600, 600).png().toBuffer(), FULL), 512, 512, 'square');
  await expect(await media.toSticker('image', await picture(400, 800, RED, 400, 800).jpeg().toBuffer(), FULL), 256, 512, 'portrait');
  await expect(await media.toSticker('image', await picture(800, 400, RED, 800, 400).jpeg().toBuffer(), FULL), 512, 256, 'landscape');
  const turned = await picture(800, 400, RED, 800, 400).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  await expect(await media.toSticker('image', turned, FULL), 256, 512, 'a photo taken sideways');
});

test('black bars and empty margins are trimmed, black drawings on see-through pictures stay', { skip }, async () => {
  await expect(await media.toSticker('image', await picture(600, 800, RED, 600, 300, BLACK).jpeg().toBuffer(), FULL), 512, 256, 'letterbox');
  await expect(await media.toSticker('image', await picture(800, 800, RED, 200, 100, CLEAR).png().toBuffer()), 512, 256, 'see-through margins');
  const art = await look(await media.toSticker('image', await picture(600, 600, BLACK, 300, 300, CLEAR).png().toBuffer()));
  assert.strictEqual(art.frames[0].black, 512 * 512, 'a black drawing is not trimmed away');
});

// ten frames of a small square moving across a see-through picture
const moving = () => Promise.all(Array.from({ length: 10 }, (_, k) => sharp({ create: { width: 320, height: 320, channels: 4, background: CLEAR } })
  .composite([{ input: { create: { width: 40, height: 40, channels: 4, background: RED } }, left: k * 28, top: 140 }]).raw().toBuffer()));

// every frame must show about as much as the first one (a growing amount means the square leaves a trail)
async function noTrail(webp, what) {
  const meta = await sharp(webp, { animated: true }).metadata();
  const data = await sharp(webp, { animated: true }).ensureAlpha().raw().toBuffer();
  assert.strictEqual(meta.pages, 10, `${what}: frames`);
  const size = 512 * 512 * 4;
  const shown = Array.from({ length: 10 }, (_, p) => {
    let n = 0;
    for (let i = p * size + 3; i < (p + 1) * size; i += 4) if (data[i] > 128) n += 1;
    return n;
  });
  assert.ok(Math.max(...shown) < Math.min(...shown) * 1.2, `${what}: ${shown.join(' ')}`);
}

test('animated pictures keep their frames and see-through areas', { skip }, async () => {
  const raw = Buffer.concat(await moving());
  const input = await sharp(raw, { raw: { width: 320, height: 3200, channels: 4, pageHeight: 320 } }).webp({ loop: 0, delay: Array(10).fill(100) }).toBuffer();
  await noTrail(await media.toSticker('image', input), 'animated WebP');
});

test('a see-through video with a moving shape leaves no trail', { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-test-'));
  try {
    const frames = await moving();
    for (let k = 0; k < frames.length; k += 1) await sharp(frames[k], { raw: { width: 320, height: 320, channels: 4 } }).png().toFile(path.join(dir, `f${k}.png`));
    const webm = video('m.webm', ['-framerate', '10', '-i', path.join(dir, 'f%d.png'), '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0']);
    const out = await media.toSticker('video', webm);
    const meta = await sharp(out, { animated: true }).metadata();
    assert.ok(meta.pages >= 10, 'still moving');
    const data = await sharp(out, { animated: true }).ensureAlpha().raw().toBuffer();
    const size = 512 * 512 * 4;
    const shown = Array.from({ length: meta.pages }, (_, p) => {
      let n = 0;
      for (let i = p * size + 3; i < (p + 1) * size; i += 4) if (data[i] > 128) n += 1;
      return n;
    });
    assert.ok(Math.max(...shown) < Math.min(...shown) * 1.2, `trail or cut-off shape: ${shown.join(' ')}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('videos never get black padding or black sidebars', { skip }, async () => {
  await expect(await media.toSticker('video', video('l.mp4', plain('640x360')), FULL), 512, 288, 'landscape video');
  await expect(await media.toSticker('video', video('p.mp4', plain('360x640')), FULL), 288, 512, 'portrait video');
  await expect(await media.toSticker('video', video('b.mp4', plain('640x360', ['-vf', 'pad=640:640:0:140:black'])), FULL), 512, 288, 'letterboxed video');
  await expect(await media.toSticker('video', video('s.mp4', plain('360x480', ['-vf', 'setsar=16/9'])), FULL), 512, 384, 'video with non-square pixels');
});

test('a see-through WebM (Telegram video sticker) stays see-through', { skip }, async () => {
  const webm = video('t.webm', ['-f', 'lavfi', '-i', 'color=c=red:size=320x180:rate=10:duration=1', '-vf', 'format=yuva420p,pad=320:320:0:70:color=black@0', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p']);
  await expect(await media.toSticker('video', webm), 512, 288, 'WebM');
});

test('without "full", tall and wide pictures and videos fill the square; tall ones keep the top', { skip }, async () => {
  await expect(await media.toSticker('image', await picture(400, 800, RED, 400, 800).jpeg().toBuffer()), 512, 512, 'portrait');
  await expect(await media.toSticker('image', await picture(800, 400, RED, 800, 400).png().toBuffer()), 512, 512, 'landscape');
  await expect(await media.toSticker('video', video('fp.mp4', plain('360x640'))), 512, 512, 'portrait video');
  await expect(await media.toSticker('video', video('fl.mp4', plain('640x360'))), 512, 512, 'landscape video');
  // a tall picture, green on top and red below: the green top survives
  const tall = await sharp({ create: { width: 400, height: 800, channels: 4, background: RED } })
    .composite([{ input: { create: { width: 400, height: 100, channels: 4, background: { r: 0, g: 200, b: 0, alpha: 1 } } }, left: 0, top: 0 }]).png().toBuffer();
  const top = await sharp(await media.toSticker('image', tall)).ensureAlpha().raw().toBuffer();
  assert.ok(top[1] > 150 && top[0] < 80, 'the top is kept');
});
