'use strict';
// 3.4.0: the website's command file is current, and the dashboard shows what was set in WhatsApp.
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-v340-'));
const site = require('../tools/site-commands');
const owner = require('../core/dashowner');
const store = require('../whatsapp/store');
const env = { sock: { user: { id: '2348000000000:1@s.whatsapp.net' }, fetchBlocklist: async () => [], groupFetchAllParticipating: async () => ({}) }, tell: async () => true };

test('site-commands.json is up to date (run: node tools/site-commands.js)', () => {
  const { generated, ...saved } = require('../site-commands.json');
  assert.ok(generated);
  assert.deepStrictEqual(saved, site.build());
});

test('what was set in WhatsApp is what the dashboard shows', async () => {
  store.setAuto('chatbot', { on: true, scope: 'selected', chats: [] });
  store.updateStatusCfg((s) => { s.like = true; s.delayMin = 3; s.delayMax = 10; s.saveTo = '2347012223333@s.whatsapp.net'; });
  const s = await owner.snapshot(env);
  assert.strictEqual(s.values.chatbotScope, 'selected');
  assert.strictEqual(s.values.statusLike, true);
  assert.deepStrictEqual([s.values.statusDelay, s.values.statusDelayMax, s.values.statusTo, s.values.statusToNumber], [3, 10, 'other', '2347012223333']);
  for (let i = 0; i < 25; i++) store.addSudo(`23480000000${10 + i}`);
  const f = (await owner.snapshot(env)).manifest.modules.flatMap((m) => m.fields).find((x) => x.key === 'sudo');
  assert.strictEqual(f.type, 'list');
  assert.match(f.items[0].text, /2348000000010/);
  assert.strictEqual((await owner.HANDLERS['owner.set']({ set: { sudo: [] } }, env)).ok, false);
  assert.strictEqual(store.getSudo().length, 25, 'a setting that is only shown can never be wiped from the site');
});
