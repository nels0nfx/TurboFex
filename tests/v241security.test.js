require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const baileys = require('../core/baileys');
const store = require('../whatsapp/store');
const handler = require('../whatsapp/handler');

baileys.setForTests({});



const fs = require('node:fs');
const path = require('node:path');
function allCommands() {
  const out = [];
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'commands')).filter((x) => x.endsWith('.js'))) {
    const m = require(path.join(__dirname, '..', 'commands', f));
    for (const c of (Array.isArray(m) ? m : m.commands ? m.commands : [m])) if (c && c.name) out.push({ name: c.name, groupOnly: !!c.groupOnly, adminOnly: !!c.adminOnly, ownerOnly: !!(c.ownerOnly || c.realOwnerOnly) });
  }
  return out;
}

const OWNER = '27800000001@s.whatsapp.net';
const MEMBER = '27811111111@s.whatsapp.net';
const BOT = '27899999999@s.whatsapp.net';
const G = '120363000000000174@g.us';
const sent = [];
const sock = {
  user: { id: '27899999999:1@s.whatsapp.net', lid: '999888777:1@lid' },
  sendMessage: async (j, c) => { sent.push({ j, c }); return { key: { id: `K${sent.length}` } }; },
  groupMetadata: async (j) => ({ id: j, subject: 'G', participants: [{ id: OWNER, admin: 'admin' }, { id: BOT, admin: 'admin' }, { id: MEMBER }] }),
  groupFetchAllParticipating: async () => ({ [G]: { id: G, subject: 'G', participants: [] } }),
  sendPresenceUpdate: async () => {}, presenceSubscribe: async () => {}, readMessages: async () => {}, updateProfileStatus: async () => {},
};
let n = 0;
const now = () => Math.floor(Date.now() / 1000);
const dm = (t) => ({ key: { remoteJid: OWNER, id: `D${++n}`, fromMe: false }, message: { conversation: t }, messageTimestamp: now() });
const gm = (t, who = OWNER) => ({ key: { remoteJid: G, participant: who, id: `G${++n}`, fromMe: false }, message: { conversation: t }, messageTimestamp: now() });
const say = async (mk, t) => {
  sent.length = 0;
  await handler.handleMessage(sock, mk(t));
  await handler.idle();
  await new Promise((r) => setTimeout(r, 30));
  return sent.filter((x) => x.c.text).map((x) => x.c.text.split('\n')[0]);
};
const P = () => store.effectivePrefix();




const calls = [];
for (const k of ['groupParticipantsUpdate','groupSettingUpdate','groupUpdateSubject','groupUpdateDescription','groupRevokeInvite','groupLeave','groupToggleEphemeral','groupRequestParticipantsUpdate','groupMemberAddMode','groupJoinApprovalMode','updateProfilePicture','updateBlockStatus','groupAcceptInvite']) sock[k] = async (...a) => { calls.push(k); return []; };
const inv = allCommands();
const names = [...new Set(inv.filter((o) => (o.groupOnly || o.adminOnly) && !o.ownerOnly).map((o) => o.name))];
const MEMBER2 = '27833333333@s.whatsapp.net';
test('an ordinary member cannot run any admin or group command in public mode, and the owner still can', async () => {
  store.setCmdReact('off'); store.setMode('public');
  const bad = [];
  for (const n of names) {
    for (const args of ['', ' @27811111111', ' 27811111111 on', ' off', ' 5']) {
      calls.length = 0; sent.length = 0;
      const m = gm('.' + n + args, MEMBER2);
      m.message = { extendedTextMessage: { text: '.' + n + args, contextInfo: { mentionedJid: [MEMBER], participant: MEMBER, quotedMessage: { conversation: 'hi' }, stanzaId: 'Q1' } } };
      await Promise.race([handler.handleMessage(sock, m).then(() => handler.idle()), new Promise((r) => setTimeout(r, 1500))]);
      await new Promise((r) => setTimeout(r, 15));
      if (calls.length) bad.push(n + args + ' -> ' + calls.join(','));
    }
  }
  assert.deepEqual(bad, [], 'a member changed the group');
  calls.length = 0;
  await handler.handleMessage(sock, gm('.close', OWNER)); await handler.idle();
  assert.ok(calls.includes('groupSettingUpdate'), 'the owner can');
});
