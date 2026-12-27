// v2.2.1: the bot connects to the user dashboard on the pairing site (core/dashlink.js, commands/dashboard.js).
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
  assert.strictEqual(keys.length, 40);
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

test('the English texts are still written like that in the command and in the owner notices', () => {
  const src = ['commands/dashboard.js', 'core/dashcmd.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n').replace(/\\`/g, '`').replace(/\\n/g, '\n').replace(/\$\{[\w.]+\}/g, '{}').replace(/\\'/g, "'");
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

// ---------- v2.2.1: the control channel ----------
const crypto = require('crypto');
const dashcmd = require('../core/dashcmd');
const KP = crypto.generateKeyPairSync('ed25519');
const PUB = KP.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
const BOT = 'a1b2c3d4e5f60718';
let seqNo = Date.now();
const sign = (o = {}, key = KP.privateKey) => {
  const p = JSON.stringify({ b: BOT, s: ++seqNo, i: crypto.randomBytes(4).toString('hex'), t: 'status', a: {}, x: Date.now() + 60000, ...o });
  return { p, s: crypto.sign(null, Buffer.from(p), key).toString('base64') };
};
const fresh = () => { dashcmd.forget(); dashcmd.pin(PUB); };
function envOf() {
  const posted = [], sent = [];
  return { posted, sent, botId: BOT, offset: 0, sock: { user: { id: '111:2@s.whatsapp.net' }, sendMessage: async (jid, m) => { sent.push(m.text); } }, post: async (r) => { posted.push(r); return { status: 200 }; } };
}

test('the site key: only a well-formed key is kept, the first one stays, a different one is refused', () => {
  dashcmd.forget();
  assert.strictEqual(dashcmd.pin('nope'), 'bad');
  assert.strictEqual(dashcmd.verify(sign(), BOT).why, 'nokey', 'no command runs before a key is saved');
  assert.strictEqual(dashcmd.pin(PUB), 'ok');
  assert.strictEqual(dashcmd.pin(PUB), 'ok');
  assert.strictEqual(dashcmd.pin(crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64')), 'changed');
});

test('a command is checked: signature, bot, expiry, and it can never run twice', () => {
  fresh();
  assert.strictEqual(dashcmd.verify(sign(), BOT).ok, true);
  const good = sign(); assert.strictEqual(dashcmd.verify(good, BOT).ok, true);
  assert.strictEqual(dashcmd.verify(good, BOT).why, 'old', 'the same command again');
  assert.strictEqual(dashcmd.verify(sign({ s: 5 }), BOT).why, 'old', 'older than the last one');
  const t = sign(); assert.strictEqual(dashcmd.verify({ p: t.p.replace('status', 'restart'), s: t.s }, BOT).why, 'signature');
  assert.strictEqual(dashcmd.verify(sign({}, crypto.generateKeyPairSync('ed25519').privateKey), BOT).why, 'signature', 'signed by somebody else');
  assert.strictEqual(dashcmd.verify(sign({ b: 'f'.repeat(16) }), BOT).why, 'bad', 'meant for another bot');
  assert.strictEqual(dashcmd.verify(sign({ x: Date.now() - 1000 }), BOT).why, 'expired');
  assert.strictEqual(dashcmd.verify(sign({ x: Date.now() + 3600000 }), BOT).why, 'expired', 'too far ahead');
  assert.strictEqual(dashcmd.verify(sign({ x: Date.now() - 60000 }), BOT, 0).why, 'expired');
  assert.strictEqual(dashcmd.verify(sign({ x: Date.now() - 60000 }), BOT, -120000).ok, true, 'a bot clock that runs ahead of the site is allowed for (the site sends its own time)');
  for (const bad of [null, {}, { p: 1, s: 2 }, { p: 'x'.repeat(3000), s: 'a' }, { p: 'not json', s: 'AAAA' }]) assert.strictEqual(dashcmd.verify(bad, BOT).ok, false);
  assert.strictEqual(dashcmd.verify(sign({ s: 1.5 }), BOT).ok, false);
});

test('commands run: status, settings (all or nothing), unknown, and remote control switched off', async () => {
  fresh(); dashcmd.setRemote(true);
  const store = require('../whatsapp/store');
  let env = envOf();
  let r = await dashcmd.execute(sign({ t: 'status' }), env);
  assert.strictEqual(r.ran, true); assert.strictEqual(env.posted[0].ok, true); assert.strictEqual(env.posted[0].data.v, require('../package.json').version); assert.ok(env.posted[0].data.mem > 0);
  assert.strictEqual(env.sent.length, 0, 'a read-only command sends no notice');
  env = envOf();
  await dashcmd.execute(sign({ t: 'settings', a: { mode: 'public', prefix: '!', anticall: 'block', linkpreview: false, autoupdate: false } }), env);
  assert.deepStrictEqual(env.posted[0].data.applied, ['mode', 'prefix', 'anticall', 'linkpreview', 'autoupdate']);
  assert.deepStrictEqual([store.getMode(), store.effectivePrefix(), store.getAnticall(), store.getLinkPreview(), store.getAutoUpdate()], ['public', '!', 'block', false, false]);
  assert.match(env.sent[0], /Dashboard: settings changed[\s\S]*Not you\? Send `!dashboard off` now\./, 'the owner is told, with the way to stop it');
  env = envOf();
  await dashcmd.execute(sign({ t: 'settings', a: { mode: 'private', prefix: 'ab' } }), env);
  assert.strictEqual(env.posted[0].ok, false); assert.strictEqual(store.getMode(), 'public', 'one bad value and nothing changes');
  for (const a of [{ lang: 'zz' }, { owner: '1' }, {}, { prefix: '5' }]) { env = envOf(); await dashcmd.execute(sign({ t: 'settings', a }), env); assert.strictEqual(env.posted[0].ok, false); }
  store.setMode('private'); store.setPrefix(null); store.setAnticall('off'); store.setLinkPreview(true); store.setAutoUpdate(true);
  env = envOf(); r = await dashcmd.execute(sign({ t: 'shell', a: { cmd: 'ls' } }), env);
  assert.strictEqual(r.ran, false); assert.strictEqual(env.posted[0].ok, false);
  dashcmd.setRemote(false);
  env = envOf(); r = await dashcmd.execute(sign({ t: 'status' }), env);
  assert.deepStrictEqual([r.ran, r.why, env.posted[0].ok], [false, 'off', false]);
  env = envOf(); r = await dashcmd.execute(sign({ t: 'signin.code', a: { code: '123456' } }), env);
  assert.strictEqual(r.ran, true, 'a sign-in code is only a message to the owner, so it still works');
  assert.match(env.sent[0], /Your sign-in code[\s\S]*Code:\* 123456/);
  env = envOf(); r = await dashcmd.execute(sign({ t: 'signin.code', a: { code: '12' } }), env); assert.strictEqual(env.posted[0].ok, false);
  env = envOf(); r = await dashcmd.execute({ p: sign().p, s: 'AAAA' }, env); assert.deepStrictEqual([r.ran, r.why, env.posted.length], [false, 'signature', 0], 'a forged command gets no answer at all');
  dashcmd.setRemote(true);
});

test('update checks and installs; restart answers first, tells the owner, then restarts', async () => {
  fresh(); dashcmd.setRemote(true);
  const up = require('../core/updater'), rs = require('../core/restart'), saved = [up.getLatest, up.applyUpdate, rs.restartBot];
  const order = [];
  try {
    up.getLatest = async () => ({ ok: true, available: false, current: '2.2.0', latest: '2.2.0' });
    let env = envOf(); await dashcmd.execute(sign({ t: 'update', a: { apply: true } }), env);
    assert.deepStrictEqual(env.posted[0].data, { state: 'uptodate', current: '2.2.0', latest: '2.2.0' });
    up.getLatest = async () => ({ ok: true, available: true, current: '2.2.0', latest: '2.2.1', notes: '' });
    up.applyUpdate = async () => { order.push('applied'); return { version: '2.2.1', files: 3 }; };
    rs.restartBot = () => order.push('restart');
    env = envOf(); await dashcmd.execute(sign({ t: 'update', a: { apply: false } }), env);
    assert.strictEqual(env.posted[0].data.state, 'available'); assert.deepStrictEqual(order, [], 'checking installs nothing');
    env = envOf(); const post = env.post; env.post = async (r) => { order.push('answer'); return post(r); };
    await dashcmd.execute(sign({ t: 'update', a: { apply: true } }), env);
    assert.deepStrictEqual(order, ['applied', 'answer', 'restart']);
    assert.strictEqual(env.posted[0].data.state, 'installing'); assert.match(env.sent[0], /installing version 2\.2\.1/);
    up.getLatest = async () => ({ ok: false, reason: 'offline' });
    env = envOf(); await dashcmd.execute(sign({ t: 'update', a: {} }), env); assert.strictEqual(env.posted[0].ok, false);
    order.length = 0; up.getLatest = saved[0];
    env = envOf(); const p2 = env.post; env.post = async (r) => { order.push('answer'); return p2(r); }; env.sock.sendMessage = async () => { order.push('notice'); };
    await dashcmd.execute(sign({ t: 'restart' }), env);
    assert.deepStrictEqual(order, ['answer', 'notice', 'restart']);
  } finally { [up.getLatest, up.applyUpdate, rs.restartBot] = saved; }
});

test('the loop: polls, runs a signed command and reports it; a 401 forgets everything; an old site gets the plain report', async () => {
  fresh(); dashcmd.setRemote(true); dash.saveKey(KEY);
  const calls = [];
  const first = sign({ b: KEY.split('.')[0], t: 'status' });
  const fetchFn = async (url, o) => {
    calls.push([url.replace(cfg.pairSiteUrl.replace(/\/$/, ''), ''), JSON.parse(o.body)]);
    if (url.endsWith('/poll') && calls.filter((c) => c[0] === '/api/bot/poll').length === 1) return res(200, { ok: true, cmds: [first], next: 3600, t: Date.now(), pub: PUB });
    return res(200, { ok: true });
  };
  assert.strictEqual(dash.start(cfg, fetchFn, { sock: envOf().sock }), true);
  await new Promise((r) => setTimeout(r, 150));
  dash.stop();
  assert.strictEqual(calls[0][0], '/api/bot/poll');
  assert.deepStrictEqual(Object.keys(calls[0][1]).sort(), ['cfg', 'db', 'mem', 'mode', 'node', 'plat', 'remote', 'up', 'v']);
  assert.strictEqual(calls[1][0], '/api/bot/result'); assert.strictEqual(calls[1][1].ok, true); assert.strictEqual(calls[1][1].id, JSON.parse(first.p).i);
  assert.ok(!JSON.stringify(calls).match(/ownerNumber|session|creds|password/i), 'no login or private data is sent');
  // a changed site key: nothing runs
  fresh(); const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
  const c2 = []; dash.start(cfg, async (url, o) => { c2.push(url); return res(200, { ok: true, cmds: [sign({ b: KEY.split('.')[0] })], next: 3600, t: Date.now(), pub: other }); });
  await new Promise((r) => setTimeout(r, 100)); dash.stop();
  assert.deepStrictEqual(c2.map((u) => u.split('/').pop()), ['poll'], 'no answer, nothing run');
  // an old site (no poll): plain heartbeat
  const c3 = []; dash.start(cfg, async (url) => { c3.push(url.split('/').pop()); return res(url.endsWith('/poll') ? 404 : 200); });
  await new Promise((r) => setTimeout(r, 100)); dash.stop();
  assert.deepStrictEqual(c3, ['poll', 'heartbeat']);
  // 401: the key and the saved site key are forgotten, the loop ends
  dashcmd.pin(PUB);
  let n = 0; dash.start(cfg, async () => { n++; return res(401); });
  await new Promise((r) => setTimeout(r, 100));
  assert.strictEqual(dash.getKey(), ''); assert.ok(!fs.existsSync(dashcmd.SITE_FILE())); assert.strictEqual(n, 1);
});

test('.dashboard remote: on, off and status; the owner can always switch remote control off from WhatsApp', async () => {
  dashcmd.setRemote(true);
  assert.match(await run(['remote', 'off']), /Remote control is off[\s\S]*Sign-in codes still arrive/);
  assert.strictEqual(dashcmd.remoteOn(), false);
  assert.match(await run(['status']), /Remote control:\* Off/);
  assert.match(await run(['remote']), /Remote control[\s\S]*dashboard remote on[\s\S]*dashboard remote off/);
  assert.match(await run(['remote', 'on']), /Remote control is on[\s\S]*told here every time/);
  assert.strictEqual(dashcmd.remoteOn(), true);
  assert.ok(!/Remote control is/.test(await run(['remote', 'off'], { isGroup: true })) && dashcmd.remoteOn() === true, 'not from a group');
});
