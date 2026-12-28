require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const bm = require('../core/botmanager');
const accounts = require('../core/accounts');

const ID = (c) => `TFX-${c.repeat(4)}-${c.repeat(4)}-${c.repeat(4)}`;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-bots-'));
const creds = (dir, n) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'creds.json'), JSON.stringify({ registered: true, me: { id: `${n}:1@s.whatsapp.net` } })); };
const fake = (n) => async (stage) => { creds(path.join(stage, 'session'), n); return 'restored'; };

test('a new bot gets its own folders and the list the launcher reads', async () => {
  const root = tmp();
  creds(path.join(root, 'session'), '2341');
  const done = await bm.link({ name: 'shop', rawId: ID('A'), root, env: {}, fetcher: fake('2342'), freeMB: 900 });
  assert.equal(done.ok, true);
  assert.equal(accounts.load(root, {}), null);
  bm.commit(done, { root });
  const plan = accounts.load(root, {});
  assert.deepEqual(plan.accounts.map((a) => a.name), ['main', 'shop']);
  assert.notEqual(plan.accounts[0].dataDir, plan.accounts[1].dataDir);
  assert.equal(bm.numberOf(plan.accounts[0].sessionDir), '2341');
});

test('same ID, same number, same name and low memory are refused and leave nothing', async () => {
  const root = tmp();
  creds(path.join(root, 'session'), '2341');
  const opts = { root, env: {}, freeMB: 900 };
  bm.commit(await bm.link({ ...opts, name: 'shop', rawId: ID('A'), fetcher: fake('2342') }), { root });
  assert.equal((await bm.link({ ...opts, name: 'b', rawId: ID('A'), fetcher: fake('2343') })).why, 'id-used');
  assert.equal((await bm.link({ ...opts, name: 'shop', rawId: ID('B'), fetcher: fake('2343') })).why, 'name-taken');
  assert.equal((await bm.link({ ...opts, name: 'b', rawId: ID('B'), fetcher: fake('2341') })).why, 'number-used');
  assert.equal((await bm.link({ ...opts, name: 'b', rawId: ID('B'), fetcher: async () => 'failed' })).why, 'download');
  assert.equal((await bm.link({ ...opts, name: 'b', rawId: ID('B'), freeMB: 50 })).why, 'memory');
  assert.equal((await bm.link({ ...opts, name: '../x', rawId: ID('B') })).why, 'bad-name');
  assert.deepEqual(fs.readdirSync(path.join(root, 'accounts')).sort(), ['bots.json', 'shop']);
});

test('stop, remove, add again and relink', async () => {
  const root = tmp();
  const opts = { root, env: {}, freeMB: 900 };
  bm.commit(await bm.link({ ...opts, name: 'shop', rawId: ID('A'), fetcher: fake('2342') }), { root });
  bm.change('shop', { off: true }, root);
  assert.deepEqual(accounts.load(root, {}).accounts.map((a) => a.name), ['main']);
  assert.equal(bm.list(root, {}).find((a) => a.name === 'shop').off, true);
  bm.change('shop', { off: false }, root);
  const re = await bm.link({ ...opts, name: 'shop', rawId: ID('B'), relink: true, fetcher: fake('2349') });
  const acc = accounts.load(root, {}).accounts[1];
  assert.equal(bm.numberOf(acc.sessionDir), '2342');
  bm.commit(re, { relink: true, root });
  assert.equal(bm.applyPending(acc, root), true);
  assert.equal(bm.numberOf(acc.sessionDir), '2349');
  bm.change('shop', { removed: true, added: false, hash: '' }, root);
  assert.equal(bm.list(root, {}).some((a) => a.name === 'shop'), false);
  assert.equal((await bm.link({ ...opts, name: 'shop', rawId: ID('C'), fetcher: fake('2343') })).ok, true);
  assert.equal(fs.readdirSync(path.join(root, 'accounts', 'removed')).length, 1);
});

test('the real fetch step writes only inside the new bot folders', async () => {
  const site = http.createServer((q, s) => { s.setHeader('content-type', 'application/json'); s.setHeader('x-tfx-bot-key', 'k'.repeat(40)); s.end(JSON.stringify({ registered: true, me: { id: '2347:1@s.whatsapp.net' } })); });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const root = tmp();
  const mainData = require('../core/paths').DATA;
  const before = fs.existsSync(mainData) ? fs.readdirSync(mainData).sort() : [];
  const done = await bm.link({ name: 'shop', rawId: ID('D'), root, freeMB: 900, env: { ...process.env, PAIR_SITE_URL: `http://127.0.0.1:${site.address().port}`, NO_PROXY: '127.0.0.1' } });
  site.close();
  assert.equal(done.ok, true);
  assert.ok(fs.existsSync(path.join(root, 'accounts', 'shop', 'session', 'creds.json')));
  assert.ok(fs.existsSync(path.join(root, 'accounts', 'shop', 'data', 'session-id.json')));
  assert.deepEqual(fs.existsSync(mainData) ? fs.readdirSync(mainData).sort() : [], before);
});

test('removing deletes only that bot: folder, old copies and database space', async () => {
  const root = tmp();
  for (const d of ['accounts/shop/data', 'accounts/shop2/data', 'accounts/removed/shop-1', 'accounts/removed/shop-2-1', 'session']) fs.mkdirSync(path.join(root, d), { recursive: true });
  bm.change('shop', { removed: true }, root);
  assert.equal(bm.leftover('shop', root), true);
  const gone = [];
  const quick = { root, env: { DATABASE_URL: 'x' }, minMs: 0, pollMs: 10, forget: async (s) => gone.push(s) };
  fs.writeFileSync(path.join(root, 'accounts/shop/data/.bot.lock'), '{}');
  assert.equal(await bm.purge('shop', { ...quick, waitMs: 50 }), 'still-running');
  assert.ok(fs.existsSync(path.join(root, 'accounts/shop')));
  fs.rmSync(path.join(root, 'accounts/shop/data/.bot.lock'));
  assert.equal(await bm.purge('shop', quick), 'done');
  assert.deepEqual(gone, ['accounts/shop']);
  assert.equal(fs.existsSync(path.join(root, 'accounts/shop')), false);
  assert.deepEqual(fs.readdirSync(path.join(root, 'accounts/removed')), ['shop-2-1']);
  assert.ok(fs.existsSync(path.join(root, 'accounts/shop2')) && fs.existsSync(path.join(root, 'session')));
  await assert.rejects(bm.purge('main', quick));
});
