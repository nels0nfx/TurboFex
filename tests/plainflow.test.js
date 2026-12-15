require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const baileys = require('../core/baileys');
const store = require('../whatsapp/store');
const handler = require('../whatsapp/handler');
const songmatch = require('../core/songmatch');

baileys.setForTests({});
console.log = () => {};
console.error = () => {};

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


const full = async (mk, t) => { sent.length = 0; await handler.handleMessage(sock, mk(t)); await handler.idle(); await new Promise((r) => setTimeout(r, 30)); return sent.filter((x) => x.c.text).map((x) => x.c.text).join('\n---\n'); };

test('v2.3.8: a command reply through the handler is plain, and "style classic" brings the old look back', async () => {
  store.setCmdReact('off');
  store.setStyle('plain');
  const plainOut = await full(dm, `${P()}style`);
  assert.match(plainOut, /Message style/);
  assert.ok(!/▸/.test(plainOut), 'no bullet');
  assert.ok(!/^\s*\p{Extended_Pictographic}/mu.test(plainOut), 'no emoji in front of a line');
  const premium = await full(dm, `${P()}style premium`);
  assert.match(premium, /premium/);
  assert.strictEqual(store.getStyle(), 'premium');
  const set = await full(dm, `${P()}style classic`);
  assert.match(set, /classic/);
  assert.strictEqual(store.getStyle(), 'classic');
  const back = await full(dm, `${P()}style plain`);
  assert.match(back, /plain/);
  assert.strictEqual(store.getStyle(), 'plain');
});

test('v2.3.8: the bot\'s system replies are plain too (a usage hint, an error)', async () => {
  store.setStyle('plain');
  const out = await full(dm, `${P()}grouplang`); // used outside a group: a bot message
  assert.ok(out.length > 0);
  assert.ok(!/▸/.test(out));
  assert.ok(!/^\s*(⚠️|❌|✅)/m.test(out), out);
});


test('v2.6.4: plain, premium and classic are selectable; plain is the fallback default', () => {
  const style = require('../whatsapp/plain');
  store.setStyle('plain');
  assert.strictEqual(store.getStyle(), 'plain');
  assert.strictEqual(style.out('🎵 *Song title*\n▸ *Artist:* Nelson'), '*Song title*\n*Artist:* Nelson');
  store.setStyle('premium');
  assert.strictEqual(store.getStyle(), 'premium');
  const premium = style.out('🎵 *Download complete*\n*File name:* Video.mp4\nUse `.dl`\n```\n*Keep this exact*\n```');
  assert.match(premium, /ᴅᴏᴡɴʟᴏᴀᴅ ᴄᴏᴍᴘʟᴇᴛᴇ/);
  assert.match(premium, /ꜰɪʟᴇ ɴᴀᴍᴇ/);
  assert.match(premium, /```\n\*Keep this exact\*\n```/);
  assert.match(premium, /Use `\.dl`/);
  store.setStyle('classic');
  assert.strictEqual(style.out('🎵 *Song title*\n▸ *Artist:* Nelson'), '🎵 *Song title*\n▸ *Artist:* Nelson');
  store.setStyle('unknown');
  assert.strictEqual(store.getStyle(), 'plain');
});

test('v2.6.4: AI and generated text are protected from automatic full-response rewriting', () => {
  const fmt = require('../whatsapp/format');
  assert.strictEqual(fmt.mode({ name: 'ai' }), 'system');
  assert.strictEqual(fmt.mode({ name: 'summarize' }), 'system');
  assert.strictEqual(fmt.mode({ name: 'grammar' }), 'system');
  assert.strictEqual(fmt.isSystem('You can solve this by checking the settings.'), false);
  assert.strictEqual(fmt.isSystem('I recommend trying again later.'), false);
  assert.strictEqual(fmt.isSystem('Please note that the result may vary.'), false);
  assert.strictEqual(fmt.isSystem('No, that is not correct.'), false);
  assert.strictEqual(fmt.format('You can solve this by checking the settings.', () => false, '.', 'system'), 'You can solve this by checking the settings.');
});
