// v2.5.5: safer packages, login policy for private downloads, cookie expiry, dropped-message log, upload retry.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { DATA } = require('../core/paths');
const store = require('../whatsapp/store');
const jar = require('../core/cookiejar');
const ytdlp = require('../core/ytdlp');
const tourl = require('../core/tourl');
const droplog = require('../whatsapp/droplog');

const COOKIES = path.join(DATA, 'cookies.txt');
const NOW = Date.UTC(2026, 11, 10) / 1000;
const line = (domain, name, exp) => `${domain}\tTRUE\t/\tTRUE\t${exp}\t${name}\tvalue`;

test('the packages with known holes are pinned to their fixed versions, and image and zip work', async () => {
  const dep = require('../package.json').dependencies;
  assert.strictEqual(require('../package.json').optionalDependencies.sharp, '0.35.6'); assert.strictEqual(dep['adm-zip'], '0.6.1');
  const sharp = require('sharp');
  const png = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 1 } } }).png().toBuffer();
  const webp = await sharp(png).resize(32, 32).webp().toBuffer();
  assert.strictEqual((await sharp(webp).metadata()).format, 'webp');
  const AdmZip = require('adm-zip');
  const z = new AdmZip(); z.addFile('a/package.json', Buffer.from('{"version":"9.9.9"}'));
  assert.strictEqual(JSON.parse(new AdmZip(z.toBuffer()).readAsText('a/package.json')).version, '9.9.9');
});

test('cookie expiry: the login cookie decides, session logins and expired logins are told apart, no values are returned', () => {
  const text = [line('.instagram.com', 'csrftoken', NOW + 365 * 86400), line('.instagram.com', 'sessionid', NOW + 10 * 86400), line('.facebook.com', 'xs', NOW - 86400), line('.tiktok.com', 'sessionid', 0)].join('\n');
  const rows = Object.fromEntries(jar.expiry(text, NOW * 1000).map((r) => [r.site, r]));
  assert.strictEqual(rows['instagram.com'].days, 10, 'sessionid, not the one-year helper cookie');
  assert.ok(rows['facebook.com'].days < 0); assert.strictEqual(rows['tiktok.com'].days, null);
  assert.ok(!JSON.stringify(rows).includes('value'));
});

test('login policy: with "owner only", other people get no login on private sites, but YouTube keeps its bot-check cookies', () => {
  fs.mkdirSync(path.dirname(COOKIES), { recursive: true });
  fs.writeFileSync(COOKIES, `# Netscape HTTP Cookie File\n${line('.instagram.com', 'sessionid', NOW + 86400)}\n`);
  try {
    store.setAuto('cookiewho', 'all');
    assert.strictEqual(ytdlp.loginFor(false), true);
    store.setAuto('cookiewho', 'owner');
    assert.strictEqual(ytdlp.loginFor(false), false); assert.strictEqual(ytdlp.loginFor(true), true, 'the owner always has it');
    assert.deepStrictEqual(ytdlp.cookieArgs('https://www.instagram.com/p/abc/', false), [], 'no login for others');
    assert.deepStrictEqual(ytdlp.cookieArgs('https://www.instagram.com/p/abc/', true), ['--cookies', COOKIES]);
    assert.deepStrictEqual(ytdlp.cookieArgs('https://youtu.be/xyz', false), ['--cookies', COOKIES], 'YouTube is not a private-post login');
    assert.deepStrictEqual(ytdlp.cookieArgs('https://notyoutube.com.evil.io/x', false), [], 'a look-alike address is not YouTube');
  } finally { store.setAuto('cookiewho', 'all'); fs.rmSync(COOKIES, { force: true }); }
});

test('dropped messages leave one short line each 10 seconds per reason, showing only the last 4 digits', () => {
  const out = [];
  const msg = { key: { remoteJid: '2348012345678@s.whatsapp.net', fromMe: true } };
  assert.strictEqual(droplog.note('reason A', msg, { now: 100000, print: (t) => out.push(t) }), true);
  assert.strictEqual(droplog.note('reason A', msg, { now: 105000, print: (t) => out.push(t) }), false, 'throttled');
  assert.strictEqual(droplog.note('reason B', msg, { now: 105000, print: (t) => out.push(t) }), true, 'another reason is not throttled');
  assert.strictEqual(droplog.note('reason A', msg, { now: 112000, print: (t) => out.push(t) }), true);
  assert.match(out[0], /reason A \(chat \.\.\.5678, sent from the bot number\)/); assert.ok(!out.join('').includes('2348012345678'));
});

const resp = (status, body = '', headers = {}) => ({ ok: status >= 200 && status < 300, status, text: async () => body, arrayBuffer: async () => new ArrayBuffer(0), headers: { get: (k) => headers[k.toLowerCase()] || null } });
test('upload: a temporary server error on the main host is retried once before the next host is used; a total failure is the only error', async () => {
  tourl.setRetryPause(5);
  const buf = Buffer.from('abc'); const calls = []; const logs = []; const origLog = console.log; const origErr = console.error;
  console.log = (...a) => logs.push(['log', a.join(' ')]); console.error = (...a) => logs.push(['error', a.join(' ')]);
  try {
    let n = 0;
    const fetchFn = async (url, o) => {
      calls.push(`${o.method} ${url}`);
      if (o.method === 'POST' && url.includes('litterbox')) return ++n === 1 ? resp(500) : resp(200, 'https://litter.catbox.moe/a.bin');
      return resp(206, '', { 'content-range': 'bytes 0-0/3' });
    };
    const r = await tourl.upload(buf, { name: 'a.bin', fetchFn });
    assert.ok(r.ok); assert.strictEqual(r.host, 'litterbox'); assert.strictEqual(calls.filter((c) => c.startsWith('POST')).length, 2, 'the same host twice');
    assert.ok(!logs.some((l) => l[0] === 'error'), 'a recovered failure is not an error');
    logs.length = 0;
    const down = await tourl.upload(buf, { name: 'a.bin', fetchFn: async () => resp(503) });
    assert.strictEqual(down.ok, false); assert.strictEqual(down.why, 'down');
    assert.strictEqual(logs.filter((l) => l[0] === 'error').length, 1, 'one error line for a total failure');
    // a 4xx on the main host is not temporary: no repeat, straight to the next host
    calls.length = 0;
    await tourl.upload(buf, { name: 'a.bin', fetchFn: async (url, o) => { calls.push(url); return url.includes('litterbox') ? resp(412) : o.method === 'POST' ? resp(200, JSON.stringify({ files: [{ url: 'https://a.uguu.se/x.bin' }] })) : resp(206, '', { 'content-range': 'bytes 0-0/3' }); } });
    assert.strictEqual(calls.filter((c) => c.includes('litterbox')).length, 1);
  } finally { console.log = origLog; console.error = origErr; tourl.setRetryPause(700); }
});
