'use strict';
// 3.5.0: scheduled statuses, repost, viewers, timed messages, reply ideas, instant downloads, song finder.
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-v350-'));
const store = require('../whatsapp/store');
const names = require('../whatsapp/names');
const statuspost = require('../whatsapp/statuspost');
const timed = require('../whatsapp/timed');
const splitter = require('../whatsapp/splitvideo');
const linkdrop = require('../whatsapp/linkdrop');
const findsong = require('../whatsapp/findsong');
const tools = Object.fromEntries(require('../commands/handytools').map((c) => [c.name, c]));
const posting = Object.fromEntries(require('../commands/statusposting').map((c) => [c.name, c]));

const me = '2348000000000@s.whatsapp.net';
const friend = '2347011111111@s.whatsapp.net';
const sent = [];
const sock = {
  user: { id: '2348000000000:3@s.whatsapp.net' },
  sendMessage: async (jid, content, opts) => { sent.push({ jid, content, opts }); return { key: { id: `m${sent.length}`, remoteJid: jid, fromMe: true } }; },
};
const ctx = (over) => {
  const said = [];
  const rest = over.rest || '';
  return { said, sock, jid: me, botIds: [], args: rest.split(/\s+/).filter(Boolean), rest, prefix: '.', reply: async (t) => { said.push(t); }, msg: { key: { id: 'c1', remoteJid: me, fromMe: true }, message: { conversation: rest } }, ...over };
};

test('status: no saved contacts is said plainly, nothing is posted', async () => {
  const c = ctx({ rest: 'Hello' });
  await posting.repost.run(c);
  assert.match(c.said[0], /no contacts/);
  assert.strictEqual(sent.length, 0);
});

test('status: goes to saved contacts without the hidden ones, and views and likes are counted', async () => {
  names.learnContacts([{ id: friend, name: 'Ada' }, { id: '2347022222222@s.whatsapp.net', name: 'Bo' }]);
  statuspost.hide('2347022222222');
  const c = ctx({ rest: 'Good day' });
  await posting.repost.run(c);
  assert.match(c.said[0], /for 1 contacts/);
  const out = sent.at(-1);
  assert.strictEqual(out.jid, 'status@broadcast');
  assert.deepStrictEqual(out.opts.statusJidList, [friend, me]);
  const id = statuspost.posts()[0].id;
  statuspost.onReceipts([{ key: { remoteJid: 'status@broadcast', id }, receipt: { userJid: friend, readTimestamp: 1 } }]);
  statuspost.onMessage({ key: { remoteJid: friend, fromMe: false, id: 'r' }, message: { reactionMessage: { key: { remoteJid: 'status@broadcast', id }, text: '❤️' } } });
  const v = ctx({});
  await posting.statusviews.run(v);
  assert.match(v.said[0], /Views: 1, likes: 1\nAda ❤️/);
});

test('status plan: saved, posted when due, daily ones come back the next day', async () => {
  const c = ctx({ rest: 'daily 2h Morning all' });
  await posting.statusplan.run(c);
  assert.match(c.said[0], /is set for .*every day/);
  const job = timed.list('status')[0];
  const first = job.at;
  assert.strictEqual(job.text, 'Morning all');
  const before = sent.length;
  await timed.tick(sock, job.at + 1000);
  assert.strictEqual(sent[before].content.text, 'Morning all');
  assert.ok(timed.list('status')[0].at === first + 24 * 3600 * 1000);
  const r = ctx({ rest: `remove ${job.id}` });
  await posting.statusplan.run(r);
  assert.strictEqual(timed.list('status').length, 0);
});

test('vanish and later: done at their time, and the command is taken out of another chat', async () => {
  sent.length = 0;
  const msg = { key: { id: 'c2', remoteJid: friend, fromMe: true }, message: { conversation: 'x' } };
  await tools.vanish.run(ctx({ jid: friend, msg, rest: '10m The code is 1' }));
  assert.deepStrictEqual(sent.map((s) => Object.keys(s.content)[0]), ['delete', 'text']);
  const q = { key: { id: 'c3', remoteJid: friend, fromMe: true }, message: { extendedTextMessage: { text: '.later 2h', contextInfo: { stanzaId: 'q1', participant: friend, quotedMessage: { conversation: 'Call me' } } } } };
  await tools.later.run(ctx({ jid: friend, msg: q, rest: '2h' }));
  sent.length = 0;
  await timed.tick(sock, Date.now() + 3 * 3600 * 1000);
  assert.ok(sent.some((s) => s.jid === friend && s.content.delete), 'deleted for everyone');
  const back = sent.find((s) => s.content.forward);
  assert.strictEqual(back.jid, me);
  assert.strictEqual(timed.list('later').length + timed.list('vanish').length, 0);
});

test('instant download: only the owner, only in the own chat, only when on', () => {
  const link = 'https://vm.tiktok.com/abc/';
  const mine = { key: { fromMe: true } };
  assert.strictEqual(linkdrop.link(sock, mine, me, link), null);
  store.setAuto('autolink', true);
  assert.strictEqual(linkdrop.link(sock, mine, me, link), link);
  assert.strictEqual(linkdrop.link(sock, mine, friend, link), null);
  assert.strictEqual(linkdrop.link(sock, { key: { fromMe: false } }, me, link), null);
  assert.strictEqual(linkdrop.link(sock, mine, me, `look ${link}`), null);
});

test('split: parts are counted, a tiny rest is not a part, far too long is refused', () => {
  assert.strictEqual(splitter.plan(125, 60).count, 3);
  assert.strictEqual(splitter.plan(120.5, 60).count, 2);
  assert.match(splitter.plan(5000, 60).error, /too long/);
});

test('song finder: a match, no match, and a used-up limit', async () => {
  const answer = (j) => async () => ({ json: async () => j });
  assert.strictEqual((await findsong.find(Buffer.from('x'), answer({ status: 'success', result: { title: 'T', artist: 'A' } }))).title, 'T');
  assert.deepStrictEqual(await findsong.find(Buffer.from('x'), answer({ status: 'success', result: null })), {});
  assert.strictEqual((await findsong.find(Buffer.from('x'), answer({ status: 'error', error: { error_code: 901 } }))).error, 'limit');
});

test('12-hour time: typed with or without a space, shown with AM and PM', () => {
  const clock = require('../core/clock');
  assert.strictEqual(clock.parseHHMM('6:30pm'), '18:30');
  assert.strictEqual(clock.parseHHMM('12am'), '00:00');
  assert.strictEqual(clock.parseHHMM('18:30'), '18:30');
  assert.strictEqual(clock.to12('00:05'), '12:05 AM');
  assert.strictEqual(clock.joinAmPm('remind 6:30 pm call at 5 pm'), 'remind 6:30pm call at 5 pm');
  assert.strictEqual(clock.joinAmPm('amute 10 pm 6 am'), 'amute 10pm 6am');
  assert.strictEqual(clock.joinAmPm('awayhours 10 pm - 8 am Sleeping'), 'awayhours 10pm - 8am Sleeping');
  assert.strictEqual(clock.joinAmPm('schedule monthly 1 9 am Rent'), 'schedule monthly 1 9am Rent');
});

test('status: an empty contact list is asked from WhatsApp again', async () => {
  const asked = [];
  const s = { ...sock, authState: { keys: { set: async () => {} } }, resyncAppState: async (c) => { asked.push(...c); names.learnContacts([{ id: '999@lid', phoneNumber: '2347033333333@s.whatsapp.net', name: 'Cy' }]); } };
  await statuspost.loadContacts(s, true);
  assert.deepStrictEqual(asked, ['critical_unblock_low']);
  assert.ok(statuspost.contacts(s).includes('2347033333333@s.whatsapp.net'));
});
