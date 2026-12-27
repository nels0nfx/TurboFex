'use strict';
// 3.1.0: privacy, people, auto replies, look and reminders on the dashboard.
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-v310-'));
const owner = require('../core/dashowner');
const store = require('../whatsapp/store');
const features = require('../core/features');

let blocked = ['2347011111111@s.whatsapp.net'];
const calls = [], told = [];
const sock = {
  user: { id: '2348000000000:1@s.whatsapp.net' },
  fetchBlocklist: async () => blocked,
  query: async (q) => { const i = q.content[0].attrs; calls.push(`${i.action} ${i.jid}`); blocked = i.action === 'block' ? [...blocked, i.jid] : blocked.filter((x) => x !== i.jid); return {}; },
  updateBlockStatus: async () => {},
  onWhatsApp: async () => [],
  groupFetchAllParticipating: async () => ({}),
};
const env = { sock, tell: async (t) => { told.push(t); return true; } };
const set = (values) => owner.HANDLERS['owner.set']({ set: values }, env);

test('the form is offered with all sections, and every value fits its own limits', async () => {
  const s = await owner.snapshot(env);
  assert.deepStrictEqual(s.manifest.modules.map((m) => m.id), ['status', 'chatbot', 'behaviour', 'privacy', 'people', 'replies', 'look', 'reminders', 'auto', 'sched', 'myrem', 'birthdays', 'notes', 'money', 'usage']);
  for (const m of s.manifest.modules) { assert.ok(m.fields.length <= 20, m.id); for (const f of m.fields) { assert.ok(/^[A-Za-z]{1,24}$/.test(f.key), f.key); assert.ok(f.label.length <= 40, f.label); assert.ok(!f.hint || f.hint.length <= 140, f.key); for (const o of f.options || []) assert.ok(/^[a-z0-9]{1,16}$/.test(o), o); } }
  assert.deepStrictEqual(s.values.blocked, ['2347011111111']);
});

test('privacy: modes and where copies go, and the owner is told exactly what', async () => {
  told.length = 0;
  assert.strictEqual((await set({ delMode: 'all', delTo: 'other', delNumber: '+234 701 222 3333' })).ok, true);
  assert.strictEqual(store.watchCfg('delete').mode, 'all');
  assert.strictEqual(store.watchCfg('delete').to, '2347012223333@s.whatsapp.net');
  assert.match(told[0], /2347012223333/);
  await set({ delTo: 'me' }); assert.strictEqual(store.watchCfg('delete').to, null);
  assert.match((await set({ delNumber: '12' })).error, /full phone number/);
});

test('blocked numbers: only the difference is applied, never the bot itself', async () => {
  calls.length = 0;
  const r = await set({ blocked: ['2347044444444', '2348000000000'] });
  assert.strictEqual(r.ok, true, r.error);
  assert.deepStrictEqual(calls.sort(), ['block 2347044444444@s.whatsapp.net', 'unblock 2347011111111@s.whatsapp.net']);
});

test('the block list is left out when WhatsApp does not answer, so saving cannot wipe it', async () => {
  const s = await owner.snapshot({ sock: { ...sock, fetchBlocklist: async () => { throw new Error('no'); } } });
  assert.ok(!('blocked' in s.values));
});

test('extra owners, auto replies, away and look', async () => {
  told.length = 0;
  const r = await set({ sudo: ['2347055555555'], privateReplies: [['Hello', 'Hi\nthere']], awayOn: true, awayStart: '21:30', font: 'bold', watermarkText: 'Mine' });
  assert.strictEqual(r.ok, true, r.error);
  assert.deepStrictEqual(store.getSudo(), ['2347055555555']);
  assert.deepStrictEqual({ ...store.getPrivateFilters() }, { hello: 'Hi\nthere' });
  assert.strictEqual(features.data.away.start, '21:30');
  assert.strictEqual(store.getFont(), 'bold');
  assert.match(told[0], /2347055555555/);
  assert.match((await set({ awayStart: '99' })).error, /22:00/);
  assert.strictEqual((await set({ privateReplies: [['a', 'b'], ['A', 'c']] })).ok, false);
});

test('a list too long to show is shown read-only and cannot be wiped', async () => {
  const f = store.getGlobalFilters();
  for (let i = 0; i < 8; i++) f[`w${i}`] = 'x'.repeat(900);
  const s = await owner.snapshot(env);
  assert.strictEqual(s.manifest.modules.flatMap((m) => m.fields).find((x) => x.key === 'allReplies').readonly, true);
  assert.strictEqual((await set({ allReplies: [] })).ok, false);
  assert.strictEqual(Object.keys(f).length, 8);
  for (const k of Object.keys(f)) delete f[k];
});
