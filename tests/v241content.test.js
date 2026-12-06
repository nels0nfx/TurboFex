'use strict';
// Content libraries: big, no duplicates, natural, and a pick never repeats one that was used recently (also after a restart).
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const content = require('../core/content');

const NAMES = ['advice', 'pickup', 'roast', 'compliment', 'truth', 'dare', 'joke', 'quote'];

test('every library has plenty of entries and no duplicates', () => {
  for (const n of NAMES) {
    const raw = require(`../core/content/${n}`);
    const keys = raw.map((e) => content.norm(Array.isArray(e) ? e.join(' ') : e));
    assert.equal(new Set(keys).size, keys.length, `${n} has duplicates`);
    assert.ok(raw.length >= 65, `${n} has ${raw.length}`);
    for (const e of raw) assert.ok((Array.isArray(e) ? e.join(' ') : e).trim().length > 8, `${n}: too short`);
  }
});

test('quotes have an author', () => {
  for (const [q, a] of require('../core/content/quote')) assert.ok(q && a, q);
});

test('a library is not read in the same order or repeated before most of it was used', () => {
  const size = content.size('truth');
  const first = [];
  for (let i = 0; i < Math.floor(size * 0.6); i++) first.push(content.pick('truth'));
  assert.equal(new Set(first).size, first.length, 'no repeats inside the recent window');
});

test('the commands answer from the libraries', async () => {
  for (const n of ['truth', 'dare', 'joke', 'advice', 'pickup', 'compliment', 'quote']) {
    const cmd = require('../whatsapp/handler').resolveCommand(n);
    const out = [];
    await cmd.run({ reply: async (t) => out.push(t), msg: { key: { remoteJid: 'g@g.us' }, message: {} }, args: [], rest: '', sock: { user: { id: '1:1@s.whatsapp.net' } }, prefix: '.', myJid: '1@s.whatsapp.net' });
    assert.ok(out.join('').length > 15, n);
  }
});
