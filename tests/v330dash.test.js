'use strict';
// 3.3.0: birthdays, notes and texts, money book and activity on the dashboard; auto bio retry; status seen on the phone.
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-v330-'));
const owner = require('../core/dashowner');
const store = require('../whatsapp/store');
const features = require('../core/features');
const jsonstore = require('../core/jsonstore');
const presence = require('../whatsapp/presence');

let fail = true;
const bios = [];
const sock = {
  user: { id: '2348000000000:1@s.whatsapp.net' },
  fetchBlocklist: async () => [],
  sendPresenceUpdate: async () => {},
  updateProfileStatus: async (t) => { if (fail) throw new Error('not ready'); bios.push(t); },
  groupFetchAllParticipating: async () => ({}),
};
const env = { sock, tell: async () => true };
const set = (values) => owner.HANDLERS['owner.set']({ set: values }, env);
const get = async (key) => (await owner.snapshot(env)).manifest.modules.flatMap((m) => m.fields).find((f) => f.key === key);
test.after(() => presence.apply(null));

test('birthdays: add, change, remove; no full number is sent', async () => {
  assert.strictEqual((await set({ bdayNumber: '+234 701 222 3333', bdayDate: '25 Dec' })).ok, true);
  await set({ bdayNumber: '2347012223333', bdayDate: '1 Jan' });
  const f = await get('bdayList');
  assert.strictEqual(f.items.length, 1);
  assert.match(f.items[0].text, /^1 Jan/);
  assert.ok(!JSON.stringify(f).includes('2347012223333'));
  assert.match((await set({ bdayDate: 'soon', bdayNumber: '2347012223333' })).error, /25 Dec/);
  await set({ bdayList: [f.items[0].id] });
  assert.strictEqual((await get('bdayList')).items.length, 0);
});

test('notes and ready-made texts: only your own notes', async () => {
  jsonstore.open('notes', {}).data['2349999999999'] = { notes: [{ t: 'their note', at: 5 }], todos: [] };
  await set({ noteText: 'Buy bread', snips: [['price', 'It is 500']] });
  assert.strictEqual(features.data.snippets.price, 'It is 500');
  const f = await get('noteList');
  assert.deepStrictEqual(f.items.map((i) => i.text), ['Buy bread']);
  await set({ noteList: [f.items[0].id, '5'] });
  assert.strictEqual(jsonstore.open('notes', {}).data['2349999999999'].notes.length, 1);
  assert.match((await set({ snips: [['bad name', 'x']] })).error, /letters/);
  features.data.snippets.long = 'x'.repeat(2500);
  assert.strictEqual(await get('snips'), undefined, 'texts too long to edit are not offered as boxes');
  delete features.data.snippets.long;
});

test('money book: add, limit, remove', async () => {
  assert.strictEqual((await set({ moneyAmount: '250', moneyNote: 'food', moneyLimit: '1000' })).ok, true);
  await set({ moneyKind: 'in', moneyAmount: '5,000' });
  const f = await get('moneyList');
  assert.strictEqual(f.items.length, 2);
  assert.match(f.hint, /received 5,000, spent 250/);
  assert.strictEqual((await get('moneyLimit')) && (await owner.snapshot(env)).values.moneyLimit, '1000');
  assert.match((await set({ moneyNote: 'x' })).error, /amount/);
  await set({ moneyLimit: '', moneyList: [f.items[0].id] });
  assert.strictEqual((await owner.snapshot(env)).values.moneyLimit, '');
  assert.strictEqual((await get('moneyList')).items.length, 1);
});

test('activity is read only', async () => {
  require('../whatsapp/stats').record({ name: 'ping', jid: '1@s.whatsapp.net', outcome: 'ok' });
  const f = await get('usage');
  assert.match(f.items[1].text, /ping: 1/);
  assert.strictEqual((await set({ usage: ['1'] })).ok, false);
});

test('auto bio: a try that failed (right after a restart) is made again', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  store.setAuto('bio', { on: true, text: 'Hello' });
  presence.apply(sock);
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(bios.length, 0);
  fail = false;
  t.mock.timers.tick(46000);
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(bios, ['Hello']);
  presence.apply(null);
});
