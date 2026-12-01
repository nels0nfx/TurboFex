// v2.2.0: the bot connects to the user dashboard on the pairing site (core/dashlink.js, commands/dashboard.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-dash-'));
const dash = require('../core/dashlink');
const cmd = require('../commands/dashboard');
const i18n = require('../core/i18n');

const KEY = 'a1b2c3d4e5f60718.0123456789abcdef0123456789abcdef';
const cfg = { pairSiteUrl: 'https://pair.example.com/' };
const res = (status, json) => ({ status, ok: status < 300, json: async () => json || {} });
const ROOT = path.join(__dirname, '..');
const CODES = ['fr', 'es', 'pt', 'ar', 'id'];
const count = (s, ch) => s.split(ch).length - 1;

function run(args, { isGroup = false, fetchFn } = {}) {
  const out = [];
  const real = globalThis.fetch;
  if (fetchFn) globalThis.fetch = fetchFn;
  return cmd.run({ args, reply: async (t) => out.push(t), prefix: '.', isGroup, config: cfg }).then(() => { globalThis.fetch = real; return out.join('\n'); }, (e) => { globalThis.fetch = real; throw e; });
}

test('a key is saved only when it looks right', () => {
  assert.strictEqual(dash.saveKey('nope'), false);
  assert.strictEqual(dash.saveKey(''), false);
  assert.strictEqual(dash.saveKey(null), false);
  assert.strictEqual(dash.getKey(), '');
  assert.strictEqual(dash.saveKey(KEY.toUpperCase()), true);
  assert.strictEqual(dash.getKey(), KEY);
});

test('the heartbeat sends the key and a short report; nothing private', async () => {
  const calls = [];
  const ok = await dash.beat(cfg, async (url, o) => { calls.push([url, o.headers.authorization, JSON.parse(o.body)]); return res(200, { ok: true, next: 120 }); });
  assert.strictEqual(ok, true);
  assert.strictEqual(calls[0][0], 'https://pair.example.com/api/bot/heartbeat');
  assert.strictEqual(calls[0][1], 'Bearer ' + KEY);
  assert.deepStrictEqual(Object.keys(calls[0][2]).sort(), ['mode', 'plat', 'up', 'v']);
  assert.strictEqual(calls[0][2].v, require('../package.json').version);
});

test('a site that is asleep changes nothing; a 401 makes the bot forget the key', async () => {
  assert.strictEqual(await dash.beat(cfg, async () => { throw new Error('offline'); }), false);
  assert.strictEqual(dash.getKey(), KEY);
  assert.strictEqual(await dash.beat(cfg, async () => res(503)), false);
  assert.strictEqual(dash.getKey(), KEY);
  assert.strictEqual(await dash.beat(cfg, async () => res(401)), false);
  assert.strictEqual(dash.getKey(), '');
  assert.strictEqual(await dash.beat(cfg, async () => { throw new Error('must not be called'); }), false);
});

test('without a key, start does nothing; with one it reports and can be stopped', async () => {
  assert.strictEqual(dash.start(cfg), false);
  dash.saveKey(KEY);
  let n = 0;
  assert.strictEqual(dash.start(cfg, async () => { n++; return res(200); }), true);
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(n, 1);
  dash.stop();
});

test('.dashboard: the link comes back in a private chat only, with the real address', async () => {
  dash.saveKey(KEY);
  const calls = [];
  const fetchFn = async (url, o) => { calls.push(url); return res(200, { ok: true, url: 'https://pair.example.com/dashboard#in=' + 'x'.repeat(40), minutes: 5 }); };
  const text = await run([], { fetchFn });
  assert.match(text, /https:\/\/pair\.example\.com\/dashboard#in=x{40}/);
  assert.match(text, /works once and expires in 5 min/);
  const group = await run([], { isGroup: true, fetchFn });
  assert.ok(!/#in=/.test(group), 'never in a group');
  assert.strictEqual(calls.length, 1, 'no request is made from a group');
  assert.match(group, /private chat/);
});

test('.dashboard: every failure says what to do next and never claims success', async () => {
  dash.saveKey(KEY);
  assert.match(await run([], { fetchFn: async () => res(503) }), /not open yet[\s\S]*try again later/i);
  assert.match(await run([], { fetchFn: async () => res(429) }), /Too many tries[\s\S]*Wait a moment/);
  assert.match(await run([], { fetchFn: async () => { throw new Error('x'); } }), /could not reach[\s\S]*Try again/);
  assert.match(await run([], { fetchFn: async () => res(401) }), /not connected yet[\s\S]*link your number once more/);   // the key was refused: it is forgotten
  assert.strictEqual(dash.getKey(), '');
  assert.match(await run([]), /not connected yet/);
  assert.match(await run(['status']), /Not connected/);
  for (const t of [await run([]), await run(['off'])]) assert.ok(!/undefined|\[object|Error|stack/i.test(t));
});

test('.dashboard status and off', async () => {
  dash.saveKey(KEY);
  assert.match(await run(['status']), /Status:\* Connected/);
  const calls = [];
  const text = await run(['off'], { fetchFn: async (url) => { calls.push(url); return res(200, { ok: true }); } });
  assert.match(text, /Dashboard disconnected/);
  assert.match(calls[0], /\/api\/bot\/dash\/unlink$/);
  assert.strictEqual(dash.getKey(), '');
  assert.match(await run(['off']), /not connected/);
});

test('the command is for the real owner only and is registered', () => {
  assert.strictEqual(cmd.realOwnerOnly, true);
  assert.strictEqual(cmd.category, 'owner');
  assert.ok(fs.existsSync(path.join(ROOT, 'commands', 'dashboard.js')));
});

test('the login collection saves the key (session ID download and the one-file launcher)', () => {
  const sid = fs.readFileSync(path.join(ROOT, 'core', 'sessionid.js'), 'utf8');
  assert.ok(/x-tfx-bot-key/.test(sid) && /dashlink/.test(sid));
  const launcher = fs.readFileSync(path.join(ROOT, 'tools', 'deploy-index.js'), 'utf8');
  assert.ok(/x-tfx-bot-key/.test(launcher) && /dash-key\.txt/.test(launcher));
  const conn = fs.readFileSync(path.join(ROOT, 'whatsapp', 'connection.js'), 'utf8');
  assert.ok(/dashlink'\)\.start\(/.test(conn) && /dashlink'\)\.stop\(/.test(conn));
});

test('every language has the dashboard messages with the same changing parts and code marks', () => {
  const keys = Object.keys(require('../core/lang/dash-fr'));
  assert.strictEqual(keys.length, 22);
  for (const code of CODES) {
    const lang = require(`../core/lang/dash-${code}`);
    assert.deepStrictEqual(Object.keys(lang), keys, code);
    for (const k of keys) {
      assert.strictEqual(count(lang[k], '{}'), count(k, '{}'), `${code}: "${k}" keeps every {}`);
      assert.strictEqual(count(lang[k], '`'), count(k, '`'), `${code}: "${k}" keeps the \` marks`);
      assert.strictEqual(lang[k].trim().length > 0, true);
    }
  }
});

test('the English texts are still written like that in the command', () => {
  const src = fs.readFileSync(path.join(ROOT, 'commands', 'dashboard.js'), 'utf8').replace(/\\`/g, '`').replace(/\\n/g, '\n').replace(/\$\{[\w.]+\}/g, '{}').replace(/\\'/g, "'");
  const missing = [];
  for (const k of Object.keys(require('../core/lang/dash-fr'))) for (const part of k.split('{}')) { const p = part.trim(); if (p.length > 3 && !src.includes(p)) missing.push(p); }
  assert.deepStrictEqual(missing, []);
});

test('a reply is translated line by line', () => {
  const fr = i18n.translate('🔐 *Your dashboard*\n▸ *Open:* https://x.test/dashboard#in=abc\n▸ _The link works once, and expires in 5 min. Keep it to yourself._', 'fr');
  assert.match(fr, /Ton tableau de bord/);
  assert.match(fr, /https:\/\/x\.test\/dashboard#in=abc/);
  assert.match(fr, /expire dans 5 min|and expires in 5 min/);
  assert.match(i18n.translate('▸ Wait a moment and send `.dashboard` again.', 'es'), /Espera un momento y envía `\.dashboard`/);
});

test('no other translation rule catches a dashboard line first: every line is really translated in every language', () => {
  const sample = (k) => k.replace('{}', '5');
  for (const code of CODES) for (const k of Object.keys(require('../core/lang/dash-fr'))) {
    const out = i18n.translate(sample(k), code);
    assert.notStrictEqual(out, sample(k), `${code}: "${k}" must be translated`);
  }
});

test('the replies keep the product format (R1): ▸ lines, no internal words in what people read', () => {
  const src = fs.readFileSync(path.join(ROOT, 'commands', 'dashboard.js'), 'utf8');
  const shown = [...src.matchAll(/reply\((['`])([\s\S]*?)\1\)/g)].map((m) => m[2]).join('\n');
  assert.ok(shown.length > 200);
  assert.ok(!/heartbeat|token|server|database|api\b|undefined/i.test(shown), 'no internal words');
  assert.ok(/▸/.test(shown));
});
