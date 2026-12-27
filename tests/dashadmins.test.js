// v2.2.9: group admins on the dashboard (core/dashadmins.js and the admin parts of core/dashgroups.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-dm-'));
const store = require('../whatsapp/store');
const dg = require('../core/dashgroups');
const da = require('../core/dashadmins');
const dc = require('../core/dashcmd');
const H = { ...dg.HANDLERS, ...da.HANDLERS, signin: dc.HANDLERS['signin.code'] };

const A = '120363000000000001@g.us', B = '120363000000000002@g.us';
const ME = '111@s.whatsapp.net', SAM = '2348011111111', LEE = '2348022222222';
let admins = { [A]: [SAM], [B]: [] };   // phone numbers that are admins right now
const sent = [], told = [];
const part = (n, adm) => ({ id: n + '@s.whatsapp.net', admin: adm ? 'admin' : null });
const sock = {
  user: { id: '111:2@s.whatsapp.net' },
  sendMessage: async (to, m) => { if (to.startsWith('999')) throw new Error('not on whatsapp'); sent.push([to, m.text]); return {}; },
  groupFetchAllParticipating: async () => Object.fromEntries([[A, 'Alpha'], [B, 'Beta']].map(([id, sub]) => [id, { id, subject: sub, participants: [part('111', true), part(SAM, admins[id].includes(SAM)), part(LEE, admins[id].includes(LEE)), part('2347000000000', false)] }])),
};
const env = { sock, tell: async (t) => { told.push(t); return true; } };
const hA = dg.handle(A), hB = dg.handle(B);
let sam, lee;

test('inviting an admin messages them, tells the owner, and refuses bad input', async () => {
  assert.strictEqual((await H['admins.add']({ number: '12', label: 'x' }, env)).ok, false);
  assert.strictEqual((await H['admins.add']({ number: SAM, label: '  ' }, env)).ok, false);
  assert.strictEqual((await H['admins.add']({ number: '9990000000', label: 'Ghost' }, env)).ok, false, 'a number the bot cannot message is not added');
  assert.strictEqual(da.list().length, 0);
  const r = await H['admins.add']({ number: '+' + SAM, label: ' *Sam*  ' }, env);
  assert.strictEqual(r.ok, true); sam = r.data.id;
  assert.strictEqual(da.list()[0].label, 'Sam');
  assert.ok(sent.at(-1)[0] === SAM + '@s.whatsapp.net' && sent.at(-1)[1].includes('invited'));
  assert.ok(told.at(-1).includes('group admin added') && told.at(-1).includes('Sam') && !told.at(-1).includes(SAM));
  assert.strictEqual((await H['admins.add']({ number: SAM, label: 'Again' }, env)).ok, false, 'no duplicates');
  lee = (await H['admins.add']({ number: LEE, label: 'Lee' }, env)).data.id;
  for (let i = 0; i < 8; i++) await H['admins.add']({ number: '23480333333' + i + '0', label: 'p' + i }, env);
  assert.strictEqual(da.list().length, da.MAX); assert.strictEqual((await H['admins.add']({ number: '2348044444444', label: 'Over' }, env)).ok, false);
  for (const x of da.list().slice(2)) await H['admins.remove']({ id: x.id }, env);
  assert.strictEqual(da.list().length, 2);
});

test('the group list says which invited admins are admins of each group', async () => {
  admins = { [A]: [SAM], [B]: [LEE] };
  const r = await H.groups({ fresh: true }, env);
  const byName = Object.fromEntries(r.data.list.map((g) => [g.name, g.adm]));
  assert.deepStrictEqual(byName, { Alpha: [sam], Beta: [lee] });
  assert.ok(r.data.manifest.modules.find((m) => m.id === 'admins').ownerOnly === true);
});

test('an admin can open only a group they admin, and does not see the owner-only switch', async () => {
  const ok = await H['group.get']({ h: hA, by: sam }, env);
  assert.strictEqual(ok.ok, true); assert.ok(!('adminStrict' in ok.data.values)); assert.strictEqual(ok.data.noStrict, true);
  assert.strictEqual((await H['group.get']({ h: hB, by: sam }, env)).ok, false, 'not an admin of Beta');
  assert.strictEqual((await H['group.get']({ h: hA, by: 'deadbeef' }, env)).ok, false, 'not invited');
  const owner = await H['group.get']({ h: hA }, env);
  assert.strictEqual(owner.data.values.adminStrict, false);
});

test('an admin changes normal settings; the owner is told; strict modes need the owner to allow them', async () => {
  told.length = 0;
  assert.strictEqual((await H['group.set']({ h: hA, by: sam, set: { welcome: true } }, env)).ok, true);
  assert.strictEqual(store.getGroup(A).welcome, true);
  assert.ok(told.some((t) => t.includes('group admin changed settings') && t.includes('Sam') && t.includes('Alpha')));
  const no = await H['group.set']({ h: hA, by: sam, set: { antilinkMode: 'kick' } }, env);
  assert.strictEqual(no.ok, false); assert.match(no.error, /not allowed kick or lock/);
  assert.notStrictEqual(store.getGroup(A).antilinkMode, 'kick');
  assert.strictEqual((await H['group.set']({ h: hA, by: sam, set: { antilinkMode: 'warn' } }, env)).ok, true);
  assert.strictEqual((await H['group.set']({ h: hA, by: sam, set: { adminStrict: true } }, env)).ok, false, 'admins cannot give themselves the strict modes');
  assert.strictEqual(da.strictOn(A), false);
  assert.strictEqual((await H['group.set']({ h: hA, set: { adminStrict: true } }, env)).ok, true, 'the owner can');
  assert.strictEqual(da.strictOn(A), true);
  assert.strictEqual((await H['group.set']({ h: hA, by: sam, set: { antilinkMode: 'kick' } }, env)).ok, true);
  assert.strictEqual(store.getGroup(A).antilinkMode, 'kick');
  assert.strictEqual((await H['group.get']({ h: hA, by: sam }, env)).data.noStrict, false);
});

test('a change is checked again: an admin who lost admin status or was removed cannot change anything', async () => {
  admins[A] = [];
  const lost = await H['group.set']({ h: hA, by: sam, set: { welcome: false } }, env);
  assert.strictEqual(lost.ok, false); assert.match(lost.error, /not an admin/); assert.strictEqual(store.getGroup(A).welcome, true);
  admins[A] = [SAM];
  assert.strictEqual((await H['group.set']({ h: hA, by: sam, set: { welcome: false } }, env)).ok, true);
  await H['admins.remove']({ id: sam }, env);
  assert.ok(told.at(-1).includes('group admin removed'));
  assert.strictEqual((await H['group.set']({ h: hA, by: sam, set: { welcome: true } }, env)).ok, false);
  assert.strictEqual((await H['group.get']({ h: hA, by: sam }, env)).ok, false);
  assert.strictEqual((await H['admins.remove']({ id: sam }, env)).ok, true, 'removing twice is fine');
});

test('a sign-in code for an admin goes only to an invited number, as a private message', async () => {
  sent.length = 0;
  assert.strictEqual((await H.signin({ code: '123456', to: LEE }, env)).ok, true);
  assert.strictEqual(sent[0][0], LEE + '@s.whatsapp.net'); assert.ok(sent[0][1].includes('123456'));
  assert.strictEqual((await H.signin({ code: '123456', to: SAM }, env)).ok, false, 'Sam was removed');
  assert.strictEqual((await H.signin({ code: '123456', to: '2349999999999' }, env)).ok, false);
  assert.strictEqual(sent.length, 1);
});

// 3.0.1: most groups name their members by WhatsApp's hidden id, not by number
test('3.0.1: an invited admin is recognised in a group that uses hidden ids', async () => {
  const dg = require('../core/dashgroups');
  const da2 = require('../core/dashadmins');
  const fs2 = require('fs');
  const jid = '120363000000000999@g.us';
  const sock = {
    user: { id: '2348000000000:1@s.whatsapp.net' },
    signalRepository: { lidMapping: { getLIDForPN: async (pn) => (pn === '2347055555555@s.whatsapp.net' ? '99887766554433:0@lid' : null) } },
    groupFetchAllParticipating: async () => ({ [jid]: { id: jid, subject: 'Hidden ids', participants: [{ id: '99887766554433@lid', admin: 'admin' }] } }),
  };
  const before = fs2.existsSync(path.join(require('../core/paths').DATA, 'dash-admins.json'));
  const file = path.join(require('../core/paths').DATA, 'dash-admins.json');
  const old = before ? fs2.readFileSync(file) : null;
  fs2.mkdirSync(path.dirname(file), { recursive: true });
  fs2.writeFileSync(file, JSON.stringify({ list: [{ id: 'aabbccdd', number: '2347055555555', label: 'Ada', at: 1 }] }));
  try {
    const l = await dg.HANDLERS.groups({ fresh: true }, { sock });
    const g = l.data.list.find((x) => x.name === 'Hidden ids');
    assert.deepStrictEqual(g.adm, ['aabbccdd']);
    assert.strictEqual((await dg.HANDLERS['group.get']({ h: g.h, by: 'aabbccdd' }, { sock })).ok, true);
    assert.strictEqual(da2.list().length, 1);
  } finally { if (old) fs2.writeFileSync(file, old); else fs2.rmSync(file, { force: true }); }
});
