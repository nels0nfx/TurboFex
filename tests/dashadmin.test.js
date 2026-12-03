// v2.2.6: owner tools on the dashboard: broadcast, API keys, settings reset (core/dashadmin.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-da-'));
const store = require('../whatsapp/store');
const reset = require('../whatsapp/settingsreset');
const bc = require('../commands/broadcast');
const da = require('../core/dashadmin');
const H = da.HANDLERS;

const G = ['120363000000000001@g.us'];
const sent = [], told = [];
const sock = { sendMessage: async (j, m) => { sent.push([j, m.text]); return {}; }, groupFetchAllParticipating: async () => Object.fromEntries(G.map((g) => [g, { id: g }])) };
const env = () => ({ sock, tell: async (t) => { told.push(t); return true; } });

test('tools.get shows broadcast, masked keys and the reset state', async () => {
  store.setApiKey('gemini', 'AIzaSyABCDEFGHIJKLMNOP123456');
  const r = await H['tools.get']({}, env());
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.bc, null);
  const g = r.data.keys.find((k) => k.n === 'gemini');
  assert.strictEqual(g.saved, true); assert.ok(!JSON.stringify(r.data).includes('ABCDEFGHIJKLMNOP'), 'the full key is not in the list');
  assert.strictEqual(r.data.keys.find((k) => k.n === 'groq').saved, false);
  assert.deepStrictEqual(r.data.reset, { active: false, undo: false });
});

test('a key can be shown, changed and removed; the owner is told without the key', async () => {
  const shown = await H['keys.reveal']({ name: 'gemini' }, env());
  assert.strictEqual(shown.data.value, 'AIzaSyABCDEFGHIJKLMNOP123456');
  told.length = 0;
  const r = await H['keys.set']({ name: 'telegram', value: '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw' }, env());
  assert.strictEqual(r.ok, true);
  assert.strictEqual(store.getApiKey('telegram'), '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw');
  assert.ok(told[0].includes('telegram') && !told[0].includes('AAHdq'));
  assert.ok(!JSON.stringify(r).includes('AAHdq'));
  const rm = await H['keys.remove']({ name: 'telegram' }, env());
  assert.strictEqual(rm.ok, true); assert.strictEqual(store.getApiKey('telegram'), null);
  assert.strictEqual((await H['keys.reveal']({ name: 'telegram' }, env())).ok, false);
});

test('bad key names and bad key shapes are refused', async () => {
  for (const a of [{ name: 'nope', value: 'x'.repeat(20) }, { name: 'groq', value: 'short' }, { name: 'groq', value: 'has space inside key' }, { name: 'groq', value: 'x'.repeat(201) }, { name: 'groq', value: 5 }, { name: '__proto__', value: 'x'.repeat(20) }]) {
    assert.strictEqual((await H['keys.set'](a, env())).ok, false, JSON.stringify(a));
  }
  assert.strictEqual((await H['keys.remove']({ name: 'nope' }, env())).ok, false);
  assert.strictEqual((await H['keys.reveal']({ name: 'constructor' }, env())).ok, false);
  assert.strictEqual((await H['keys.remove']({ name: 'groq' }, env())).ok, false, 'nothing saved to remove');
});

test('broadcast starts at once from the dashboard, tells the owner and can be stopped', async () => {
  G.splice(0, G.length, '120363000000000001@g.us', '120363000000000002@g.us');
  assert.strictEqual((await H['bc.start']({ text: '   ' }, env())).ok, false);
  assert.strictEqual((await H['bc.start']({ text: 'x'.repeat(1501) }, env())).ok, false);
  assert.strictEqual((await H['bc.start']({ text: 5 }, env())).ok, false);
  sent.length = 0; told.length = 0;
  const r = await H['bc.start']({ text: 'Maintenance tonight' }, env());
  assert.strictEqual(r.ok, true); assert.strictEqual(r.data.total, 2);
  assert.ok(told[0].includes('broadcast started') && told[0].includes('*Groups:* 2'));
  assert.strictEqual(sent.length, 1);
  assert.ok(sent[0][1].startsWith('📢 *Announcement*') && sent[0][1].includes('Maintenance tonight'));
  assert.strictEqual((await H['bc.start']({ text: 'again' }, env())).ok, false, 'one at a time');
  const t = await H['tools.get']({}, env()); assert.strictEqual(t.data.bc.total, 2); assert.strictEqual(t.data.bc.sent, 1);
  assert.strictEqual((await H['bc.stop']({}, env())).ok, true);
  assert.strictEqual(bc.running.stop, true);
  bc.running.stop = true;
  for (let i = 0; i < 120 && bc.running; i++) await new Promise((x) => setTimeout(x, 100));   // the first pause is 5-10 s
  assert.strictEqual(bc.running, null);
  assert.strictEqual(sent.length, 1, 'stopped before the second group');
  assert.ok(told.some((x) => x.includes('Broadcast stopped')));
  assert.strictEqual((await H['bc.stop']({}, env())).ok, false);
});

test('reset from the dashboard: countdown, undo button stops it; a finished reset can be undone', async () => {
  reset.timing.stepMs = 20;
  store.setMode('public'); store.setPrefix('#');
  told.length = 0;
  let r = await H['reset.start']({}, env());
  assert.strictEqual(r.ok, true);
  assert.strictEqual((await H['reset.start']({}, env())).ok, false, 'already counting down');
  assert.strictEqual((await H['tools.get']({}, env())).data.reset.active, true);
  assert.strictEqual((await H['reset.undo']({}, env())).data.stopped, true);
  await new Promise((x) => setTimeout(x, 250));
  assert.strictEqual(store.effectivePrefix(), '#', 'nothing changed');
  assert.ok(told.some((x) => x.includes('reset was stopped')));
  r = await H['reset.start']({}, env());
  await new Promise((x) => setTimeout(x, 300));
  assert.notStrictEqual(store.effectivePrefix(), '#');
  assert.ok(told.some((x) => x.includes('back to the defaults')));
  assert.strictEqual((await H['tools.get']({}, env())).data.reset.undo, true);
  assert.strictEqual((await H['reset.undo']({}, env())).data.restored, true);
  assert.strictEqual(store.effectivePrefix(), '#');
  assert.strictEqual((await H['reset.undo']({}, env())).ok, false, 'nothing left to undo');
  assert.ok(store.getApiKey('gemini'), 'keys are kept by a reset');
});

test('the chatbot switch is on the owner settings page', async () => {
  const o = require('../core/dashowner');
  const m = o.MANIFEST.modules.find((x) => x.id === 'chatbot');
  assert.deepStrictEqual(m.fields.map((f) => f.key), ['chatbotOn', 'chatbotScope']);
  const r = await o.HANDLERS['owner.set']({ set: { chatbotOn: true, chatbotScope: 'all' } }, env());
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual([store.getAuto('chatbot').on, store.getAuto('chatbot').scope], [true, 'all']);
  assert.strictEqual((await o.HANDLERS['owner.set']({ set: { chatbotScope: 'selected' } }, env())).ok, false);
  assert.strictEqual((await o.HANDLERS['owner.get']({}, env())).data.values.chatbotOn, true);
});

test('the new notices are translated in every language and keep their parts', () => {
  const ROOT = path.join(__dirname, '..');
  const base = require(path.join(ROOT, 'core/lang/dash4-fr.js'));
  for (const code of ['fr', 'es', 'pt', 'ar', 'id']) {
    const t = require(path.join(ROOT, `core/lang/dash4-${code}.js`));
    assert.deepStrictEqual(Object.keys(t), Object.keys(base));
    for (const [k, v] of Object.entries(t)) {
      assert.strictEqual(v.split('{}').length, k.split('{}').length, k);
      assert.strictEqual(v.split('`').length, k.split('`').length, k);
      assert.ok(!v.includes('\n'));
    }
  }
});
