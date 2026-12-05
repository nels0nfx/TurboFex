// v2.3.6: "vv" on a view-once that was opened before the bot saved it: the bot asks the phone once and then opens it
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const baileys = require('../core/baileys');
const store = require('../whatsapp/store');
const watchers = require('../whatsapp/watchers');
const vv = require('../commands/vv');

baileys.setForTests({ downloadMediaMessage: async (m) => Buffer.from(`FILE-${m.key.id}`) });

const OWNER = '27800000001@s.whatsapp.net';
const FRIEND = '27833333333@s.whatsapp.net';
const IMG = { mediaKey: 'k', url: 'https://x', directPath: '/d', mimetype: 'image/jpeg', caption: 'look' };
const mk = (resend) => {
  const sent = [];
  const sock = { user: { id: '27899999999:1@s.whatsapp.net' }, sendMessage: async (j, c) => { sent.push({ j, c }); return { key: { id: `K${sent.length}` } }; }, requestPlaceholderResend: resend };
  return { sock, sent };
};
// a reply to an opened view-once: the quote holds only the envelope, no file details
const quoteOf = (id) => ({ key: { remoteJid: FRIEND, id: 'CMD' + id }, message: { extendedTextMessage: { text: '.vv', contextInfo: { stanzaId: id, participant: FRIEND, quotedMessage: { viewOnceMessageV2: { message: {} } } } } } });
// what the phone sends back: the picture, inside a view-once envelope
const answer = (id) => ({ key: { remoteJid: FRIEND, id, fromMe: false }, message: { viewOnceMessageV2: { message: { imageMessage: { ...IMG } } } }, messageTimestamp: Math.floor(Date.now() / 1000) });
const run = (sock, id, replies) => vv.run({ sock, jid: OWNER, msg: quoteOf(id), args: [], reply: async (t) => { replies.push(t); }, prefix: '.', botIds: ['27899999999'], silent: false });

test('vv on an opened view-once the bot never saved: it asks the phone, the phone answers, and the picture is sent', async () => {
  watchers.timing.answerWait = 600;
  try {
    store.updateWatch('viewonce', (w) => { w.mode = 'off'; });
    const asked = [];
    const ctx = mk(async (key) => { asked.push(key.id); setTimeout(() => watchers.early(ctx.sock, answer('OPENED1')), 40); });
    const replies = [];
    await run(ctx.sock, 'OPENED1', replies);
    assert.deepStrictEqual(asked, ['OPENED1'], 'the phone was asked once');
    assert.deepStrictEqual(replies, [], 'no progress message while the phone is asked');
    const img = ctx.sent.find((s) => s.c.image);
    assert.ok(img, 'the picture was sent');
    assert.match(img.c.caption, /View-once opened/);
    assert.strictEqual(ctx.sent.filter((s) => s.c.image).length, 1, 'sent once, not also by the automatic copy');
  } finally { watchers.timing.answerWait = 20000; }
});

test('vv: when the phone does not answer, the owner gets the clear message and it asked only once', async () => {
  watchers.timing.answerWait = 120;
  try {
    const asked = [];
    const ctx = mk(async (key) => { asked.push(key.id); });
    const replies = [];
    await run(ctx.sock, 'OPENED2', replies);
    assert.strictEqual(asked.length, 1);
    assert.ok(replies.some((t) => /Unable to retrieve the message/.test(t)));
    assert.ok(!ctx.sent.some((s) => s.c.image));
  } finally { watchers.timing.answerWait = 20000; }
});

test('vv: a bot that cannot ask the phone keeps the old clear message', async () => {
  const ctx = mk(undefined);
  const replies = [];
  await run(ctx.sock, 'OPENED3', replies);
  assert.ok(replies.some((t) => /Unable to retrieve the message/.test(t)));
});
