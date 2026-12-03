// v2.2.2: the dashboard shows and changes group settings (core/dashgroups.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.TURBOFEX_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-dg-'));
const dg = require('../core/dashgroups');
const store = require('../whatsapp/store');
const groups = require('../whatsapp/groups');
const cmd = require('../commands/dashboard');
const i18n = require('../core/i18n');

const A = '120363000000000001@g.us', B = '120363000000000002@g.us';
const sock = {
  user: { id: '2348000000000:5@s.whatsapp.net' },
  groupFetchAllParticipating: async () => ({
    [A]: { id: A, subject: 'Family', participants: [{ id: '2348000000000@s.whatsapp.net', admin: 'admin' }, { id: '2347011111111@s.whatsapp.net' }] },
    [B]: { id: B, subject: 'Work', participants: [{ id: '2348000000000@s.whatsapp.net' }, { id: '2347022222222@s.whatsapp.net', admin: 'admin' }] },
  }),
};
const sent = [];
const env = () => ({ sock, tell: async (t) => { sent.push(t); return true; } });
const H = dg.HANDLERS;
const hOf = (jid) => dg.handle(jid);

test('groups are listed with handles and names only', async () => {
  const r = await H.groups({ fresh: true }, env());
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.list.length, 2);
  const txt = JSON.stringify(r.data.list);
  assert.ok(!txt.includes('@g.us') && !txt.includes('2347'), 'no group id and no member number');
  assert.deepStrictEqual(Object.keys(r.data.list[0]).sort(), ['adm', 'h', 'name', 'size']);
  assert.ok(/^[0-9a-f]{16}$/.test(r.data.list[0].h));
  assert.strictEqual(r.data.list.find((g) => g.name === 'Family').size, 2);
});

test('the handle is stable and differs per group', () => {
  assert.strictEqual(hOf(A), hOf(A));
  assert.notStrictEqual(hOf(A), hOf(B));
});

test('group.get gives the values and whether the bot is admin', async () => {
  const r = await H['group.get']({ h: hOf(A) }, env());
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.name, 'Family');
  assert.strictEqual(r.data.botAdmin, true);
  assert.strictEqual(r.data.values.antilinkMode, 'off');
  assert.strictEqual(r.data.values.welcomeText, '');
  const w = await H['group.get']({ h: hOf(B) }, env());
  assert.strictEqual(w.data.botAdmin, false);
  assert.strictEqual((await H['group.get']({ h: 'abc' }, env())).ok, false);
  assert.strictEqual((await H['group.get']({ h: '0123456789abcdef' }, env())).ok, false);
});

test('group.set changes the real settings', async () => {
  const r = await H['group.set']({ h: hOf(A), set: { antilinkMode: 'delete', welcome: true, welcomeText: 'Hi @user to {group}', badWords: ['Spam', 'spam', 'scam'], antispamLimit: 5 } }, env());
  assert.strictEqual(r.ok, true);
  const g = store.getGroup(A);
  assert.strictEqual(g.antilinkMode, 'delete');
  assert.strictEqual(g.welcome, true);
  assert.strictEqual(g.welcomeText, 'Hi @user to {group}');
  assert.deepStrictEqual(g.badWords, ['spam', 'scam']);
  assert.strictEqual(g.antispamLimit, 5);
  assert.strictEqual(r.data.values.antilinkMode, 'delete');
  await H['group.set']({ h: hOf(A), set: { welcomeText: '' } }, env());
  assert.strictEqual(store.getGroup(A).welcomeText, null);
});

test('a change made in WhatsApp shows up in the next group.get', async () => {
  store.update(A, (g) => { g.antiwordMode = 'warn'; });
  assert.strictEqual((await H['group.get']({ h: hOf(A) }, env())).data.values.antiwordMode, 'warn');
});

test('bad values change nothing at all', async () => {
  const before = JSON.stringify(store.getGroup(B));
  const bad = [
    { antilinkMode: 'ban' }, { antilinkMode: 5 }, { antispamLimit: 1 }, { antispamLimit: 31 }, { antispamLimit: 5.5 }, { antispamLimit: '5' },
    { antiraid: 'delete' }, { welcome: 'yes' }, { welcomeText: 'x'.repeat(501) }, { welcomeText: 5 }, { badWords: 'spam' }, { badWords: ['a'] },
    { badWords: ['x'.repeat(31)] }, { badWords: Array.from({ length: 51 }, (_, i) => 'word' + i) }, { badWords: [5] },
    { nothing: true }, { __proto__x: 1 }, { constructor: 1 }, { toString: 1 }, { antilink: true },
  ];
  for (const set of bad) {
    const r = await H['group.set']({ h: hOf(B), set: { welcome: true, ...set } }, env());
    assert.strictEqual(r.ok, false, JSON.stringify(set));
  }
  assert.strictEqual((await H['group.set']({ h: hOf(B), set: 'x' }, env())).ok, false);
  assert.strictEqual((await H['group.set']({ h: hOf(B) }, env())).ok, false);
  assert.strictEqual((await H['group.set']({ h: hOf(B), set: {} }, env())).ok, false);
  assert.strictEqual(JSON.stringify(store.getGroup(B)), before);
});

test('switching on kick or lock tells the owner, other changes do not', async () => {
  sent.length = 0;
  await H['group.set']({ h: hOf(B), set: { antilinkMode: 'warn' } }, env());
  assert.strictEqual(sent.length, 0);
  await H['group.set']({ h: hOf(B), set: { antilinkMode: 'kick', antiraid: 'lock' } }, env());
  assert.strictEqual(sent.length, 1);
  assert.ok(sent[0].includes('Work') && sent[0].includes('links: kick') && sent[0].includes('raids: lock'));
  sent.length = 0;
  await H['group.set']({ h: hOf(B), set: { antilinkMode: 'kick' } }, env());   // already on: no new notice
  assert.strictEqual(sent.length, 0);
});

test('the owner switch hides groups from the site', async () => {
  dg.setHidden(B, true);
  let r = await H.groups({}, env());
  assert.deepStrictEqual(r.data.list.map((g) => g.name), ['Family']);
  assert.strictEqual((await H['group.get']({ h: hOf(B) }, env())).ok, false);
  assert.strictEqual((await H['group.set']({ h: hOf(B), set: { welcome: true } }, env())).ok, false);
  dg.setHidden(B, false);
  dg.setOn(false);
  r = await H.groups({}, env());
  assert.strictEqual(r.data.on, false);
  assert.strictEqual(r.data.list.length, 0);
  assert.strictEqual((await H['group.get']({ h: hOf(A) }, env())).ok, false);
  dg.setOn(true);
  assert.strictEqual((await H['group.get']({ h: hOf(A) }, env())).ok, true);
});

test('every manifest field is a real, safe setting', () => {
  const ids = new Set();
  for (const m of dg.MANIFEST.modules) {
    assert.ok(!ids.has(m.id)); ids.add(m.id);
    for (const f of m.fields) {
      assert.ok(['toggle', 'select', 'number', 'text', 'words'].includes(f.type));
      assert.ok(f.get || Object.prototype.hasOwnProperty.call(store.getGroup(A), f.key) || f.key.endsWith('Text'), f.key);
    }
  }
  assert.ok(JSON.stringify(dg.MANIFEST).length < 6000);
});

test('the dashboard command: groups on / off / hide / show, in a private chat only', async () => {
  const out = [];
  const run = (args, isGroup = false) => cmd.run({ args, reply: async (t) => out.push(t), prefix: '.', isGroup, config: {}, sock });
  await run(['groups', 'off']); assert.strictEqual(dg.isOn(), false);
  await run(['groups', 'on']); assert.strictEqual(dg.isOn(), true);
  await run(['groups', 'hide', 'Work']); assert.deepStrictEqual(dg.hiddenList(), [B]);
  await run(['groups', 'show', 'Work']); assert.deepStrictEqual(dg.hiddenList(), []);
  out.length = 0; await run(['groups', 'hide', 'Nothing']); assert.ok(out[0].includes('could not find'));
  out.length = 0; await run(['groups', 'off'], true); assert.ok(out[0].includes('private chat')); assert.strictEqual(dg.isOn(), true);
});

test('the new texts are translated in every language and keep their {} parts', () => {
  const ROOT = path.join(__dirname, '..');
  const en = require(path.join(ROOT, 'core/lang/dash2-fr.js'));
  for (const code of ['fr', 'es', 'pt', 'ar', 'id']) {
    const t = require(path.join(ROOT, `core/lang/dash2-${code}.js`));
    assert.deepStrictEqual(Object.keys(t), Object.keys(en));
    for (const [k, v] of Object.entries(t)) {
      assert.strictEqual(v.split('{}').length, k.split('{}').length, k);
      assert.strictEqual(v.split('`').length, k.split('`').length, k);
      assert.ok(!v.includes('\n'));
    }
  }
  assert.ok(typeof i18n.translate('✅ *Hidden:* Work') === 'string');
});

// ---------- v2.2.3: more modules ----------
test('media rules, intro, rules, warn limit, levels and slow mode change the real settings', async () => {
  const r = await H['group.set']({ h: hOf(A), set: { mediaSticker: true, mediaVideo: true, introOn: true, introText: 'Tell us about you', rules: 'Be kind', warnLimit: 5, rank: true, slowmode: 10, autosticker: true, birthdays: true, captcha: true, captchaSeconds: 90, pdm: true, antitagLimit: 4 } }, env());
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  const g = store.getGroup(A);
  assert.strictEqual(g.antimedia.sticker, true); assert.strictEqual(g.antimedia.video, true); assert.ok(!g.antimedia.image);
  assert.strictEqual(g.intro.on, true); assert.strictEqual(g.intro.text, 'Tell us about you');
  assert.strictEqual(g.rules, 'Be kind'); assert.strictEqual(g.warnLimit, 5); assert.strictEqual(store.getLimit(A), 5);
  assert.strictEqual(g.rank, true); assert.strictEqual(g.slowmode, 10); assert.strictEqual(g.autosticker, true); assert.strictEqual(g.birthdays, true);
  assert.strictEqual(g.captcha, true); assert.strictEqual(g.captchaSeconds, 90); assert.strictEqual(g.pdm, true); assert.strictEqual(g.antitagLimit, 4);
  assert.strictEqual(r.data.values.mediaSticker, true); assert.strictEqual(r.data.values.mediaImage, false);
  assert.strictEqual(r.data.values.introText, 'Tell us about you'); assert.strictEqual(r.data.values.warnLimit, 5);
  await H['group.set']({ h: hOf(A), set: { rules: '', introText: '', mediaSticker: false, slowmode: 0 } }, env());
  const x = store.getGroup(A);
  assert.strictEqual(x.rules, null); assert.strictEqual(x.intro.text, null); assert.strictEqual(x.antimedia.sticker, false); assert.strictEqual(x.slowmode, 0);
});

test('values the commands would refuse are refused here too', async () => {
  const before = JSON.stringify(store.getGroup(B));
  for (const set of [{ slowmode: 1 }, { slowmode: 3601 }, { warnLimit: 0 }, { warnLimit: 21 }, { captchaSeconds: 29 }, { captchaSeconds: 3601 }, { antitagLimit: 1 }, { antitagLimit: 51 }, { introText: 'x'.repeat(901) }, { rules: 'x'.repeat(2001) }, { mediaImage: 'yes' }, { antibotMode: 'lock' }]) {
    assert.strictEqual((await H['group.set']({ h: hOf(B), set }, env())).ok, false, JSON.stringify(set));
  }
  assert.strictEqual(JSON.stringify(store.getGroup(B)), before);
});

test('kick modes of the new filters tell the owner too', async () => {
  sent.length = 0;
  await H['group.set']({ h: hOf(B), set: { antibotMode: 'kick', antitagMode: 'kick', antigmMode: 'warn' } }, env());
  assert.strictEqual(sent.length, 1);
  assert.ok(sent[0].includes('other bots: kick') && sent[0].includes('mass tagging: kick') && !sent[0].includes('group mentions'));
});

test('the manifest stays small and every module has fields (except the overview)', () => {
  assert.ok(JSON.stringify(dg.MANIFEST).length < 8000);
  assert.deepStrictEqual(dg.MANIFEST.modules.map((m) => m.id).sort(), ['activity', 'admins', 'automation', 'engagement', 'filters', 'media', 'members', 'overview', 'rules', 'spam', 'welcome']);
  for (const m of dg.MANIFEST.modules) if (m.id !== 'overview' && !m.feed) assert.ok(m.fields.length > 0);
  assert.ok(dg.MANIFEST.modules.length <= 12);
});

test('a long signed command (long rules text) is accepted by the bot', () => {
  const dashcmd = require('../core/dashcmd');
  const crypto = require('crypto');
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
  assert.strictEqual(dashcmd.pin(pub), 'ok');
  const p = JSON.stringify({ b: 'a'.repeat(16), s: Date.now(), i: 'x', t: 'group.set', a: { h: hOf(A), set: { rules: 'r'.repeat(2000) } }, x: Date.now() + 60000 });
  assert.ok(p.length > 2000);
  const v = dashcmd.verify({ p, s: crypto.sign(null, Buffer.from(p), privateKey).toString('base64') }, 'a'.repeat(16));
  assert.strictEqual(v.ok, true);
  dashcmd.forget();
});
