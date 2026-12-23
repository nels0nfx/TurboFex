require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const baileys = require('../core/baileys');
const vcf = require('../whatsapp/vcf');
const block = require('../commands/block');
const unblock = require('../commands/unblock');

vcf.PAUSE.ms = 0;
const card = (...tels) => `BEGIN:VCARD\r\nVERSION:3.0\r\nFN:X\r\n${tels.join('\r\n')}\r\nEND:VCARD\r\n`;
const reply = (quotedMessage) => ({ key: { remoteJid: 'g@g.us', fromMe: true, id: 'A' }, message: { extendedTextMessage: { text: '/block', contextInfo: { participant: '2349000000000@s.whatsapp.net', stanzaId: 'Q', quotedMessage } } } });

async function use(cmd, quoted, extra = {}) {
  const calls = [];
  const out = [];
  const sock = {
    query: async (q) => { calls.push([q.content[0].attrs.action, q.content[0].attrs.jid]); },
    onWhatsApp: async (j) => (j.startsWith('2347') ? [] : [{ jid: j, exists: true }]),
    updateBlockStatus: async () => {},
    ...extra,
  };
  await cmd.run({ sock, jid: 'g@g.us', msg: reply(quoted), args: [], reply: async (t) => out.push(t), botIds: ['2348000000000'], config: { ownerNumber: '2348000000000' }, isGroup: true, groupMetadata: { participants: [] }, prefix: '/' });
  return { calls, text: out.join('\n') };
}

test('vcf: numbers are read and made international', () => {
  const list = vcf.parse(card('item1.TEL;waid=2348031111111:+234 803 111 1111', 'TEL;TYPE=CELL:0803 222 2222', 'TEL;VALUE=uri:tel:+44-20-7946-0000'));
  assert.deepStrictEqual(list.map((e) => vcf.toNumber(e, '234')), ['2348031111111', '2348032222222', '442079460000']);
  assert.strictEqual(vcf.toNumber({ raw: '4155551234' }, '234'), null);
  assert.strictEqual(vcf.toNumber({ raw: '(415) 555-1234' }, '1'), '14155551234');
  assert.strictEqual(vcf.countryCode('2348031111111'), '234');
  assert.strictEqual(vcf.countryCode('447911111111'), '44');
});

test('vcf: replying to several contacts blocks the numbers inside, not the sender', async () => {
  const q = { contactsArrayMessage: { contacts: [{ vcard: card('TEL;waid=2348031111111:x') }, { vcard: card('TEL:0803 222 2222', 'TEL:07000000000', 'TEL:+234 800 000 0000') }] } };
  const r = await use(block, q);
  assert.deepStrictEqual(r.calls, [['block', '2348031111111@s.whatsapp.net'], ['block', '2348032222222@s.whatsapp.net']]);
  assert.match(r.text, /Blocked numbers: 2\nNot on WhatsApp: 1/);
});

test('vcf: unblock works the same way with one contact', async () => {
  const r = await use(unblock, { contactMessage: { vcard: card('TEL;waid=2348031111111:x') } });
  assert.deepStrictEqual(r.calls, [['unblock', '2348031111111@s.whatsapp.net']]);
  assert.match(r.text, /Unblocked numbers: 1/);
});

test('vcf: a .vcf file is downloaded and used', async () => {
  baileys.setForTests({ downloadMediaMessage: async () => Buffer.from(card('TEL:+2348031111111') + card('TEL:+2348033333333')) });
  const r = await use(block, { documentMessage: { fileName: 'all.vcf', mimetype: 'text/x-vcard' } });
  assert.strictEqual(r.calls.length, 2);
});

test('vcf: an empty contact never blocks the sender, and refusals are reported', async () => {
  const none = await use(block, { contactMessage: { vcard: card() } });
  assert.deepStrictEqual(none.calls, []);
  assert.match(none.text, /no phone numbers/);
  const no = async () => { throw new Error('bad-request'); };
  const r = await use(block, { contactMessage: { vcard: card('TEL;waid=2348031111111:x') } }, { query: no, updateBlockStatus: no });
  assert.match(r.text, /Blocked numbers: 0\n.*did not accept: 2348031111111/s);
});
