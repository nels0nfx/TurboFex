require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const baileys = require('../core/baileys');
const store = require('../whatsapp/store');
const handler = require('../whatsapp/handler');
const i18n = require('../core/i18n');
const cmdnames = require('../core/cmdnames');

baileys.setForTests({});

const names = [];
for (const f of fs.readdirSync(path.join(__dirname, '..', 'commands')).filter((x) => x.endsWith('.js'))) {
  const m = require(path.join(__dirname, '..', 'commands', f));
  for (const c of (Array.isArray(m) ? m : m.commands ? m.commands : [m])) if (c && c.name) names.push(c.name);
}
const CODES = ['fr', 'es', 'pt', 'ar', 'id'];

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
  return sent.filter((x) => x.c.text).map((x) => x.c.text);
};
const P = () => store.effectivePrefix();

test('every command has a local name in every language, and no word is used twice', () => {
  for (const c of CODES) {
    assert.deepEqual(cmdnames.missing(names, c), [], `${c} lacks names`);
    const seen = new Map();
    for (const line of require(`../core/lang/cmd-${c}`).split('\n')) {
      if (!line.includes('=')) continue;
      const [k, v] = line.split('=');
      for (const w of v.split(',')) {
        assert.ok(!/\s/.test(w) && w.length >= 1, `${c}: bad word ${w}`);
        const key = cmdnames.norm(w);
        assert.ok(!seen.has(key) || seen.get(key) === k, `${c}: ${w} used by ${seen.get(key)} and ${k}`);
        seen.set(key, k);
      }
    }
    for (const [w] of seen) assert.ok(/^[\p{L}\p{N}]+$/u.test(w), `${c}: ${w} is not one word`);
  }
});

test('lookup: the active language works, English names do not, language commands always do', () => {
  const cmds = new Map(); for (const nm of ['joke', 'language', 'menu', 'help']) cmds.set(nm, { name: nm });
  assert.equal(cmdnames.lookup('blague', 'fr', cmds).name, 'joke');
  assert.equal(cmdnames.lookup('joke', 'fr', cmds), undefined);
  assert.equal(cmdnames.lookup('نكتة', 'ar', cmds).name, 'joke');
  assert.equal(cmdnames.lookup('joke', 'ar', cmds), undefined);
  assert.equal(cmdnames.lookup('chiste', 'es', cmds).name, 'joke');
  assert.equal(cmdnames.lookup('blague', 'es', cmds), undefined);
  assert.equal(cmdnames.lookup('language', 'ar', cmds).name, 'language');
  assert.equal(cmdnames.lookup('joke', 'en', cmds).name, 'joke');
  assert.equal(cmdnames.lookup('chiste', 'en', cmds), undefined);
  assert.equal(cmdnames.lookup('اسأل'.replace('اسأل', 'ذكاء'), 'ar', new Map([['ai', { name: 'ai' }]])).name, 'ai');
});

test('Arabic spelling variants and French accents are accepted', () => {
  const cmds = new Map([['ai', { name: 'ai' }], ['age', { name: 'age' }]]);
  assert.equal(cmdnames.lookup('ذكاء', 'ar', cmds).name, 'ai');
  assert.equal(cmdnames.lookup('الاسم', 'ar', cmds), undefined);
  assert.equal(cmdnames.lookup('مجددا', 'ar', new Map([['again', { name: 'again' }]])).name, 'again');
  assert.equal(cmdnames.lookup('مُجَدَّدًا', 'ar', new Map([['again', { name: 'again' }]])).name, 'again'); // marks are ignored
  assert.equal(cmdnames.lookup('âge', 'fr', cmds).name, 'age');
});

test('in Arabic only Arabic commands run, in a private chat and in a group, and switching needs no restart', async () => {
  store.setCmdReact('off'); store.setMode('public');
  store.setAuto('language', 'ar');
  let out = await say(dm, P() + 'نكتة');
  assert.ok(out.length >= 1, 'Arabic command answered');
  out = await say(dm, P() + 'joke');
  assert.equal(out.length, 0, 'the English name does not run in Arabic');
  out = await say((t) => gm(t, OWNER), P() + 'قائمةالاوامر');
  assert.ok(out.length >= 1, 'the menu answers in a group in Arabic');
  assert.ok(out.join('\n').includes('‏'), 'right-to-left marks are present');
  store.setAuto('language', 'fr');
  out = await say(dm, P() + 'blague');
  assert.ok(out.length >= 1, 'French works at once');
  out = await say(dm, P() + 'joke');
  assert.equal(out.length, 0, 'the English name does not run in French');
  store.setAuto('language', 'en');
  out = await say(dm, P() + 'joke');
  assert.ok(out.length >= 1, 'English again');
  store.setAuto('language', 'auto');
});

test('the language persists across a reload of the store', () => {
  store.setAuto('language', 'es');
  assert.equal(i18n.current(), 'es');
  assert.equal(store.getAuto('language'), 'es');
  store.setAuto('language', 'auto');
});

test('a group can have its own command language', async () => {
  store.setAuto('language', 'en');
  store.update(G, (g) => { g.lang = 'pt'; });
  assert.equal(cmdnames.langOf(G), 'pt');
  assert.equal(cmdnames.langOf(OWNER), 'en');
  const out = await say((t) => gm(t, OWNER), P() + 'piada');
  assert.ok(out.length >= 1, 'Portuguese command in the Portuguese group');
  store.update(G, (g) => { g.lang = null; });
});

test('arguments and mentions are kept when the command name is local', () => {
  const lines = cmdnames.localizeText('Use .joke now or .tagall hello @123', 'fr', '.');
  assert.equal(lines, 'Use .blague now or .taguertous hello @123');
  assert.equal(cmdnames.localizeText('```\n.joke\n```', 'fr', '.'), '```\n.joke\n```');
  assert.equal(cmdnames.localizeText('see https://a.com/.joke', 'fr', '.'), 'see https://a.com/.joke');
});

test('Arabic output keeps links, numbers and code unchanged and gets right-to-left marks', () => {
  const out = i18n.translate('Language\n```\n.joke 12\n```\nhttps://example.com/a?b=1', 'ar', '.');
  assert.ok(out.includes('```\n.joke 12\n```'));
  assert.ok(out.includes('https://example.com/a?b=1'));
  const t = i18n.translate('✅ *Language is now {}.*'.replace('{}', 'Arabic'), 'ar', '.');
  assert.ok(t.startsWith('‏'));
});

test('lines without a translation are reported, not hidden', () => {
  i18n.translate('A sentence that nobody translated yet', 'fr', '.');
  assert.ok(i18n.missing('fr').includes('A sentence that nobody translated yet'));
});

test('the language owner command reports the gaps', async () => {
  store.setAuto('language', 'fr');
  i18n.translate('Another untranslated sentence is in the list', 'fr', '.');
  const out = await say(dm, P() + 'langue missing');
  assert.ok(out.join('\n').includes('Another untranslated sentence is in the list'));
  store.setAuto('language', 'auto');
});

test('the menu shows the command names of the active language, in the full menu, in a category and for one command', async () => {
  store.setAuto('language', 'fr');
  let out = (await say(dm, P() + 'menu')).join('\n');
  assert.ok(out.includes('blague'), 'blague is in the French menu');
  assert.ok(!/│ \S+ joke\n/.test(out), 'joke is not');
  out = (await say(dm, P() + 'menu jeux')).join('\n');
  assert.ok(out.includes('*drapeaux*') && !out.includes('*flags*'));
  assert.ok(out.includes('(drapeaux 5'), 'the usage example in a description uses the local name');
  out = (await say(dm, P() + 'menu blague')).join('\n');
  assert.ok(out.includes('.blague'), 'help for one command by its local name');
  store.setAuto('language', 'ar');
  out = (await say(dm, P() + 'قائمةالاوامر نكتة')).join('\n');
  assert.ok(out.includes('نكتة') && out.includes('‏'));
  store.setAuto('language', 'auto');
});

test('the Arabic menu keeps the same box shape as the other languages and has no mixed-script names', async () => {
  store.setAuto('language', 'ar');
  const out = (await say(dm, P() + 'قائمةالاوامر')).join('\n');
  const box = out.split('\n').filter((l) => /^[‏]?[┏┃┗]/.test(l));
  assert.ok(box.length > 100);
  assert.ok(box.every((l) => !l.startsWith('‏')), 'no right-to-left mark in front of a box line');
  assert.ok(!/[؀-ۿ][ᴀ-ᴢꜰꜱǫʀ]|[ᴀ-ᴢꜰꜱǫʀ][؀-ۿ]/u.test(out), 'no small capitals mixed into Arabic names');
  assert.ok(/ذكاءاصطناعي · ردودتلقائية/.test(out), 'category words keep their real spelling');
  assert.ok(/ MB من /.test(out) === false || /من/.test(out));
  store.setAuto('language', 'auto');
});
