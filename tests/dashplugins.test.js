// v2.2.8: the Plugins page on the dashboard (core/dashplugins.js).
const { dir } = require('./_setup');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert');
const plugins = require('../core/plugins');
const dp = require('../core/dashplugins');
const H = dp.HANDLERS;

const commands = new Map(), list = [];
plugins.attach(commands, list);
const told = [];
const env = { tell: async (t) => { told.push(t); return true; } };
const sock = { sendMessage: async () => ({}) };
const root = path.join(dir, 'plugins');
function make(id, over = {}) {
  const d = path.join(root, id); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'turbofex-plugin.json'), JSON.stringify({ manifestVersion: 1, id, version: '1.0.0', apiVersion: 1, name: 'Hello ' + id, description: 'Says hello', author: { name: 'Dev' }, permissions: ['chat.send', 'schedule'], commands: [{ name: 'hi' + id.replace(/-/g, ''), who: 'everyone', description: 'Says hello' }], ...over }));
  fs.writeFileSync(path.join(d, 'index.js'), `tfx.command('hi${id.replace(/-/g, '')}', (c) => c.reply('hello'));`);
}

test('with plugins not running the page is told so and installing is refused', async () => {
  const r = await H['plugins.get']();
  assert.strictEqual(r.ok, true); assert.strictEqual(r.data.running, false); assert.deepStrictEqual(r.data.items, []);
  assert.strictEqual((await H['plugins.prepare']({ id: 'plug-one' })).ok, false);
  assert.strictEqual((await H['plugins.set']({ id: 'plug-one', action: 'enable' })).ok, false);
});

// the real plugin engine may be missing where the tests run, so the manager is replaced by a small stand-in with the same calls
function fake() {
  const installed = {}; const pend = new Map(); const real = {};
  const over = {
    isRunning: () => true, storeOpen: () => true,
    overview: () => ({ installed, loaded: new Map(Object.keys(installed).map((id) => [id, { manifest: { name: 'Hello ' + id, description: 'Says hello', commands: [{ name: 'hi' }] } }])) }),
    prepareStore: async (id) => {
      if (installed[id]) return { ok: false, why: 'same' };
      if (id === 'bad-one') return { ok: false, why: 'invalid', errors: ['a command name is used'] };
      if (id === 'gone-one') return { ok: false, why: 'revoked' };
      const code = 'AB' + pend.size + 'Z'; pend.set(code, id);
      return { ok: true, code, update: false, manifest: { id, name: 'Hello ' + id, version: '1.0.0', author: { name: 'Dev' }, description: 'Says hello', commands: [{ name: 'hi' }], permissions: [] }, lines: ['▸ 🟢 Send messages in the chat where it is used', '▸ 🟡 Run by itself on a timer', '▸ 🔴 Remove members'] };
    },
    confirm: (code) => { const id = pend.get(code); if (!id) return { ok: false, why: 'expired' }; pend.delete(code); installed[id] = { version: '1.0.0', enabled: true, grants: ['chat.send'] }; return { ok: true, manifest: { id, name: 'Hello ' + id, version: '1.0.0', commands: [] } }; },
    setEnabled: (id, on) => { const r = installed[id]; if (!on && r.preinstalled && r.preinstalled.mode === 'activate') return { ok: false, why: 'locked' }; r.enabled = on; return { ok: true }; },
    remove: (id) => { delete installed[id]; return true; },
  };
  for (const k of Object.keys(over)) { real[k] = plugins[k]; plugins[k] = over[k]; }
  return { installed, restore: () => { for (const k of Object.keys(real)) plugins[k] = real[k]; } };
}

test('prepare shows what is asked for, install needs the code and tells the owner', async () => {
  const f = fake();
  try {
    assert.strictEqual((await H['plugins.prepare']({ id: 'Bad Id!' })).ok, false);
    const p = await H['plugins.prepare']({ id: 'plug-one' });
    assert.strictEqual(p.ok, true, JSON.stringify(p));
    assert.deepStrictEqual(p.data.asks.map((a) => a.risk), ['low', 'medium', 'high']);
    assert.ok(!/^▸|🟢|🟡|🔴/.test(p.data.asks[0].text));
    assert.strictEqual((await H['plugins.install']({ code: 'ZZZZ' }, env)).ok, false);
    assert.strictEqual((await H['plugins.install']({ code: 'x' }, env)).ok, false);
    const i = await H['plugins.install']({ code: p.data.code.toLowerCase() }, env);
    assert.strictEqual(i.ok, true, JSON.stringify(i));
    assert.ok(told.at(-1).includes('plugin installed'));
    assert.strictEqual((await H['plugins.install']({ code: p.data.code }, env)).ok, false, 'a code works once');
    const g = (await H['plugins.get']()).data;
    assert.deepStrictEqual(g.items.map((x) => [x.id, x.on, x.running, x.allowed]), [['plug-one', true, true, ['chat.send']]]);
    assert.match((await H['plugins.prepare']({ id: 'plug-one' })).error, /already installed/);
    assert.match((await H['plugins.prepare']({ id: 'bad-one' })).error, /cannot be installed/);
    assert.match((await H['plugins.prepare']({ id: 'gone-one' })).error, /withdrawn/);
  } finally { f.restore(); }
});

test('turn off, on, and remove; a plugin that comes with the bot is protected', async () => {
  const f = fake(); f.installed['plug-one'] = { version: '1.0.0', enabled: true, grants: [] }; f.installed['plug-two'] = { version: '1.0.0', enabled: true, grants: [], preinstalled: { mode: 'activate' } };
  try {
    assert.strictEqual((await H['plugins.set']({ id: 'plug-one', action: 'disable' }, env)).ok, true);
    assert.strictEqual((await H['plugins.get']()).data.items.find((x) => x.id === 'plug-one').on, false);
    assert.strictEqual((await H['plugins.set']({ id: 'plug-one', action: 'enable' }, env)).ok, true);
    assert.strictEqual((await H['plugins.set']({ id: 'plug-one', action: 'explode' }, env)).ok, false);
    assert.strictEqual((await H['plugins.set']({ id: 'nope-nope', action: 'enable' }, env)).ok, false);
    assert.strictEqual((await H['plugins.set']({ id: '../x', action: 'remove' }, env)).ok, false);
    assert.strictEqual((await H['plugins.set']({ id: 'plug-two', action: 'remove' }, env)).ok, false);
    assert.strictEqual((await H['plugins.set']({ id: 'plug-two', action: 'disable' }, env)).ok, false);
    assert.strictEqual((await H['plugins.get']()).data.items.find((x) => x.id === 'plug-two').comes, 'activate');
    assert.strictEqual((await H['plugins.set']({ id: 'plug-one', action: 'remove' }, env)).ok, true);
    assert.ok(told.at(-1).includes('plugin removed'));
    assert.deepStrictEqual((await H['plugins.get']()).data.items.map((x) => x.id), ['plug-two']);
  } finally { f.restore(); }
});

test('store list: closed store, search, errors in plain words', async () => {
  const f = fake(); f.installed['plug-two'] = { version: '1.0.0', enabled: true, grants: [] };
  const realOpen = plugins.storeOpen, realList = plugins.storeList;
  try {
    plugins.storeOpen = () => false;
    assert.strictEqual((await H['plugins.store']({})).ok, false);
    plugins.storeOpen = () => true;
    plugins.storeList = async (q) => [{ id: 'plug-two', name: 'Two', version: '1.0.0', description: 'd', author: 'a' }, { id: 'zzz-new', name: 'New', version: '2.0.0', description: 'x'.repeat(500), author: 'b' }];
    const r = await H['plugins.store']({ q: 'x' });
    assert.deepStrictEqual(r.data.list.map((x) => [x.id, x.have]), [['plug-two', true], ['zzz-new', false]]);
    assert.ok(r.data.list[1].about.length <= 200);
    plugins.storeList = async () => { const e = new Error('x'); e.code = 'unreachable'; throw e; };
    const bad = await H['plugins.store']({}); assert.strictEqual(bad.ok, false); assert.ok(!/unreachable|Error/.test(bad.error));
  } finally { plugins.storeOpen = realOpen; plugins.storeList = realList; f.restore(); }
});
