// v2.9.5: daily tips about features the owner has not turned on, sent where the owner chooses.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const tips = require('../whatsapp/tips');
const store = require('../whatsapp/store');
const cmd = require('../commands/tips');

const sock = () => { const sent = []; return { sent, user: { id: '111@s.whatsapp.net' }, sendMessage: async (to, c) => sent.push([to, c.text]) }; };
const run = async (args, s, jid = 'me@s.whatsapp.net') => { const said = []; await cmd.run({ args, reply: async (t) => said.push(t), prefix: '/', sock: s, jid }); return said.join('\n'); };

test('every tip names a real command and its state can be read', () => {
  const names = new Set();
  for (const f of fs.readdirSync(path.join(__dirname, '../commands'))) { if (f.endsWith('.js')) for (const c of [].concat(require('../commands/' + f))) if (c && c.name) names.add(c.name); }
  store.getGroup('1@g.us');
  for (const [name, , about, used] of tips.CATALOG) {
    assert.ok(names.has(name), name + ' is a command');
    assert.ok(about.length < 80, name);
    assert.strictEqual(typeof used(), 'boolean', name);
  }
});

test('one message a day from 10:00, three new features, none that is in use', async () => {
  const s = sock();
  tips.change({ sent: [], day: '', to: null, on: true });
  store.setAnticall('reject');
  const clock = require('../core/clock');
  let at = Date.UTC(2027, 0, 5, 0, 0);
  while (clock.parts(new Date(at)).hhmm !== '09:00') at += 60000;
  assert.strictEqual(await tips.daily(s, at), 0, 'too early');
  assert.strictEqual(await tips.daily(s, at + 2 * 3600000), 3);
  assert.strictEqual(await tips.daily(s, at + 3 * 3600000), 0, 'once a day');
  assert.ok(!s.sent[0][1].includes('*anticall*'), 'already on');
  const first = tips.cfg().sent;
  assert.strictEqual(await tips.daily(s, at + 26 * 3600000), 3);
  assert.strictEqual(new Set(tips.cfg().sent).size, 6);
  assert.deepStrictEqual(tips.cfg().sent.slice(0, 3), first);
  store.setAnticall('off');
});

test('the owner chooses the chat, and can turn the tips off', async () => {
  const s = sock();
  tips.change({ sent: [], day: '' });
  await run(['here'], s, '5@g.us'); assert.strictEqual(tips.cfg().to, '5@g.us');
  await run(['2348012345678'], s); assert.strictEqual(tips.cfg().to, '2348012345678@s.whatsapp.net');
  await run([], s); assert.strictEqual(s.sent[0][0], '2348012345678@s.whatsapp.net');
  await run(['me'], s); assert.strictEqual(tips.cfg().to, null);
  await run(['off'], s); assert.strictEqual(await tips.daily(s, Date.UTC(2027, 1, 5, 14)), 0);
});

test('a failed send is tried again and nothing is marked as told', async () => {
  tips.change({ on: true, sent: [], day: '', retryAt: 0 });
  const at = Date.UTC(2027, 2, 5, 14);
  assert.strictEqual(await tips.daily({ user: { id: '1@s.whatsapp.net' }, sendMessage: async () => { throw new Error('down'); } }, at), 0);
  assert.deepStrictEqual(tips.cfg().sent, []);
  assert.strictEqual(tips.cfg().day, '');
});
