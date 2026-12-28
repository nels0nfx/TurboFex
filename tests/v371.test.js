require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const store = require('../whatsapp/store');
const { enforce } = require('../whatsapp/moderation');
const { moderateGroupStatus } = require('../whatsapp/handler');

const jid = '120363000000000371@g.us';
const fakeSock = (log) => ({
  user: { id: '111@s.whatsapp.net' },
  sendMessage: async (to, c) => { log.push(['send', c]); return {}; },
  relayMessage: async (to, m, o) => { log.push(['relay', m, o]); },
  groupMetadata: async () => ({ id: jid, participants: [{ id: '111@s.whatsapp.net', admin: 'admin' }, { id: '222@lid' }] }),
});

test('the delete names the sender without the device number', async () => {
  const log = [];
  await enforce({ sock: fakeSock(log), jid, sender: '222:7@lid', mode: 'delete', msg: { key: { id: 'A', participant: '222:7@lid' }, message: { conversation: 'www.x.com' } }, reason: 'sending a link' });
  assert.equal(log[0][1].delete.participant, '222@lid');
});

test('a group status marked only on the message is deleted in delete mode', async () => {
  store.update(jid, (g) => { g.antigstatusMode = 'delete'; });
  const log = [];
  const msg = { statusKind: 'group', key: { id: 'B', remoteJid: jid, participant: '222@lid' }, message: { imageMessage: {} } };
  assert.equal(await moderateGroupStatus(fakeSock(log), msg), true);
  const revoke = log.find((x) => x[0] === 'relay');
  assert.equal(revoke[2].additionalAttributes.edit, '8');
  assert.equal(revoke[2].additionalNodes[0].attrs.origin, 'group_status');
});
