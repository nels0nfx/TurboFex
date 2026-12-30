require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const groupstats = require('../whatsapp/groupstats');
const football = require('../whatsapp/football');

test('wrapped counts the year', () => {
  const g = 'wrap380@g.us';
  const now = Date.parse('2026-12-30T01:00:00Z');
  groupstats.onMessage(g, '111@lid', 'hahaha', { name: 'Ada', now });
  groupstats.onMessage(g, '111@lid', 'hi', { name: 'Ada', now });
  groupstats.onMessage(g, '222@lid', 'yo', { name: 'Bo', now });
  const w = groupstats.wrapped(g, now);
  assert.equal(w.total, 3);
  assert.equal(w.top[0].name, 'Ada');
  assert.equal(w.laugh.n, 1);
  assert.equal(groupstats.wrapped(g, Date.parse('2027-01-03T12:00:00Z')).year, 2026);
});

test('football announces each thing once and nothing old', () => {
  const at = Date.now();
  const m = (state, hs, as = 0) => ({ state, hs, as, home: 'A', away: 'B', homeId: '1', awayId: '2', details: [] });
  const before = (state, hs, as = 0) => ({ state, hs, as, at });
  assert.deepEqual(football.changes(undefined, m('in', 2)), []);
  assert.deepEqual(football.changes({ state: 'in', hs: 0, as: 0, at: at - 3600000 }, m('in', 2)), []);
  assert.equal(football.changes(before('pre', 0), m('in', 0))[0].kickoff, true);
  assert.match(football.changes(before('in', 0), m('in', 1))[0].text, /GOAL/);
  assert.match(football.changes(before('in', 1), m('in', 0))[0].text, /ruled out/);
  assert.match(football.changes(before('in', 1), m('post', 1))[0].text, /Full time/);
  assert.deepEqual(football.changes(before('post', 1), m('post', 1)), []);
});

test('wrapped finds the person behind the key; football works in private chats', () => {
  const wrapped = require('../commands/wrapped');
  const w = wrapped.identify({ top: [{ key: '2348000000001', n: 2, name: '' }], night: null, laugh: null }, [{ id: '2348000000001@s.whatsapp.net' }]);
  assert.equal(w.top[0].jid, '2348000000001@s.whatsapp.net');
  assert.equal(w.top[0].label, '+2348000000001');
  assert.ok(!require('../commands/football').groupOnly);
});

test('wrapped uses the longer message count', () => {
  const { sinceStart } = require('../commands/wrapped');
  const w = sinceStart({ total: 2, people: 1, top: [{ key: '1', n: 2, name: 'Ada' }] }, { 1: 50, 2: 70 }, []);
  assert.equal(w.total, 120);
  assert.deepEqual(w.top.map((p) => p.name), ['', 'Ada']);
});
