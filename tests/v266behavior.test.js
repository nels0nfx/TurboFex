require('./_setup');
require('./_unpack');
const test = require('node:test');
const assert = require('node:assert');
const baileys = require('../core/baileys');
const store = require('../whatsapp/store');
const handler = require('../whatsapp/handler');
const errortext = require('../core/errortext');
const access = require('../core/access');

baileys.setForTests({});
console.log = () => {};
console.error = () => {};

const OWNER = '27800000001@s.whatsapp.net';
const MEMBER = '27811111111@s.whatsapp.net';
const BOT = '27899999999@s.whatsapp.net';
const G = '120363000000000266@g.us';
const sent = [];
const sock = {
  user: { id: '27899999999:1@s.whatsapp.net', lid: '999888777:1@lid' },
  sendMessage: async (j, c) => { sent.push({ j, c }); return { key: { id: `K${sent.length}` } }; },
  groupMetadata: async (j) => ({ id: j, subject: 'G', participants: [{ id: OWNER, admin: 'admin' }, { id: BOT, admin: 'admin' }, { id: MEMBER }] }),
  groupFetchAllParticipating: async () => ({}), sendPresenceUpdate: async () => {}, presenceSubscribe: async () => {}, readMessages: async () => {}, updateProfileStatus: async () => {},
};
let n = 0;
const now = () => Math.floor(Date.now() / 1000);
const gm = (t, who) => ({ key: { remoteJid: G, participant: who, id: `G${++n}`, fromMe: false }, message: { conversation: t }, messageTimestamp: now() });
const dm = (t, who) => ({ key: { remoteJid: who, id: `D${++n}`, fromMe: false }, message: { conversation: t }, messageTimestamp: now() });
const say = async (m) => { sent.length = 0; await handler.handleMessage(sock, m); await handler.idle(); await new Promise((r) => setTimeout(r, 30)); return sent.filter((x) => x.c.text).map((x) => x.c.text); };
const P = () => store.effectivePrefix();

test('sanitize hides keys, tokens, paths and stack lines but keeps the reason', () => {
  const t = errortext.sanitize('Request to https://x.test/a?key=AIzaSyABCDEFGHIJKLMNOPQRSTUV failed with Bearer abcdefgh12345678 in /home/bot/app/core/x.js\n    at Object.run (/home/bot/app/core/x.js:10:5)');
  assert.ok(!/AIza|abcdefgh|\/home|at Object/.test(t), t);
  assert.match(t, /failed with/);
});

test('failure text: the owner gets code, reason and fix; a member gets the cause and a next step only', () => {
  const err = Object.assign(new Error('getaddrinfo ENOTFOUND api.example.com'), { code: 'ENOTFOUND' });
  const o = errortext.failure('weather', err, { isOwner: true, prefix: '.' });
  assert.match(o, /\*Error:\* `ENOTFOUND`/);
  assert.match(o, /\*Reason:\*/);
  assert.match(o, /\*Fix:\*/);
  const m = errortext.failure('weather', new TypeError('x is not a function at /app/a.js:1'), { isOwner: false, prefix: '.' });
  assert.ok(!/TypeError|\/app|\bat\b.*js/.test(m), m);
  assert.match(m, /\*Fix:\*/);
  assert.match(errortext.failure('dl', new Error('Request failed 429'), { isOwner: false }), /limiting requests/);
});

test('tiers and scopes come from one place', () => {
  assert.equal(access.tierOf({ ownerOnly: true }), 'owner');
  assert.equal(access.tierOf({ adminOnly: true }), 'group_admin');
  assert.equal(access.tierOf({}), 'user');
  assert.equal(access.scopeOf({ groupOnly: true }), 'group');
  assert.equal(access.scopeOf({ dmOnly: true }), 'dm');
  assert.equal(access.scopeOf({}), 'any');
  assert.equal(access.denial({ adminOnly: true }, { isOwner: false, isAdmin: false }), 'Group admins only.');
  assert.equal(access.denial({ ownerOnly: true }, { isOwner: false }), 'Bot owner only.');
  assert.equal(access.denial({ adminOnly: true }, { isOwner: false, isAdmin: true }), null);
  assert.equal(access.scopeDenial({ groupOnly: true }, { isGroup: false }), 'Groups only.');
  assert.equal(access.scopeDenial({ dmOnly: true }, { isGroup: true }), 'Private chat only.');
});

test('public bot: a member who uses an admin or owner command is told once, plainly; a private bot stays silent', async () => {
  store.setMode('public');
  const a = await say(gm(`${P()}kick @27822222222`, MEMBER));
  assert.deepEqual(a, ['Group admins only.']);
  assert.deepEqual(await say(gm(`${P()}kick @27822222222`, MEMBER)), [], 'not repeated within a minute');
  const b = await say(gm(`${P()}restart`, MEMBER));
  assert.deepEqual(b, ['Bot owner only.']);
  store.setMode('private');
  assert.deepEqual(await say(gm(`${P()}restart`, '27833333333@s.whatsapp.net')), [], 'private mode: no answer');
  store.setMode('public');
});

test('a group-only command in a private chat says so in three words', async () => {
  store.setMode('public');
  assert.deepEqual(await say(dm(`${P()}kick @27822222222`, OWNER)), ['Groups only.']);
});

test('the update and restart messages are short and promise nothing', () => {
  const fs = require('fs');
  const u = fs.readFileSync(require.resolve('../commands/update.js'), 'utf8');
  const r = fs.readFileSync(require.resolve('../commands/restart.js'), 'utf8');
  for (const src of [u, r]) assert.ok(!/I will message|as soon as the update|when I am back/i.test(src));
  assert.match(r, /Restarting\.\.\./);
});

test('the AI persona is brief, WhatsApp-formatted and makes no promises', () => {
  const src = require('fs').readFileSync(require.resolve('../core/ai.js'), 'utf8');
  const p = src.slice(src.indexOf('const PERSONA'), src.indexOf('const shorten'));
  assert.match(p, /general-purpose/);
  assert.match(p, /No greeting/);
  assert.match(p, /Never use markdown headings, tables or \[text\]\(link\) links/);
  assert.match(p, /message the person later/);
  assert.ok(!/friendly/.test(p) && !/real friend/.test(p));
});

test('the menu uses the small-capital font only in the classic style', async () => {
  const list = require('../commands/list');
  const out = [];
  store.setStyle('plain');
  await list.run({ reply: async (t) => { out.push(t); }, args: [], rest: '', prefix: '.', isOwner: true, isGroup: false, jid: OWNER, config: {}, commandList: [] }).catch(() => {});
  assert.ok(!/[ᴀ-ᴢ]/.test(out.join('')), 'plain: normal letters');
  store.setStyle('plain');
});
