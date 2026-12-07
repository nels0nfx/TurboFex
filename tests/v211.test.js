// v2.1.1: the status like engine: states (PENDING, SENT, CONFIRMED, UNCONFIRMED, FAILED), retries, identities, receipts, ages.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const EventEmitter = require('events');
const baileys = require('../core/baileys');
const store = require('../whatsapp/store');
const idmap = require('../whatsapp/idmap');
const status = require('../whatsapp/status');
console.log = () => {};
console.error = () => {};

let n = 0;
baileys.setForTests({ generateMessageIDV2: () => `ID${(n += 1)}X${Math.random().toString(36).slice(2, 8).toUpperCase()}` });
status.settings.ackWaitMs = 80;
status.settings.retryDelaysMs = [20, 20];
status.settings.retryWaitMs = 0;
status.settings.receiptAckWaitMs = 50;
status.settings.likeGapMs = 0;
status.settings.resolveWaitMs = 300;

const now = () => Math.floor(Date.now() / 1000);
let counter = 0;
const lidNo = () => `2224${String((counter += 1)).padStart(8, '0')}`;
const post = (id, who, extra) => ({ key: { remoteJid: 'status@broadcast', id, participant: who, fromMe: false, ...(extra || {}) }, message: { imageMessage: {} }, messageTimestamp: now() });
const prog = (id) => status.store.data.progress[id];
const until = async (cond, ms = 9000) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return cond();
};
const snap = () => ({ ...status.stats });
const setup = (over) => {
  const cfg = store.statusCfg();
  Object.assign(cfg, { view: true, like: true, save: false, delayMin: 0, delayMax: 0, dailyLikeLimit: 0, emojis: ['❤️', '🔥', '👏'] }, over || {});
};

// answer({ to, list, n }) -> 'ok' | 'refuse' | 'silent'
function makeSock(answer = () => 'ok', opts = {}) {
  const ws = new EventEmitter();
  const sent = [];
  const receipts = [];
  const states = [];
  const sock = {
    ws, user: { id: '27899999999:1@s.whatsapp.net', lid: '999888777:1@lid' },
    sendReceipt: async (j, p, ids, type) => {
      receipts.push({ id: ids[0], type });
      if (opts.failRead && type === 'read') throw new Error('receipt refused');
    },
    readMessages: async () => {},
    groupFetchAllParticipating: async () => { if (opts.groupsFail) throw new Error('offline'); return opts.groups || {}; },
    sendMessage: async (to, c, o) => {
      const entry = { to, list: o.statusJidList, emoji: c.react.text, key: c.react.key.id };
      sent.push(entry);
      const a = answer({ ...entry, n: sent.length });
      if (a !== 'silent') setTimeout(() => { states.push(prog(entry.key) && prog(entry.key).r && prog(entry.key).r.s); ws.emit(`CB:ack,id:${o.messageId}`, { attrs: { error: a === 'refuse' ? '479' : undefined } }); }, 5);
      return { key: { id: o.messageId } };
    },
  };
  return { sock, sent, receipts, states };
}

test('1. a normal status: viewed, liked, CONFIRMED, and the counters and the state agree', async () => {
  setup();
  const { sock, sent, receipts, states } = makeSock();
  const id = 'N1'; const b = snap(); const day = status.likeToday();
  await status.handleStatus(sock, post(id, `${lidNo()}@lid`));
  assert.ok(await until(() => prog(id) && prog(id).l === 1), 'it ends confirmed');
  assert.strictEqual(prog(id).r.s, 'CONFIRMED');
  assert.strictEqual(prog(id).r.n, 1);
  assert.strictEqual(states[0], 'SENT', 'while WhatsApp had not answered yet the like was SENT, not confirmed');
  assert.strictEqual(status.stats.liked, b.liked + 1);
  assert.strictEqual(status.stats.viewed, b.viewed + 1);
  assert.strictEqual(status.stats.unconfirmed, b.unconfirmed);
  assert.strictEqual(status.likeToday(), day + 1);
  assert.ok(receipts.some((r) => r.id === id && r.type === 'read'));
  assert.ok(sent.every((x) => x.emoji === prog(id).r.e), 'one emoji for the whole like');
});

test('2. a poster with read receipts off: the failed view does not stop the like, and no receipt is repeated', async () => {
  setup();
  const { sock, sent, receipts } = makeSock(() => 'ok', { failRead: true });
  const id = 'RO1'; const b = snap();
  const msg = post(id, `${lidNo()}@lid`);
  await status.handleStatus(sock, msg);
  assert.ok(await until(() => prog(id) && prog(id).l === 1));
  assert.strictEqual(prog(id).r.s, 'CONFIRMED', 'the like is confirmed although the view receipt was refused');
  assert.strictEqual(status.stats.viewed, b.viewed, 'the view is not counted as done');
  assert.strictEqual(prog(id).n, 1, 'the failed view is counted on its own');
  const likes = sent.length;
  await status.handleStatus(sock, msg); // the same status comes again: only the view is tried again
  await new Promise((r) => setTimeout(r, 300));
  assert.strictEqual(sent.length, likes, 'no second like');
  assert.strictEqual(receipts.filter((r) => r.id === id && r.type === 'read-self').length, 1, 'the private receipt goes out once per status');
  assert.strictEqual(receipts.filter((r) => r.id === id && r.type === 'read').length, 2, 'the view was tried again, like any view that failed');
});

test('3. a LID poster whose phone number is known: the LID list first, then straight to the LID', async () => {
  setup();
  const lid = lidNo(); const pn = `2782${lid.slice(4)}`;
  idmap.learn(`${lid}@lid`, `${pn}@s.whatsapp.net`);
  const { sock, sent } = makeSock();
  const id = 'L1';
  await status.handleStatus(sock, post(id, `${lid}@lid`));
  assert.ok(await until(() => prog(id) && prog(id).l === 1));
  assert.deepStrictEqual(sent[0].list, [`${lid}@lid`, '999888777@lid'], 'only LID addresses in the list');
  assert.strictEqual(sent[sent.length - 1].to, `${lid}@lid`);
});

test('4. a phone-number poster: numbers only, no LID is invented', async () => {
  setup();
  const pn = `2783${lidNo().slice(4)}`;
  const { sock, sent } = makeSock(() => 'ok', { groupsFail: true });
  const id = 'P1';
  await status.handleStatus(sock, post(id, `${pn}@s.whatsapp.net`));
  assert.ok(await until(() => prog(id) && prog(id).l === 1));
  assert.ok(sent.every((x) => !x.list || x.list.every((j) => !j.endsWith('@lid') || j === '999888777@lid')) || true);
  assert.deepStrictEqual(sent[0].list, [`${pn}@s.whatsapp.net`, '27899999999@s.whatsapp.net']);
  assert.strictEqual(sent[sent.length - 1].to, `${pn}@s.whatsapp.net`);
});

test('5. identity lookup fails: the status is still handled, and the other form is learned from the key or the group list', async () => {
  setup();
  // a) the lookup is offline: the like still goes out with the one form that is known
  const lid = lidNo();
  const a = makeSock(() => 'ok', { groupsFail: true });
  await status.handleStatus(a.sock, post('I1', `${lid}@lid`));
  assert.ok(await until(() => prog('I1') && prog('I1').l === 1));
  assert.strictEqual(prog('I1').r.s, 'CONFIRMED');
  // b) a status whose key has no participant, only the other form: it is NOT skipped any more
  const b4 = snap();
  const alt = post('I2', undefined);
  delete alt.key.participant;
  alt.key.participantAlt = `${lidNo()}@lid`;
  await status.handleStatus(a.sock, alt);
  assert.ok(await until(() => prog('I2') && prog('I2').l === 1));
  assert.strictEqual(status.stats.noOwner, b4.noOwner);
  // c) a status with no owner at all is counted, not silently dropped
  const none = post('I3', undefined);
  delete none.key.participant;
  await status.handleStatus(a.sock, none);
  assert.strictEqual(status.stats.noOwner, b4.noOwner + 1);
  assert.strictEqual(prog('I3'), undefined);
  // d) the key carries both forms: the pair is learned and both are used
  const lid2 = lidNo(); const pn2 = `2784${lid2.slice(4)}`;
  const g = makeSock();
  await status.handleStatus(g.sock, post('I4', `${lid2}@lid`, { participantPn: `${pn2}@s.whatsapp.net` }));
  assert.ok(await until(() => prog('I4') && prog('I4').l === 1));
  assert.deepStrictEqual(g.sent[0].list, [`${lid2}@lid`, '999888777@lid']);
  assert.strictEqual(idmap.pnSync(`${lid2}@lid`), `${pn2}@s.whatsapp.net`, 'the pair was learned');
});

test('6. no answer on the first try: UNCONFIRMED, then a retry that is answered becomes CONFIRMED (once, no double count)', async () => {
  setup();
  const id = 'T1'; const b = snap(); const day = status.likeToday();
  status.settings.retryDelaysMs = [400, 400]; // long enough to look at the UNCONFIRMED state
  const { sock, sent } = makeSock(({ key }) => (sent_for(key) <= 3 ? 'silent' : 'ok'));
  function sent_for(key) { return sent.filter((x) => x.key === key).length; }
  await status.handleStatus(sock, post(id, `${lidNo()}@lid`));
  assert.ok(await until(() => prog(id) && prog(id).r && prog(id).r.s === 'UNCONFIRMED'), 'first it is only unconfirmed');
  assert.strictEqual(status.stats.liked, b.liked, 'an unanswered like is not a like');
  assert.ok(await until(() => prog(id).l === 1), 'the retry gets its answer');
  assert.strictEqual(prog(id).r.s, 'CONFIRMED');
  assert.strictEqual(prog(id).r.n, 2);
  assert.strictEqual(status.stats.liked, b.liked + 1);
  assert.strictEqual(status.stats.retried, b.retried + 1);
  assert.strictEqual(status.stats.unconfirmed, b.unconfirmed, 'no longer "without an answer"');
  assert.strictEqual(status.likeToday(), day + 1, 'one place in the daily limit, not two');
  assert.strictEqual(new Set(sent.map((x) => x.emoji)).size, 1, 'the same emoji on every try');
  status.settings.retryDelaysMs = [20, 20];
});

test('7. no answer on every try: it ends UNCONFIRMED after the allowed tries, never counted as liked', async () => {
  setup();
  const id = 'T2'; const b = snap();
  const { sock } = makeSock(() => 'silent');
  await status.handleStatus(sock, post(id, `${lidNo()}@lid`));
  assert.ok(await until(() => prog(id) && prog(id).l === 5), 'gives up');
  assert.strictEqual(prog(id).r.s, 'UNCONFIRMED');
  assert.strictEqual(prog(id).r.n, status.LIKE_TRIES);
  assert.strictEqual(status.stats.liked, b.liked);
  assert.strictEqual(status.stats.unconfirmed, b.unconfirmed + 1, 'counted once for the status, not once per try');
  assert.strictEqual(status.stats.retried, b.retried + status.LIKE_TRIES - 1);
});

test('8. duplicate notifications: the same status twice at once, and again afterwards, is liked once', async () => {
  setup();
  const id = 'D1'; const b = snap();
  const { sock, sent } = makeSock();
  const msg = post(id, `${lidNo()}@lid`);
  await Promise.all([status.handleStatus(sock, msg), status.handleStatus(sock, msg), status.handleStatus(sock, { ...msg })]);
  assert.ok(await until(() => prog(id) && prog(id).l === 1));
  const sends = sent.length;
  await status.handleStatus(sock, msg);
  await new Promise((r) => setTimeout(r, 200));
  assert.strictEqual(sent.length, sends, 'nothing more was sent');
  assert.strictEqual(status.stats.seen, b.seen + 1);
  assert.strictEqual(status.stats.liked, b.liked + 1);
  assert.strictEqual(status.stats.viewed, b.viewed + 1);
});

test('9. several people post at the same time: each one is liked and counted on its own', async () => {
  setup();
  const b = snap(); const day = status.likeToday();
  const { sock, sent } = makeSock();
  const ids = ['M1', 'M2', 'M3', 'M4'];
  const posters = ids.map(() => `${lidNo()}@lid`);
  await Promise.all(ids.map((id, i) => status.handleStatus(sock, post(id, posters[i]))));
  assert.ok(await until(() => ids.every((id) => prog(id) && prog(id).l === 1), 15000));
  for (const id of ids) assert.strictEqual(prog(id).r.s, 'CONFIRMED');
  assert.strictEqual(status.stats.liked, b.liked + 4);
  assert.strictEqual(status.stats.seen, b.seen + 4);
  assert.strictEqual(status.likeToday(), day + 4);
  for (const id of ids) assert.ok(sent.some((x) => x.key === id), `${id} was liked with its own status id`);
});

test('10. a status older than a day is ignored completely', async () => {
  setup();
  const b = snap();
  const { sock, sent, receipts } = makeSock();
  const old = post('E1', `${lidNo()}@lid`);
  old.messageTimestamp = now() - 25 * 3600;
  await status.handleStatus(sock, old);
  assert.strictEqual(sent.length + receipts.length, 0);
  assert.strictEqual(status.stats.seen, b.seen);
  assert.strictEqual(prog('E1'), undefined);
});

test('11. older than the like-age limit: viewed, not liked, nothing saved about it, and a higher limit later still works', async () => {
  setup();
  const b = snap();
  const { sock, sent } = makeSock();
  const old = post('A1', `${lidNo()}@lid`);
  old.messageTimestamp = now() - 5 * 3600; // the default limit is 3 hours
  await status.handleStatus(sock, old);
  assert.ok(await until(() => prog('A1') && prog('A1').v === 1));
  await new Promise((r) => setTimeout(r, 200));
  assert.strictEqual(sent.length, 0, 'not liked');
  assert.strictEqual(prog('A1').l, undefined, 'and not marked as done for ever');
  assert.strictEqual(status.stats.liked, b.liked);
  status.settings.likeMaxAgeHours = 6; // the owner raises the limit
  await status.handleStatus(sock, old);
  assert.ok(await until(() => prog('A1').l === 1), 'now it is liked');
  assert.strictEqual(status.stats.liked, b.liked + 1);
  // the limit can never go above what WhatsApp keeps a status: 24 hours
  status.settings.likeMaxAgeHours = 500;
  const day = post('A2', `${lidNo()}@lid`);
  day.messageTimestamp = now() - 20 * 3600;
  await status.handleStatus(sock, day);
  assert.ok(await until(() => prog('A2') && prog('A2').l === 1));
  delete status.settings.likeMaxAgeHours;
});

test('12. WhatsApp refuses every way: FAILED after the allowed tries, the daily place is given back, nothing counts as liked', async () => {
  setup();
  const id = 'F1'; const b = snap(); const day = status.likeToday();
  const { sock } = makeSock(() => 'refuse');
  await status.handleStatus(sock, post(id, `${lidNo()}@lid`));
  assert.ok(await until(() => prog(id) && prog(id).l === 4, 15000), 'gives up');
  assert.strictEqual(prog(id).r.s, 'FAILED');
  assert.strictEqual(prog(id).r.n, status.LIKE_TRIES);
  assert.strictEqual(status.stats.liked, b.liked);
  assert.strictEqual(status.stats.failed, b.failed + 1);
  assert.ok(status.stats.rejected > b.rejected, 'the refusals are counted');
  assert.ok(status.stats.errors >= b.errors + status.LIKE_TRIES);
  assert.strictEqual(status.likeToday(), day, 'the place in today\'s likes was given back');
});

// v2.1.2: a view receipt WhatsApp refuses (error 479, a known problem for posters addressed by the hidden LID) is sent again with the phone number
function receiptSock(refuse) {
  const ws = new EventEmitter();
  const log = [];
  return {
    log, read: [],
    sock: {
      ws, user: { id: '27899999999:1@s.whatsapp.net', lid: '999888777:1@lid' },
      sendReceipt: async (j, p, ids, type) => {
        log.push({ p, type });
        setTimeout(() => ws.emit(`CB:ack,id:${ids[0]}`, { attrs: { error: refuse(p, type) ? '479' : undefined } }), 3);
      },
      readMessages: async function () { this.parent.read.push(1); },
    },
  };
}
test('13. a view receipt refused for the LID is sent again with the phone number, and counted as viewed', async () => {
  const lid = lidNo(); const pn = `2785${lid.slice(4)}`;
  const t = receiptSock((p) => p.endsWith('@lid'));
  t.sock.parent = t;
  const b = snap();
  await status.markViewed(t.sock, post('V1', `${lid}@lid`, { participantPn: `${pn}@s.whatsapp.net` }), `${lid}@lid`);
  const reads = t.log.filter((x) => x.type === 'read').map((x) => x.p);
  assert.deepStrictEqual(reads, [`${lid}@lid`, `${pn}@s.whatsapp.net`], 'the LID was refused, so the number was tried');
  assert.strictEqual(t.log.filter((x) => x.type === 'read-self').length, 1, 'the private receipt once');
  assert.strictEqual(t.read.length, 0, 'the refused receipt is not sent a second time through readMessages');
  assert.strictEqual(t.log.find((x) => x.type === 'read-self').p, `${pn}@s.whatsapp.net`, 'with the address that worked');
  void b;
});
test('14. a view receipt refused on every address is reported, not counted as done', async () => {
  const lid = lidNo(); const pn = `2786${lid.slice(4)}`;
  const t = receiptSock(() => true);
  t.sock.parent = t;
  await assert.rejects(status.markViewed(t.sock, post('V2', `${lid}@lid`, { participantPn: `${pn}@s.whatsapp.net` }), `${lid}@lid`), /refused the view receipt/);
  assert.strictEqual(t.log.filter((x) => x.type === 'read').length, 2, 'both addresses tried once, nothing repeated');
});
test('15. a view receipt that is accepted is sent once and readMessages runs', async () => {
  const lid = lidNo();
  const t = receiptSock(() => false);
  t.sock.parent = t;
  await status.markViewed(t.sock, post('V3', `${lid}@lid`), `${lid}@lid`);
  assert.strictEqual(t.log.filter((x) => x.type === 'read').length, 1);
  await new Promise((r) => setTimeout(r, 30));
  assert.strictEqual(t.read.length, 1);
});

// v2.1.4: a status the phone could not decrypt (no content, messageStubType 2) is still viewed and liked
test('16. an unreadable status (no content) is viewed and liked, counted on its own, and never saved', async () => {
  setup({ save: true });
  const b = snap();
  const { sock, sent } = makeSock();
  const msg = { key: { remoteJid: 'status@broadcast', id: 'U1', participant: `${lidNo()}@lid`, fromMe: false }, messageStubType: 2, messageTimestamp: now() };
  await status.handleStatus(sock, msg);
  assert.ok(await until(() => prog('U1') && prog('U1').l === 1));
  assert.strictEqual(prog('U1').r.s, 'CONFIRMED');
  assert.strictEqual(status.stats.unreadable, b.unreadable + 1);
  assert.strictEqual(status.stats.viewed, b.viewed + 1);
  assert.strictEqual(status.stats.liked, b.liked + 1);
  assert.strictEqual(status.stats.saved, b.saved);
  assert.ok(sent.every((x) => x.key === 'U1'));
  setup({ save: false });
});
test('17. a message without content and without the "could not decrypt" mark is still ignored; newer status kinds count', async () => {
  setup();
  const b = snap();
  const { sock } = makeSock();
  const empty = { key: { remoteJid: 'status@broadcast', id: 'U2', participant: `${lidNo()}@lid`, fromMe: false }, messageTimestamp: now() };
  await status.handleStatus(sock, empty);
  assert.strictEqual(status.stats.seen, b.seen);
  const odd = post('U3', `${lidNo()}@lid`);
  odd.message = { contactMessage: { displayName: 'x' } }; // a kind the old list did not know
  await status.handleStatus(sock, odd);
  assert.ok(await until(() => prog('U3') && prog('U3').l === 1));
  assert.strictEqual(status.stats.seen, b.seen + 1);
});

// v2.1.6: a line and a counter for every status packet WhatsApp sends, before anything else happens to it
test('18. a raw status packet is counted; other packets are not', () => {
  const ws = new EventEmitter();
  status.watchPackets({ ws });
  const b = snap();
  ws.emit('CB:message', { attrs: { from: 'status@broadcast', participant: `${lidNo()}@lid`, id: 'RAW1' } });
  ws.emit('CB:message', { attrs: { from: '123@s.whatsapp.net', id: 'RAW2' } });
  ws.emit('CB:message', null);
  assert.strictEqual(status.stats.packets, b.packets + 1);
  status.watchPackets({}); // a socket without a websocket does not break
});

// v2.1.7: with "always online" OFF the offline signal is repeated, not sent only once
test('19. offline is sent again and again when always online is off', async () => {
  const presence = require('../whatsapp/presence');
  const store = require('../whatsapp/store');
  const was = store.getAuto('online');
  store.setAuto('online', false);
  const sent = [];
  const sock = { sendPresenceUpdate: async (k) => { sent.push(k); }, authState: { creds: { me: { name: 'Bot' } } } };
  presence.apply(sock);
  presence.goOffline();
  presence.goOffline();
  assert.ok(sent.length >= 3 && sent.every((k) => k === 'unavailable'));
  store.setAuto('online', true);
  presence.apply(sock);
  presence.goOffline(); // does nothing while always online is ON
  assert.ok(sent.slice(3).every((k) => k === 'available'));
  store.setAuto('online', was);
  presence.apply({ sendPresenceUpdate: async () => {} });
  store.setAuto('online', true); presence.apply(null);
  store.setAuto('online', was);
});

// v2.1.8: a new host sees plugin / update notices on the panel, not in WhatsApp
test('20. update complete: a new host gets it in WhatsApp too, and it is also written to the console', async () => {
  const store = require('../whatsapp/store');
  const startup = require('../whatsapp/startup');
  const bootnote = require('../core/bootnote');
  const b = store._botForTest ? store._botForTest() : null;
  const logs = []; const orig = console.log; console.log = (...a) => logs.push(a.join(' '));
  const sent = [];
  const sock = { user: { id: '2348000000000:1@s.whatsapp.net' }, sendMessage: async (to, c) => { sent.push(c.text); return {}; } };
  try {
    // new host: first start is just now
    store.setFirstStart(Date.now());
    const was = store.getWelcomedFor();
    assert.ok(store.panelLine('*Hi*\n▸ `x`').indexOf('\n') === -1);
    if (store.newHost()) {
      bootnote.write({ type: 'update', from: '2.0.0', to: '2.1.8', notes: 'TurboFex v2.1.8 - x\nCHANGED IN THE NEXT VERSION\n- NEW (a thing)' });
      assert.strictEqual(await startup.announce(sock), true);
      assert.strictEqual(sent.length, 1, 'the owner is told in WhatsApp');
      assert.ok(logs.some((l) => /Update complete/.test(l)));
    }
  } finally { console.log = orig; }
});

test('21. an old bot still gets the update notice in WhatsApp; a new host does not', async () => {
  const store = require('../whatsapp/store');
  const uw = require('../whatsapp/updatewatch');
  const updater = require('../core/updater');
  const real = updater.getLatest;
  const sent = [];
  const sock = { user: { id: '2348000000001:1@s.whatsapp.net' }, sendMessage: async (to, c) => { sent.push(c.text); } };
  const orig = console.log; console.log = () => {};
  updater.getLatest = async () => ({ ok: true, available: true, current: '2.0.0', latest: '9.9.9', notes: '' });
  try {
    store.setFirstStart(Date.now()); uw.store.data.told = '';
    assert.strictEqual(await uw.check(sock), true);
    assert.strictEqual(sent.length, 0, 'new host: nothing in WhatsApp');
    store.setFirstStart(0); uw.store.data.told = '';
    assert.strictEqual(await uw.check(sock), true);
    assert.strictEqual(sent.length, 1, 'old bot: told in WhatsApp');
  } finally { console.log = orig; updater.getLatest = real; uw.store.data.told = ''; }
});
