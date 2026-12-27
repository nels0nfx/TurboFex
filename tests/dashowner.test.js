// v2.2.4: the owner's own settings on the dashboard (core/dashowner.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-do-'));
const owner = require('../core/dashowner');
const store = require('../whatsapp/store');
const H = owner.HANDLERS;
const sent = [];
const env = { tell: async (t) => { sent.push(t); return true; } };

test('owner.get gives the manifest and the real values, no functions and no keys', async () => {
  const r = await H['owner.get']({}, env);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.data.manifest.modules.map((m) => m.id), ['status', 'chatbot', 'behaviour', 'privacy', 'people', 'replies', 'look', 'reminders', 'auto', 'sched', 'myrem', 'birthdays', 'notes', 'money', 'usage']);
  assert.ok(!JSON.stringify(r.data.manifest).includes('function'));
  assert.strictEqual(r.data.values.statusView, false);
  assert.strictEqual(r.data.values.cmdReact, 'on');
  assert.strictEqual(r.data.values.restartMsg, true);
  assert.ok(!/key|token|secret/i.test(Object.keys(r.data.values).join(' ')));
});

test('owner.set changes the real settings and tells the owner once', async () => {
  sent.length = 0;
  const r = await H['owner.set']({ set: { statusView: true, statusLike: true, statusLimit: 50, statusEmojis: ['🔥', '😂'], cmdReact: 'smart', restartMsg: false, autocorrect: false, statusSave: true, statusSaveReply: true } }, env);
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  const s = store.statusCfg();
  assert.strictEqual(s.view, true); assert.strictEqual(s.like, true); assert.strictEqual(s.dailyLikeLimit, 50);
  assert.deepStrictEqual(s.emojis, ['🔥', '😂']); assert.strictEqual(s.emojisSet, true); assert.strictEqual(s.save, true); assert.strictEqual(s.saveOnLike, true, 'statusSaveReply now controls saving on a like, not on every reply');
  assert.strictEqual(store.getCmdReact(), 'smart'); assert.strictEqual(store.getRestartMsg(), false); assert.strictEqual(store.getAuto('autocorrect', true), false);
  assert.strictEqual(r.data.values.cmdReact, 'smart');
  assert.strictEqual(sent.length, 1); assert.ok(sent[0].includes('Reaction on commands'));
  sent.length = 0;
  await H['owner.set']({ set: { cmdReact: 'smart' } }, env);   // nothing changed: no notice
  assert.strictEqual(sent.length, 0);
});

test('an empty emoji list goes back to the default list; no limit is 0', async () => {
  await H['owner.set']({ set: { statusEmojis: [], statusLimit: 0 } }, env);
  const s = store.statusCfg();
  assert.strictEqual(s.emojisSet, false); assert.ok(s.emojis.length > 1); assert.strictEqual(s.dailyLikeLimit, 0);
});

test('bad values change nothing', async () => {
  const before = JSON.stringify([store.statusCfg(), store.getCmdReact(), store.getRestartMsg()]);
  for (const set of [{ cmdReact: 'loud' }, { statusLimit: 5001 }, { statusLimit: -1 }, { statusLimit: '5' }, { statusView: 'yes' }, { statusEmojis: 'x' }, { statusEmojis: Array.from({ length: 101 }, () => '😀') }, { statusEmojis: ['x'.repeat(17)] }, { apikeys: 1 }, { prefix: '!' }, { mode: 'public' }, { constructor: 1 }]) {
    assert.strictEqual((await H['owner.set']({ set: { restartMsg: true, ...set } }, env)).ok, false, JSON.stringify(set));
  }
  assert.strictEqual((await H['owner.set']({ set: {} }, env)).ok, false);
  assert.strictEqual((await H['owner.set']({}, env)).ok, false);
  assert.strictEqual(JSON.stringify([store.statusCfg(), store.getCmdReact(), store.getRestartMsg()]), before);
});

test('the texts are translated in every language', () => {
  const ROOT = path.join(__dirname, '..');
  const fr = require(path.join(ROOT, 'core/lang/dash3-fr.js'));
  for (const code of ['fr', 'es', 'pt', 'ar', 'id']) {
    const t = require(path.join(ROOT, `core/lang/dash3-${code}.js`));
    assert.deepStrictEqual(Object.keys(t), Object.keys(fr));
    for (const [k, v] of Object.entries(t)) assert.strictEqual(v.split('{}').length, k.split('{}').length);
  }
});
