'use strict';
// 3.2.0: automatic actions, scheduled messages and reminders on the dashboard.
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-v320-'));
const owner = require('../core/dashowner');
const dg = require('../core/dashgroups');
const store = require('../whatsapp/store');
const features = require('../core/features');

const told = [], presence = [];
const sock = {
  user: { id: '2348000000000:1@s.whatsapp.net' },
  fetchBlocklist: async () => [],
  sendPresenceUpdate: async (p) => { presence.push(p); },
  updateProfileStatus: async () => {},
  groupFetchAllParticipating: async () => ({ '123-456@g.us': { id: '123-456@g.us', subject: 'Family', participants: [] } }),
};
const env = { sock, tell: async (t) => { told.push(t); return true; } };
const set = (values) => owner.HANDLERS['owner.set']({ set: values }, env);
const fieldIn = (s, key) => s.manifest.modules.flatMap((m) => m.fields).find((f) => f.key === key);
test.after(() => require('../whatsapp/presence').apply(null));

test('automatic actions are saved and take effect', async () => {
  const r = await set({ autoRead: true, typing: 'recording', typingWhere: 'all', alwaysOnline: true, reactOn: true, reactWhere: 'groups', reactEmojis: ['🔥'], voiceText: true, bioOn: true, bioText: 'Here {time}' });
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(store.getAuto('read'), true);
  assert.strictEqual(store.getAuto('recording'), true); assert.strictEqual(store.getAuto('typing'), false);
  assert.strictEqual(store.getAuto('presenceWhere'), 'all');
  assert.ok(presence.includes('available'), 'staying online starts at once');
  assert.deepStrictEqual(store.getAuto('react').emojis, ['🔥']); assert.strictEqual(store.getAuto('react').scope, 'groups');
  assert.strictEqual(features.data.voice.auto, true);
  assert.strictEqual(store.getAuto('bio').text, 'Here {time}');
  await set({ alwaysOnline: false, bioOn: false });
});

test('scheduled messages: add to your own chat, a number or a group, then remove', async () => {
  told.length = 0;
  const offered = fieldIn(await owner.snapshot(env), 'schedTo');
  assert.ok(offered.labels.includes('Group: Family'));
  assert.strictEqual((await set({ schedTime: '18:30', schedText: 'Dinner' })).ok, true);
  assert.strictEqual((await set({ schedTo: offered.options[2], schedRepeat: 'weekly', schedDay: 'fri', schedTime: '09:00', schedText: 'Meeting' })).ok, true);
  assert.strictEqual((await set({ schedTo: 'other', schedNumber: '+234 701 222 3333', schedRepeat: 'monthly', schedDate: 5, schedTime: '10:00', schedText: 'Rent' })).ok, true);
  const all = store.schedules();
  assert.deepStrictEqual(all.map((s) => [s.jid, s.repeat.kind, s.by]), [['2348000000000@s.whatsapp.net', 'once', 'owner'], ['123-456@g.us', 'weekly', 'owner'], ['2347012223333@s.whatsapp.net', 'monthly', 'owner']]);
  const items = fieldIn(await owner.snapshot(env), 'schedList').items;
  assert.match(items[0].title, /Your own chat/); assert.match(items[1].title, /Family · Fri at 9:00 AM/); assert.strictEqual(items[2].text, 'Rent');
  assert.strictEqual((await set({ schedList: [items[0].id] })).ok, true);
  assert.strictEqual(store.schedules().length, 2);
  assert.match(told[told.length - 1], /removed 1/);
});

test('a wrong new message changes nothing at all', async () => {
  const before = store.schedules().length, id = String(store.schedules()[0].id);
  for (const bad of [{ schedTime: '18:30' }, { schedText: 'x' }, { schedText: '.restart', schedTime: '10:00' }, { schedTo: 'other', schedText: 'x', schedTime: '10:00' }]) {
    const r = await set({ ...bad, schedList: [id], autoRead: false });
    assert.strictEqual(r.ok, false, JSON.stringify(bad));
  }
  assert.strictEqual(store.schedules().length, before);
  assert.strictEqual(store.getAuto('read'), true);
});

test('text set by others in their private chat is hidden; hidden groups are not listed', async () => {
  store.addSchedule({ jid: '2349999999999@s.whatsapp.net', time: '08:00', text: 'their secret', repeat: { kind: 'daily' } });
  dg.setHidden('123-456@g.us', true);
  const s = JSON.stringify(await owner.snapshot(env));
  assert.ok(!s.includes('their secret') && !s.includes('Meeting') && !s.includes('Family'));
  dg.setHidden('123-456@g.us', false);
});

test('reminders: only your own are shown; add and remove', async () => {
  const theirs = store.addReminder({ jid: '2349999999999@s.whatsapp.net', who: '2349999999999@s.whatsapp.net', ids: ['2349999999999'], at: Date.now() + 1e6, text: 'private to them' });
  assert.strictEqual((await set({ remWhen: '2h', remText: 'Call Ada' })).ok, true);
  const s = await owner.snapshot(env), items = fieldIn(s, 'remList').items;
  assert.deepStrictEqual(items.map((i) => i.text), ['Call Ada']);
  assert.ok(!JSON.stringify(s).includes('private to them'));
  assert.match((await set({ remWhen: 'soon', remText: 'x' })).error, /Say when/);
  await set({ remList: [items[0].id, String(theirs.id)] });
  assert.deepStrictEqual(store.reminders().map((r) => r.id), [theirs.id], 'other people\'s reminders cannot be removed');
});
