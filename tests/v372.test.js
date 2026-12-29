require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const presence = require('../whatsapp/presence');
const sock = (status) => ({ user: { id: '234:5@s.whatsapp.net' }, fetchStatus: async (jid) => { assert.equal(jid, '234@s.whatsapp.net'); return [{ id: jid, status: { status, setAt: new Date() } }]; } });

test('auto bio keeps the own WhatsApp bio and never adds the time twice', async () => {
  assert.equal(await presence.ownBio(sock('Busy building')), 'Busy building');
  const written = presence.fillBio(presence.bioTemplate({ base: 'Busy building' }));
  assert.ok(written.startsWith('Busy building • '));
  assert.equal(await presence.ownBio(sock(written)), 'Busy building');
  assert.equal(await presence.ownBio(sock(presence.fillBio())), '');
  assert.equal(await presence.ownBio({ user: { id: '1@s.whatsapp.net' }, fetchStatus: async () => { throw new Error('no'); } }), null);
  assert.equal(presence.bioTemplate({ text: 'mine {time}', base: 'x' }), 'mine {time}');
});
