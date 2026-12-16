require('./_setup');
require('./_unpack');
const test = require('node:test');
const assert = require('node:assert');
const baileys = require('../core/baileys');
const features = require('../core/features');
const msglog = require('../whatsapp/msglog');
const housekeeping = require('../whatsapp/housekeeping');
const sweeper = require('../core/sweeper');
const prices = require('../core/prices');
const fs = require('fs');
const path = require('path');
const { DATA } = require('../core/paths');

console.log = () => {};
console.error = () => {};
baileys.setForTests({});

const OWNER = '27800000001@s.whatsapp.net';
const sent = [];
const sock = {
  user: { id: '27899999999:1@s.whatsapp.net', lid: '999888777:1@lid' },
  sendMessage: async (to, content) => { sent.push({ to, content }); return { key: { id: `K${sent.length}` } }; },
};
const cmd = (file, name) => [].concat(require(file)).find((c) => c.name === name);
const run = async (command, args, extra = {}) => {
  const out = [];
  sent.length = 0;
  await command.run({ sock, jid: OWNER, msg: { key: { remoteJid: OWNER, id: 'M1', fromMe: false }, message: { conversation: args.join(' ') } }, args, rest: args.join(' '), prefix: '.', isOwner: true, isGroup: false, config: {}, reply: async (t) => { out.push(t); }, ...extra });
  return out;
};

test('snip: save, send as written, list, delete', async () => {
  const c = cmd('../commands/snip', 'snip');
  assert.match((await run(c, ['save', 'price', 'Our', 'price', 'is', '*5000*']))[0], /Saved/);
  await run(c, ['price']);
  assert.strictEqual(sent[0].content.text, 'Our price is *5000*');
  assert.match((await run(c, ['list']))[0], /snip price/);
  assert.match((await run(c, ['nothing']))[0], /do not have/);
  assert.match((await run(c, ['delete', 'price']))[0], /Deleted/);
  assert.match((await run(c, ['save', 'x']))[0], /name and the text/);
});

test('invoice: makes a numbered PDF with the right total, rejects bad items', async () => {
  const c = cmd('../commands/invoice', 'invoice');
  features.data.invoice.counter = 0;
  await run(c, ['Ada', 'Obi', '|', 'Logo', 'design', '1', '15000', '|', 'Cards', '100', '50']);
  const doc = sent[0].content;
  assert.strictEqual(doc.fileName, 'INV-0001.pdf');
  assert.strictEqual(doc.mimetype, 'application/pdf');
  assert.ok(doc.document.slice(0, 5).toString() === '%PDF-');
  assert.match(doc.caption, /20,000/);
  assert.match((await run(c, ['Ada', '|', 'Logo']))[0], /Invoice/);
  assert.strictEqual(features.data.invoice.counter, 1, 'a rejected invoice does not use a number');
  assert.match((await run(c, ['currency', 'usd']))[0], /USD/);
});

test('followup: add, list, done; the reminder is sent once and says if they wrote back', async () => {
  const c = cmd('../commands/followup', 'followup');
  features.data.leads = {};
  assert.match((await run(c, ['add', '2348011112222', '3', 'sent', 'the', 'price']))[0], /3 days/);
  assert.match((await run(c, ['list']))[0], /2348011112222/);
  assert.match((await run(c, ['add', 'abc']))[0], /number and the days/);
  features.data.leads['2348011112222'].lastIn = Date.now() + 10;
  await housekeeping.tick(sock, Date.now() + 4 * 86400000);
  assert.strictEqual(sent.length, 1);
  assert.match(sent[0].content.text, /wrote to you/);
  await housekeeping.tick(sock, Date.now() + 5 * 86400000);
  assert.strictEqual(sent.length, 1, 'only one reminder');
  assert.match((await run(c, ['done', '1']))[0], /Removed/);
});

test('linkcheck: flags scam signs, stays calm for a normal link', async () => {
  const mod = require('../commands/linkcheck');
  const bad = mod.inspect('http://paypal-login.verify-account.xyz/free-gift');
  assert.ok(bad.flags.length >= 3);
  const good = mod.inspect('https://www.google.com/search?q=a');
  assert.deepEqual(good.flags, []);
  assert.ok(mod.inspect('http://192.168.1.5/login').flags.some((f) => /number/.test(f)));
  assert.match((await run(mod, ['https://bit.ly/abc']))[0], /shortened/);
  assert.match((await run(mod, []))[0], /Send a link/);
});

test('pricealert: add, list, remove, and the background job fires once when the price passes', async () => {
  const c = cmd('../commands/pricealert', 'pricealert');
  const real = prices.many; const realUsd = prices.usd;
  prices.usd = async () => 90000;
  prices.many = async () => ({ bitcoin: 101000 });
  features.data.pricealerts = [];
  assert.match((await run(c, ['btc', 'above', '100000']))[0], /Now:\* \$90,000/);
  assert.match((await run(c, ['list']))[0], /bitcoin\* above/);
  assert.match((await run(c, ['btc', 'sideways', '1']))[0], /above or below/);
  await housekeeping.tick(sock, Date.now() + 10 * 60 * 1000);
  assert.match(sent[0].content.text, /bitcoin is above/);
  assert.deepEqual(features.data.pricealerts, []);
  prices.usd = async () => null;
  assert.match((await run(c, ['zzzz', 'above', '5']))[0], /do not know the coin/);
  prices.many = real; prices.usd = realUsd;
});

test('cleanup: removes old temp files only, keeps settings; on/off/days validated', async () => {
  const tmp = path.join(DATA, 'tmp'); fs.mkdirSync(tmp, { recursive: true });
  const old = path.join(tmp, 'old.bin'); const fresh = path.join(tmp, 'fresh.bin'); const keep = path.join(DATA, 'groups.json');
  fs.writeFileSync(old, 'x'.repeat(2048)); fs.writeFileSync(fresh, 'y'); fs.writeFileSync(keep, '{}');
  const past = new Date(Date.now() - 10 * 86400000); fs.utimesSync(old, past, past);
  const r = sweeper.run(7);
  assert.ok(r.removed >= 1);
  assert.ok(!fs.existsSync(old)); assert.ok(fs.existsSync(fresh)); assert.ok(fs.existsSync(keep));
  const c = cmd('../commands/cleanup', 'cleanup');
  assert.match((await run(c, ['days', '0']))[0], /1 to 90/);
  assert.match((await run(c, ['on']))[0], /ON/);
  assert.strictEqual(features.data.cleanup.on, true);
  assert.match((await run(c, ['now']))[0], /Cleanup done/);
  await run(c, ['off']);
});

test('msgsearch: off by default; when on it finds words, limits to a chat, and clear empties it', async () => {
  const c = cmd('../commands/msgsearch', 'msgsearch');
  assert.strictEqual(msglog.add({ jid: OWNER, text: 'hello' }), false, 'nothing is kept while off');
  assert.match((await run(c, ['invoice']))[0], /OFF/);
  await run(c, ['on']);
  msglog.add({ jid: OWNER, name: 'Ada', text: 'Please send the invoice 5000' });
  msglog.add({ jid: '2348000000000@s.whatsapp.net', name: 'Bob', text: 'invoice paid' });
  assert.match((await run(c, ['invoice', '5000']))[0], /1 found/);
  assert.match((await run(c, ['invoice']))[0], /2 found/);
  assert.match((await run(c, ['here', 'paid']))[0], /Nothing found/);
  assert.match((await run(c, ['clear']))[0], /deleted/);
  assert.strictEqual(msglog.count(), 0);
  await run(c, ['off']);
});

test('autobackup: on/off, and "now" sends the settings files to the chat', async () => {
  const c = cmd('../commands/autobackup', 'autobackup');
  fs.writeFileSync(path.join(DATA, 'groups.json'), '{"a":1}');
  assert.match((await run(c, ['on']))[0], /ON/);
  await run(c, ['now']);
  assert.ok(sent.some((s) => s.content.fileName === 'turbofex-groups.json'));
  assert.match((await run(c, ['off']))[0], /OFF/);
});

test('dlmany: asks for links, takes at most 5, reports the ones that failed', async () => {
  const c = cmd('../commands/dlmany', 'dlmany');
  assert.match((await run(c, ['hello']))[0], /up to 5 links/);
  const out = await run(c, ['https://a.example/1', 'https://a.example/2', 'https://a.example/3', 'https://a.example/4', 'https://a.example/5', 'https://a.example/6']);
  assert.match(out[0], /first 5 links/);
  assert.match(out[1], /5 of 5 could not/);
});

test('no new command name or alias is used twice', () => {
  const fsx = require('fs');
  const seen = new Map();
  for (const f of fsx.readdirSync(path.join(__dirname, '..', 'commands')).filter((x) => x.endsWith('.js'))) {
    const m = require(path.join(__dirname, '..', 'commands', f));
    for (const c of (Array.isArray(m) ? m : m.commands ? m.commands : [m])) {
      if (!c || !c.name) continue;
      for (const n of [c.name, ...(c.aliases || [])]) {
        assert.ok(!seen.has(n) || seen.get(n) === c.name, `${n} used by ${seen.get(n)} and ${c.name}`);
        seen.set(n, c.name);
      }
    }
  }
});
