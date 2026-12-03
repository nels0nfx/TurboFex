// v2.2.5: the anonymous activity log behind the dashboard's Activity page.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-ml-'));
process.env.TURBOFEX_FAST = '1';
const modlog = require('../whatsapp/modlog');
const dashlink = require('../core/dashlink');
const dg = require('../core/dashgroups');
const { enforce } = require('../whatsapp/moderation');

const J = '120363000000000001@g.us';
const file = path.join(process.env.TURBOFEX_DATA, 'modlog.json');

test('nothing is recorded while the dashboard is not linked', () => {
  modlog.add(J, 'delete', 'sending a link');
  assert.strictEqual(fs.existsSync(file), false);
  assert.deepStrictEqual(modlog.forGroup(J).items, []);
});

test('once linked: entries are kept, newest first, with no person in them', () => {
  dashlink.saveKey('a'.repeat(16) + '.' + 'b'.repeat(32));
  modlog.add(J, 'delete', 'sending a link');
  modlog.add(J, 'warn', 'sending a link @2347012345678');
  modlog.add(J, 'remove', 'raid');
  modlog.add(J, 'bogus', 'x');                       // unknown kind: ignored
  modlog.add('', 'warn', 'x');                       // no group: ignored
  modlog.add('120363000000000009@g.us', 'warn', 'other group');
  const r = modlog.forGroup(J);
  assert.deepStrictEqual(r.items.map((e) => e.k), ['remove', 'warn', 'delete']);
  assert.deepStrictEqual(r.week, { delete: 1, warn: 1, remove: 1, failed: 0 });
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes('2347012345678'), 'a number in the reason is removed');
  for (const e of r.items) assert.deepStrictEqual(Object.keys(e).sort(), ['k', 'r', 't']);
});

test('it keeps at most 300 entries and drops old ones', () => {
  for (let i = 0; i < 350; i++) modlog.add(J, 'delete', 'spam ' + i);
  assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).length <= 300);
  const old = JSON.parse(fs.readFileSync(file, 'utf8')); old[0].t = Date.now() - 31 * 86400000; fs.writeFileSync(file, JSON.stringify(old));
  modlog.forget(); // reset the cache, then re-add
  modlog.add(J, 'warn', 'fresh');
  assert.strictEqual(modlog.forGroup(J).items.length, 1);
});

test('the protections write to it: delete, warn, remove (the real enforce)', async () => {
  modlog.forget();
  const sock = { sendMessage: async () => ({}), groupParticipantsUpdate: async () => [{ status: '200' }], relayMessage: async () => ({}) };
  const msg = { key: { id: 'M1', remoteJid: J, participant: '2347011111111@s.whatsapp.net' } };
  await enforce({ sock, jid: J, sender: '2347011111111@s.whatsapp.net', msg, mode: 'delete', reason: 'sending a link', rule: '' });
  await enforce({ sock, jid: J, sender: '2347011111111@s.whatsapp.net', msg, mode: 'warn', reason: 'sending a link', rule: 'no links' });
  await enforce({ sock, jid: J, sender: '2347011111111@s.whatsapp.net', msg, mode: 'kick', reason: 'sending a link', rule: '' });
  const kinds = modlog.forGroup(J).items.map((e) => e.k);
  assert.ok(kinds.includes('delete') && kinds.includes('warn') && kinds.includes('remove'), kinds.join());
  assert.ok(!fs.readFileSync(file, 'utf8').includes('2347011111111'));
});

test('group.get carries the log, and unlinking deletes it', async () => {
  modlog.add(J, 'warn', 'flooding');
  const sock = { user: { id: '1:1@s.whatsapp.net' }, groupFetchAllParticipating: async () => ({ [J]: { id: J, subject: 'Fam', participants: [] } }) };
  const r = await dg.HANDLERS['group.get']({ h: dg.handle(J) }, { sock });
  assert.strictEqual(r.ok, true);
  assert.ok(r.data.log.items.length >= 1 && typeof r.data.log.week.warn === 'number');
  assert.ok(!JSON.stringify(r.data.log).includes('@'));
  dashlink.forget();
  assert.strictEqual(fs.existsSync(file), false);
  assert.deepStrictEqual(modlog.forGroup(J).items, []);
  const m = dg.MANIFEST.modules.find((x) => x.id === 'activity');
  assert.ok(m && m.feed === true && m.fields.length === 0);
});
