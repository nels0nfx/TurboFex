require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const build = require('../core/build');
const stampTool = require('../tools/stamp-build');
const updater = require('../core/updater');

const REAL = path.join(__dirname, '..');
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `tfx-${name}-`));

test('a build id is read only when it is well formed, and builds differ only when both ids are known', () => {
  assert.strictEqual(build.parse('{"build":"abc12345def"}'), 'abc12345def');
  assert.strictEqual(build.parse('{"build":"a b"}'), '');
  assert.strictEqual(build.parse('{oops'), '');
  assert.strictEqual(build.parse('{"build":"x"}'), '');
  assert.ok(build.differs('aaaaaa1', 'bbbbbb2'));
  assert.ok(!build.differs('aaaaaa1', 'aaaaaa1'));
  assert.ok(!build.differs('', 'bbbbbb2'), 'an unknown published id never triggers an update');
  assert.ok(!build.differs('aaaaaa1', ''), 'an unknown installed id never triggers an update');
});

test('the stamp: same files give the same id, any runtime change gives a new one, docs/tests/private/local files do not count', () => {
  const dir = tmp('stamp');
  fs.mkdirSync(path.join(dir, 'core')); fs.mkdirSync(path.join(dir, 'tests')); fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"version":"2.3.5"}');
  fs.writeFileSync(path.join(dir, 'index.js'), 'a');
  fs.writeFileSync(path.join(dir, 'core', 'x.js'), 'x');
  const a = stampTool.compute(dir);
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.strictEqual(stampTool.compute(dir), a, 'deterministic');
  for (const [f, t] of [['README.md', 'r'], ['tests/t.test.js', 't'], ['data/d.json', 'd'], ['session_id.txt', 's'], ['config.js', 'c'], ['AGENTS.md', 'g'], ['tools.private.sh', 'p'], ['build.json', '{}']]) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), t);
  }
  assert.strictEqual(stampTool.compute(dir), a, 'files that are not part of the running bot do not change the build');
  fs.writeFileSync(path.join(dir, 'core', 'x.js'), 'x2');
  const b = stampTool.compute(dir);
  assert.notStrictEqual(b, a, 'a changed file is a new build even with the same version');
  fs.writeFileSync(path.join(dir, 'core', 'x.js'), 'x');
  assert.strictEqual(stampTool.compute(dir), a, 'going back to the same files is the same build');
  const r = stampTool.stamp(dir);
  assert.strictEqual(build.installed(dir), r.id);
  assert.strictEqual(r.version, '2.3.5');
  assert.strictEqual(stampTool.compute(dir), a, 'writing build.json does not change the id');
});

function fakeGithub(remote) {
  return async (url) => {
    const u = String(url);
    if (u.includes('/main/package.json')) return new Response(JSON.stringify({ version: remote.version }), { status: 200 });
    if (u.includes('/main/build.json')) return remote.build === null ? new Response('no', { status: 404 }) : new Response(JSON.stringify({ build: remote.build }), { status: 200 });
    if (u.includes('/main/changelog.txt')) return new Response(`TurboFex v${remote.version} - t\n- NEW (x)`, { status: 200 });
    return new Response('no', { status: 404 });
  };
}
async function check(local, remote) {
  const dir = tmp('detect');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: local.version }));
  if (local.build) fs.writeFileSync(path.join(dir, 'build.json'), JSON.stringify({ build: local.build }));
  updater.useRootForTests(dir);
  const real = globalThis.fetch;
  globalThis.fetch = fakeGithub(remote);
  process.env.UPDATE_REPO = 'someone/Bot';
  try { return await updater.getLatest(); } finally { globalThis.fetch = real; delete process.env.UPDATE_REPO; updater.useRootForTests(REAL); }
}

test('detection: same version + different build is an update; same build is not; versions still decide first', async () => {
  const same = await check({ version: '2.3.5', build: 'aaaaaaaa1' }, { version: '2.3.5', build: 'bbbbbbbb2' });
  assert.strictEqual(same.available, true);
  assert.strictEqual(same.rebuilt, true);
  assert.strictEqual(same.build, 'bbbbbbbb2');
  assert.strictEqual(same.currentBuild, 'aaaaaaaa1');
  const done = await check({ version: '2.3.5', build: 'bbbbbbbb2' }, { version: '2.3.5', build: 'bbbbbbbb2' });
  assert.strictEqual(done.available, false, 'the installed build is not offered again');
  const older = await check({ version: '2.3.5', build: 'aaaaaaaa1' }, { version: '2.3.4', build: 'cccccccc3' });
  assert.strictEqual(older.available, true, 'a different version still counts (also going back)');
  assert.strictEqual(older.rebuilt, false);
  const newer = await check({ version: '2.3.5', build: 'aaaaaaaa1' }, { version: '2.3.6', build: 'aaaaaaaa1' });
  assert.strictEqual(newer.available, true);
  const legacy = await check({ version: '2.3.5', build: 'aaaaaaaa1' }, { version: '2.3.5', build: null });
  assert.strictEqual(legacy.available, false, 'a release without build.json behaves as before');
  const bare = await check({ version: '2.3.5', build: '' }, { version: '2.3.5', build: 'bbbbbbbb2' });
  assert.strictEqual(bare.available, false, 'an installed copy without a build id is not pushed into an update loop');
});

test('a crashed build is skipped, but a newer build of the same version is still tried', () => {
  const info = { latest: '2.3.5', build: 'bbbbbbbb2' };
  assert.ok(updater.isSkipped('2.3.5#bbbbbbbb2', info));
  assert.ok(!updater.isSkipped('2.3.5#aaaaaaaa1', info), 'another build of the same version');
  assert.ok(updater.isSkipped('2.3.5', info), 'older copies wrote only the version: skipped as before');
  assert.ok(!updater.isSkipped('2.3.4#aaaaaaaa1', info));
  assert.ok(!updater.isSkipped('', info));
  assert.strictEqual(updater.notesFor({ rebuilt: true, notes: 'long' }), '');
  assert.strictEqual(updater.notesFor({ rebuilt: false, notes: 'long' }), 'long');
  assert.match(fs.readFileSync(path.join(REAL, 'index.js'), 'utf8'), /skip-version'\), String\(manifest\.to\) \+ \(manifest\.buildTo/);
});

// the whole road: a published build with the SAME version is found, installed into a scratch folder, and is then no longer offered
test('end to end: publish (stamp) -> detect -> install -> up to date, with the version unchanged', async () => {
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(path.join(REAL, d), { withFileTypes: true })) {
    const rel = d ? `${d}/${e.name}` : e.name;
    if (e.isDirectory()) { if (!['node_modules', 'data', 'session', '.git', 'tests', 'accounts'].includes(e.name)) walk(rel); } else if (!/\.private\.|\.md$/i.test(e.name)) files.push(rel);
  } };
  walk('');
  const published = tmp('published'); // what the owner pushed: the real files + a stamped build.json
  for (const rel of files) { fs.mkdirSync(path.dirname(path.join(published, rel)), { recursive: true }); fs.copyFileSync(path.join(REAL, rel), path.join(published, rel)); }
  const version = JSON.parse(fs.readFileSync(path.join(published, 'package.json'), 'utf8')).version;
  const old = stampTool.stamp(published).id;

  const bot = tmp('bot'); // an installed bot with the same version and the first build
  for (const rel of ['package.json', 'build.json']) fs.copyFileSync(path.join(published, rel), path.join(bot, rel));

  // the owner changes a file and pushes again WITHOUT changing the version
  fs.appendFileSync(path.join(published, 'commands', 'ping.js'), '\n// rebuilt\n');
  const fresh = stampTool.stamp(published).id;
  assert.notStrictEqual(fresh, old);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(published, 'package.json'), 'utf8')).version, version, 'the version did not change');

  // a stand-in for adm-zip: the "zip" is a list of the published files
  class FakeZip { constructor(buf) { this.list = JSON.parse(buf.toString('utf8')); }
    getEntries() { return this.list.map((rel) => ({ entryName: `bot/${rel}`, isDirectory: false, getData: () => fs.readFileSync(path.join(published, rel)) })); } }
  const load = Module._load;
  Module._load = function (req, ...rest) { return req === 'adm-zip' ? FakeZip : load.call(this, req, ...rest); };
  updater.useRootForTests(bot);
  const realFetch = globalThis.fetch;
  globalThis.fetch = fakeGithub({ version, build: fresh });
  process.env.UPDATE_REPO = 'someone/Bot';
  try {
    const info = await updater.getLatest();
    assert.strictEqual(info.available, true, 'the rebuilt release is detected');
    assert.strictEqual(info.rebuilt, true);
    assert.strictEqual(info.latest, version);
    const result = await updater.applyUpdate({ ...info, buffer: Buffer.from(JSON.stringify(files)) });
    assert.strictEqual(result.changed, true, 'installed although the version is the same');
    assert.strictEqual(result.version, version);
    assert.strictEqual(result.build, fresh);
    assert.strictEqual(build.installed(bot), fresh);
    assert.match(fs.readFileSync(path.join(bot, 'commands', 'ping.js'), 'utf8'), /rebuilt/);
    const manifest = JSON.parse(fs.readFileSync(path.join(bot, 'data', 'rollback', 'manifest.json'), 'utf8'));
    assert.strictEqual(manifest.buildFrom, old);
    assert.strictEqual(manifest.buildTo, fresh);
    const again = await updater.getLatest();
    assert.strictEqual(again.available, false, 'now it is the installed build: not offered again');
  } finally {
    Module._load = load; globalThis.fetch = realFetch; delete process.env.UPDATE_REPO; updater.useRootForTests(REAL);
  }
});
