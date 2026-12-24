// v2.9.2: the new plugin abilities, run through the real sandbox, and the limits that protect the owner.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const { PluginHost } = require('../core/plugins/host');
const { PERMISSIONS, API_VERSION } = require('../core/plugins/manifest');

const NEW = ['group.moderate', 'events.reactions', 'ai.use', 'bot.commands'];
let engine = true;
try { require.resolve('quickjs-emscripten'); } catch (e) { engine = false; }
const skip = engine ? false : 'the plugin engine is not installed here';

async function run(code, { permissions = PERMISSIONS, grants, env = {}, extra = {}, ctx = {} } = {}) {
  const log = [];
  const host = new PluginHost({
    id: 'demo', manifest: { permissions }, grants: grants || permissions, limits: {},
    source: `tfx.command('go', async function (c) { ${code} });`,
    env: { storage: new Map(), log: (t) => log.push(t), ...env },
  });
  let error = null;
  try { await host.call('command', 'go', { args: [], chat: { id: 'c1', isGroup: true }, sender: null, ...ctx }, extra); } catch (e) { error = e.code || e.message; }
  host.stop();
  return { log, error, broker: host.broker };
}
const poster = () => { const posts = []; return { posts, post: async (c) => { posts.push(c); return { id: 'K' + posts.length }; } }; };

test('the new permissions are known', () => {
  for (const p of NEW) assert.ok(PERMISSIONS.includes(p), p);
  assert.strictEqual(API_VERSION, 1, 'old plugins keep working');
});

test('send, edit and remove its own message; other ids are refused', { skip }, async () => {
  const p = poster();
  const r = await run(`var id = await c.send('one'); await c.edit(id, 'two'); await c.unsend(id);
    try { await c.edit(id, 'x'); } catch (e) { tfx.log(String(e)); } try { await c.edit('m99', 'x'); } catch (e) { tfx.log(String(e)); }`, { extra: p });
  assert.strictEqual(r.error, null);
  assert.deepStrictEqual(p.posts.map((x) => (x.delete ? 'delete' : x.edit ? 'edit ' + x.text : x.text)), ['one', 'edit two', 'delete']);
  assert.deepStrictEqual(r.log, ['not_allowed', 'not_allowed']);
});

test('location and contact', { skip }, async () => {
  const p = poster();
  const r = await run(`await c.location(6.5, 3.4, 'Lagos'); await c.contact('Ada', '+234 801 234 5678');
    try { await c.location(200, 0); } catch (e) { tfx.log(String(e)); }`, { extra: p });
  assert.strictEqual(r.error, null);
  assert.strictEqual(p.posts[0].location.degreesLatitude, 6.5);
  assert.match(p.posts[1].contacts.contacts[0].vcard, /waid=2348012345678/);
  assert.deepStrictEqual(r.log, ['bad_args']);
});

test('AI, text sticker, video and running a bot command', { skip }, async () => {
  const media = []; const runs = [];
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(3 * 1024 * 1024)]).toString('base64');
  const r = await run(`tfx.log(await tfx.ai.ask('hi')); var s = await tfx.media.textSticker('yo'); tfx.log(s.slice(0, 4));
    await tfx.media.send({ kind: 'video', data: 'AAAAGGZ0eXBpc29t' + 'A'.repeat(${mp4.length - 16}) }); await tfx.bot.run('joke', 'a b');`,
  { env: { ai: async () => 'hello', textSticker: async () => Buffer.from('RIFF0000WEBP') }, extra: { sendMedia: async (m) => media.push(m), run: async (n, a) => runs.push([n, a]) } });
  assert.strictEqual(r.error, null);
  assert.deepStrictEqual(r.log, ['hello', 'UklG']);
  assert.strictEqual(media[0].mimetype, 'video/mp4');
  assert.deepStrictEqual(runs, [['joke', 'a b']]);
});

test('slow work done by the bot does not count against the plugin\'s 5 seconds', { skip }, async () => {
  const r = await run(`tfx.log(await tfx.ai.ask('hi'));`, { env: { ai: () => new Promise((res) => setTimeout(() => res('late'), 6000)) } });
  assert.strictEqual(r.error, null);
  assert.deepStrictEqual(r.log, ['late']);
});

test('every new ability needs its permission', { skip }, async () => {
  for (const call of ["tfx.ai.ask('x')", "tfx.bot.run('joke')", 'tfx.bot.commands()', 'c.deleteMessage()', "c.send('x')", "tfx.media.textSticker('x')"]) {
    const r = await run(`try { await ${call}; tfx.log('allowed'); } catch (e) { tfx.log(String(e)); }`, { permissions: ['storage'] });
    assert.deepStrictEqual(r.log, ['not_declared'], call);
  }
});

test('a plugin can only run member commands, with no owner or admin rights', async () => {
  const plugins = require('../core/plugins');
  const commands = new Map(); const list = [];
  const seen = [];
  for (const c of [{ name: 'joke', run: async (c2) => seen.push(c2) }, { name: 'broadcast', ownerOnly: true, run: async () => seen.push('BAD') },
    { name: 'kick', adminOnly: true, run: async () => seen.push('BAD') }, { name: 'update', realOwnerOnly: true, run: async () => seen.push('BAD') },
    { name: 'other', pluginId: 'x', run: async () => seen.push('BAD') },
    { name: 'note', run: async () => seen.push('BAD') }, { name: 'afk', run: async () => seen.push('BAD') }]) { commands.set(c.name, c); list.push(c); }
  plugins.attach(commands, list);
  const ctx = { jid: 'me@s.whatsapp.net', isGroup: false, isOwner: true, isRealOwner: true, isAdmin: true, msg: { key: {} }, reply: async () => {} };
  for (const name of ['broadcast', 'kick', 'update', 'other', 'nothing', 'note', 'afk']) await assert.rejects(plugins._internals.runBotCommand('demo', ctx, name, ''), /cannot be run/, name);
  await plugins._internals.runBotCommand('demo', ctx, 'joke', 'one two');
  for (let i = 0; i < 50 && !seen.length; i += 1) await new Promise((res) => setTimeout(res, 20));
  assert.strictEqual(seen.length, 1);
  assert.deepStrictEqual([seen[0].isOwner, seen[0].isRealOwner, seen[0].isAdmin, seen[0].args], [false, false, false, ['one', 'two']]);
});

test('private mode and maintenance are respected for people who are not the owner', async () => {
  const plugins = require('../core/plugins'); const store = require('../whatsapp/store');
  const cmd = { name: 'joke', run: async () => {} }; plugins.attach(new Map([['joke', cmd]]), [cmd]);
  const ctx = { jid: 'a@s.whatsapp.net', isGroup: false, isOwner: false, msg: { key: {} }, reply: async () => {} };
  const mode = store.getMode();
  store.setMode('private');
  await assert.rejects(plugins._internals.runBotCommand('demo', ctx, 'joke', ''), /not open/);
  store.setMode(mode);
});

test('deleting a message never touches admins, the owner or the bot', async () => {
  const plugins = require('../core/plugins');
  const sent = [];
  const sock = { user: { id: '111@s.whatsapp.net' }, sendMessage: async (j, c) => sent.push(c),
    groupMetadata: async () => ({ id: 'g@g.us', participants: [{ id: '111@s.whatsapp.net', admin: 'admin' }, { id: '222@s.whatsapp.net', admin: 'admin' }, { id: '333@s.whatsapp.net' }] }) };
  const remove = (participant, fromMe) => plugins._internals.makeRemove('demo', sock, 'g@g.us', { remoteJid: 'g@g.us', id: 'x', participant, fromMe })();
  await assert.rejects(remove('222@s.whatsapp.net'), /protected/);
  await assert.rejects(remove('999@s.whatsapp.net'), /protected/, 'somebody not in the member list');
  await assert.rejects(remove('111@s.whatsapp.net', true), /protected/);
  await remove('333@s.whatsapp.net');
  assert.strictEqual(sent.length, 1);
});

test('every command a plugin may run exists and is not an owner command; personal and lasting ones are not listed', () => {
  const fs = require('node:fs'); const path = require('node:path'); const { isRestricted } = require('../core/access');
  const all = new Map();
  for (const f of fs.readdirSync(path.join(__dirname, '../commands'))) { if (!f.endsWith('.js')) continue; for (const c of [].concat(require('../commands/' + f))) if (c && c.name) all.set(c.name, c); }
  const list = require('../core/plugins/runnable');
  for (const n of list) { assert.ok(all.has(n), n + ' exists'); assert.ok(!isRestricted(all.get(n)), n + ' is for members'); }
  for (const n of ['note', 'todo', 'summary', 'budget', 'delbudget', 'expense', 'income', 'afk', 'schedule', 'unschedule', 'filter', 'stop', 'remind', 'unremind', 'votekick', 'feedback', 'ai', 'summarize', 'grammar']) assert.ok(!list.has(n), n);
});

test('calls the bot refuses do not buy a plugin more time', { skip }, async () => {
  const host = new PluginHost({ id: 'demo', manifest: { permissions: PERMISSIONS }, grants: PERMISSIONS, limits: { wallMs: 1000 }, env: { storage: new Map(), log() {} },
    source: "tfx.command('go', async function () { var end = Date.now() + 6000; while (Date.now() < end) { try { await tfx.media.textSticker(''); } catch (e) {} } });" });
  const t = Date.now(); let code = '';
  try { await host.call('command', 'go', { args: [], chat: { id: 'c' }, sender: null }, {}); } catch (e) { code = e.code; }
  host.stop();
  assert.ok(['timeout', 'cpu_limit'].includes(code), code);
  assert.ok(Date.now() - t < 5000);
});
