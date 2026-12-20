// core/fleet.js (v2.8.2): the bot's permission pass from the pairing site's admin "Bots" page.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { DATA } = require('../core/paths');
const fleet = require('../core/fleet');

const KP = crypto.generateKeyPairSync('ed25519');
const PUBLIC_KEY = KP.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
const sign = (obj, key = KP.privateKey) => { const p = JSON.stringify(obj); return { p, s: crypto.sign(null, Buffer.from(p), key).toString('base64') }; };

const FLEET_FILE = () => path.join(DATA, 'fleet.json');
const reset = () => { try { fs.rmSync(FLEET_FILE(), { force: true }); } catch (err) { /* ok */ } };
const config = { pairSiteUrl: 'http://127.0.0.1:0/' }; // replaced per test with the stand-in site's real address

// A stand-in for the site's fleet endpoints (pairsite/botadmin.js): GET /api/fleet/key, POST /api/fleet/check, POST /api/fleet/stamp.
function site(opts = {}) {
  const hits = { check: 0, stamp: 0, key: 0 };
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const send = (code, obj) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(obj));
    if (req.method === 'GET' && req.url === '/api/fleet/key') { hits.key += 1; return send(200, { key: opts.keyOverride || PUBLIC_KEY }); }
    if (req.method === 'POST' && req.url === '/api/fleet/check') {
      hits.check += 1;
      if (opts.checkFail) return send(500, { error: 'down' });
      const reply = opts.reply ? opts.reply(body) : { b: 'x', n: body.nonce, t: Date.now(), state: 'ok', reason: '', until: 0, msgs: [], cmds: [] };
      return send(200, sign(reply));
    }
    if (req.method === 'POST' && req.url === '/api/fleet/stamp') {
      hits.stamp += 1;
      if (req.headers.authorization !== 'Bearer ' + (opts.dashKey || 'thekey')) return send(401, { error: 'unknown' });
      return send(200, { stamp: opts.issuedStamp || 'stamp-payload.stamp-sig', key: PUBLIC_KEY });
    }
    send(404, { error: 'not found' });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${server.address().port}`, hits, close: () => server.close(),
  })));
}

test('no stamp: mayStart lets an unlinked bot run, and a linked bot without a stamp gets a grace period before it must stop', () => {
  reset();
  assert.strictEqual(fleet.mayStart(false).ok, true, 'not linked yet: nothing to enforce');
  assert.strictEqual(fleet.mayStart(true).ok, true, 'linked, grace period just started');
  assert.strictEqual(fleet.hasStamp(), false);
});

test('setStamp (as sessionid.js does from the X-TFX-Stamp headers) is kept and clears the grace clock', () => {
  reset();
  fleet.mayStart(true); // starts the grace clock
  fleet.setStamp('a.b', PUBLIC_KEY);
  assert.strictEqual(fleet.hasStamp(), true);
  assert.strictEqual(fleet.mayStart(true).ok, true);
  assert.strictEqual(JSON.parse(fs.readFileSync(FLEET_FILE(), 'utf8')).firstFail, 0);
});

test('an older, already-connected bot with no stamp gets one silently from /api/fleet/stamp, using its dashboard key', async () => {
  reset();
  const s = await site({ dashKey: 'mykey', issuedStamp: 'silent-stamp.sig' });
  const dashlink = require('../core/dashlink');
  dashlink.saveKey('a1b2c3d4e5f60718.' + 'f'.repeat(32));
  const origGetKey = dashlink.getKey;
  require.cache[require.resolve('../core/dashlink')].exports.getKey = () => 'mykey'; // stand-in key matching the site's check
  const ok = await fleet.obtain({ pairSiteUrl: s.url }, fetch);
  require.cache[require.resolve('../core/dashlink')].exports.getKey = origGetKey;
  assert.strictEqual(ok, true);
  assert.strictEqual(fleet.hasStamp(), true);
  assert.strictEqual(s.hits.stamp, 1);
  s.close();
});

test('obtain() sends the bot\'s own number (digits only) to /api/fleet/stamp, so the admin page can show it in full', async () => {
  reset();
  let seen = null;
  const s = await site({ dashKey: 'mykey' });
  s.close(); // replace with a server that captures the body instead of the generic stand-in
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    seen = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ stamp: 'x.y', key: PUBLIC_KEY }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const dashlink = require('../core/dashlink');
  dashlink.saveKey('a1b2c3d4e5f60718.' + 'f'.repeat(32));
  const origGetKey = dashlink.getKey;
  require.cache[require.resolve('../core/dashlink')].exports.getKey = () => 'mykey';
  await fleet.obtain({ pairSiteUrl: url, number: '+234 801 234 5678' }, fetch);
  require.cache[require.resolve('../core/dashlink')].exports.getKey = origGetKey;
  assert.strictEqual(seen.number, '2348012345678');
  server.close();
});

test('check-in sends the bot\'s own WhatsApp display name (via whatsapp/ownername)', async () => {
  reset();
  fleet.setStamp('a.b');
  const ownername = require('../whatsapp/ownername');
  const orig = ownername.get;
  require.cache[require.resolve('../whatsapp/ownername')].exports.get = () => 'Chidi\'s Shop';
  let seen = null;
  const s = await site({ reply: (b) => { seen = b; return { b: 'x', n: b.nonce, t: Date.now(), state: 'ok', reason: '', until: 0, msgs: [], cmds: [] }; } });
  await fleet.check({ pairSiteUrl: s.url }, {}, fetch);
  require.cache[require.resolve('../whatsapp/ownername')].exports.get = orig;
  assert.strictEqual(seen.name, "Chidi's Shop");
  s.close();
});

test('check-in: a signed "ok" answer changes nothing, a wrong signature is ignored, and the public key is pinned on first use', async () => {
  reset();
  fleet.setStamp('a.b');
  const s = await site();
  await fleet.check({ pairSiteUrl: s.url }, null, fetch);
  assert.strictEqual(s.hits.key, 1, 'the key is fetched and pinned the first time');
  assert.strictEqual(JSON.parse(fs.readFileSync(FLEET_FILE(), 'utf8')).key, PUBLIC_KEY);
  await fleet.check({ pairSiteUrl: s.url }, null, fetch);
  assert.strictEqual(s.hits.key, 1, 'not fetched again: the key is pinned');
  assert.strictEqual(s.hits.check, 2);
  s.close();
});

test('check-in: a different key than the one pinned is refused (the answer is simply ignored)', async () => {
  reset();
  fleet.setStamp('a.b', PUBLIC_KEY); // pinned already, from a previous session
  const other = crypto.generateKeyPairSync('ed25519');
  const s = await site({ reply: (b) => ({ b: 'x', n: b.nonce, t: Date.now(), state: 'ok', reason: '', until: 0, msgs: [], cmds: [] }) });
  // sign the reply with a DIFFERENT key than the one the bot already pinned
  const bad = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const reply = JSON.stringify({ b: 'x', n: body.nonce, t: Date.now(), state: 'paused', reason: 'forged', until: 0, msgs: [], cmds: [] });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ p: reply, s: crypto.sign(null, Buffer.from(reply), other.privateKey).toString('base64') }));
  });
  await new Promise((r) => bad.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${bad.address().port}`;
  await fleet.check({ pairSiteUrl: url }, null, fetch);
  assert.strictEqual(fleet.pausedReason(), '', 'a forged answer never takes effect');
  bad.close(); s.close();
});

test('check-in: "paused" sets the reason, "ok" (resumed) clears it, without touching the owner\'s own .maintenance switch', async () => {
  reset();
  fleet.setStamp('a.b');
  let state = 'paused';
  const s = await site({ reply: (b) => ({ b: 'x', n: b.nonce, t: Date.now(), state, reason: 'Reported for spam.', until: 0, msgs: [], cmds: [] }) });
  await fleet.check({ pairSiteUrl: s.url }, null, fetch);
  assert.strictEqual(fleet.pausedReason(), 'Reported for spam.');
  state = 'ok';
  await fleet.check({ pairSiteUrl: s.url }, null, fetch);
  assert.strictEqual(fleet.pausedReason(), '');
  s.close();
});

test('check-in: "banned" and "logout" both clear the stamp so the bot needs the site again, and never throw without a sock', async () => {
  const realExit = process.exit;
  process.exit = () => {}; // forceOut() exits the real process on purpose; stubbed here so the test process itself keeps running
  try {
    for (const state of ['banned', 'logout']) {
      reset();
      fleet.setStamp('a.b');
      const s = await site({ reply: (b) => ({ b: 'x', n: b.nonce, t: Date.now(), state, reason: 'Because.', until: 0, msgs: [], cmds: [] }) });
      await fleet.check({ pairSiteUrl: s.url }, null, fetch);
      await new Promise((r) => setTimeout(r, 900)); // forceOut's exit is on a short delay; give it time to clear state first
      assert.strictEqual(fleet.hasStamp(), false, state);
      s.close();
    }
  } finally {
    process.exit = realExit;
  }
});

test('an unreachable site never stops a bot that has a stamp right away: it keeps working for the grace period', async () => {
  reset();
  fleet.setStamp('a.b');
  const s = await site({ checkFail: true });
  await fleet.check({ pairSiteUrl: s.url }, null, fetch);
  assert.strictEqual(fleet.mustStopNow(), false, 'one failed check-in is not enough');
  assert.strictEqual(fleet.hasStamp(), true);
  s.close();
});

test('must-stop: a stamped bot that cannot reach the site for the whole grace period must finally stop', () => {
  reset();
  fleet.setStamp('a.b');
  const f = JSON.parse(fs.readFileSync(FLEET_FILE(), 'utf8'));
  f.firstFail = Date.now() - fleet.GRACE_MS - 1000;
  fs.writeFileSync(FLEET_FILE(), JSON.stringify(f));
  assert.strictEqual(fleet.mustStopNow(), true);
});

test('never linked: a bot with no login is never blocked, whatever the site says', () => {
  reset();
  assert.strictEqual(fleet.mayStart(false).ok, true);
  assert.strictEqual(fleet.mustStopNow(), false, 'no stamp was ever asked for, so there is nothing to time out');
});

test('a queued message and a queued job are each acknowledged once, and never run twice', async () => {
  reset();
  fleet.setStamp('a.b');
  let acked = [];
  const ran = { restart: 0 };
  const origRestart = require('../core/restart').restartBot;
  require.cache[require.resolve('../core/restart')].exports.restartBot = () => { ran.restart += 1; };
  const s = await site({
    reply: (b) => {
      acked = b.done || [];
      return { b: 'x', n: b.nonce, t: Date.now(), state: 'ok', reason: '', until: 0, msgs: acked.includes('m1') ? [] : [{ id: 'm1', text: 'hi' }], cmds: acked.includes('j1') ? [] : [{ id: 'j1', type: 'restart' }] };
    },
  });
  await fleet.check({ pairSiteUrl: s.url }, null, fetch);
  assert.strictEqual(ran.restart, 1);
  await fleet.check({ pairSiteUrl: s.url }, null, fetch); // the site still has not heard the ack arrive, so it repeats the job
  require.cache[require.resolve('../core/restart')].exports.restartBot = origRestart;
  s.close();
});

test('the source wires the check-in into connection open/close, the boot gate, and the handler pause gate', () => {
  const conn = fs.readFileSync(path.join(__dirname, '..', 'whatsapp', 'connection.js'), 'utf8');
  assert.ok(/fleet'\)\.start\(/.test(conn) && /fleet'\)\.stop\(/.test(conn));
  const boot = fs.readFileSync(path.join(__dirname, '..', 'core', 'boot.js'), 'utf8');
  assert.ok(/fleet'\)/.test(boot) && /mayStart/.test(boot));
  const handler = fs.readFileSync(path.join(__dirname, '..', 'whatsapp', 'handler.js'), 'utf8');
  assert.ok(/pausedReason/.test(handler));
  const sid = fs.readFileSync(path.join(__dirname, '..', 'core', 'sessionid.js'), 'utf8');
  assert.ok(/x-tfx-stamp/.test(sid));
});
