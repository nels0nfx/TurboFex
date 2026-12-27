'use strict';
// core/dashcmd.js: runs the commands the dashboard sends (v2.2.0+). Used by core/dashlink.js.
// A command is only run when ALL of these are true: the site's public key was saved earlier from this bot's own authenticated connection, the
// signature is valid, the command is for THIS bot, it has not expired, it is newer than the last one that ran (so it can never be replayed),
// it is one of the few known commands, and remote control is not switched off here. Nothing else can be asked of the bot: no shell, no files,
// no chat text, no keys. Each change is told to the owner in WhatsApp, with the way to switch remote control off.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA } = require('./paths');

const SITE_FILE = () => path.join(DATA, 'dash-site.json');      // { pub, seq }: the site's public key and the number of the last command that ran
const REMOTE_FILE = () => path.join(DATA, 'dash-remote.json');  // { on: false } when the owner switched remote control off
const SPKI = Buffer.from('302a300506032b6570032100', 'hex');
const LANGS = ['en', 'fr', 'es', 'pt', 'ar', 'id'];

function readJson(file) { try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return v && typeof v === 'object' ? v : {}; } catch (err) { return {}; } }
function writeJson(file, v) { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(file, JSON.stringify(v)); return true; } catch (err) { return false; } }

// the first public key seen on the bot's own authenticated connection is kept; a different one later is refused
function pin(pub) {
  if (typeof pub !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(pub)) return 'bad';
  const s = readJson(SITE_FILE());
  if (!s.pub) { writeJson(SITE_FILE(), { pub, seq: Number(s.seq) || 0 }); return 'ok'; }
  return s.pub === pub ? 'ok' : 'changed';
}
const remoteOn = () => readJson(REMOTE_FILE()).on !== false;
const setRemote = (on) => writeJson(REMOTE_FILE(), { on: !!on });
function forget() { try { require('./dashgroups').forget(); require('../whatsapp/modlog').forget(); require('./dashadmins').forget(); } catch (err) { /* ok */ } for (const f of [SITE_FILE(), REMOTE_FILE()]) { try { fs.rmSync(f, { force: true }); } catch (err) { /* ok */ } } }

// checks one command { p, s }: returns { ok: true, cmd } or { ok: false, why }
function verify(c, botId, offset = 0, now = Date.now()) {
  const site = readJson(SITE_FILE());
  if (!site.pub) return { ok: false, why: 'nokey' };
  if (!c || typeof c.p !== 'string' || typeof c.s !== 'string' || c.p.length > 8000) return { ok: false, why: 'bad' };
  let good = false;
  try { good = crypto.verify(null, Buffer.from(c.p), crypto.createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(site.pub, 'base64')]), format: 'der', type: 'spki' }), Buffer.from(c.s, 'base64')); } catch (err) { good = false; }
  if (!good) return { ok: false, why: 'signature' };
  let p; try { p = JSON.parse(c.p); } catch (err) { return { ok: false, why: 'bad' }; }
  if (!p || p.b !== botId || typeof p.i !== 'string' || typeof p.t !== 'string' || !Number.isSafeInteger(p.s) || !Number.isFinite(p.x)) return { ok: false, why: 'bad' };
  const left = p.x - (now + offset);
  if (left <= 0 || left > 10 * 60 * 1000) return { ok: false, why: 'expired' };
  if (p.s <= (Number(site.seq) || 0)) return { ok: false, why: 'old' };
  writeJson(SITE_FILE(), { pub: site.pub, seq: p.s });   // written BEFORE it runs, so even a crash cannot let it run twice
  return { ok: true, cmd: { id: p.i, type: p.t, args: p.a && typeof p.a === 'object' ? p.a : {}, seq: p.s } };
}

// ---------- what the bot tells its owner ----------
async function tell(env, text) {
  try {
    if (!env.sock) return false;
    const i18n = require('./i18n');
    await env.sock.sendMessage(require('../whatsapp/owner').ownerChat(env.sock), { text: i18n.translate(text) });
    return true;
  } catch (err) { return false; }
}
const prefixOf = () => { try { return require('../whatsapp/store').effectivePrefix(); } catch (err) { return '.'; } };
const stop = (p) => `▸ Not you? Send \`${p}dashboard off\` now.`;

// ---------- the commands ----------
function snapshot() {
  const store = require('../whatsapp/store'), i18n = require('./i18n');
  let lang = 'auto'; try { lang = i18n.chosen() || 'auto'; } catch (err) { /* ok */ }
  return { mode: store.getMode(), prefix: store.effectivePrefix(), lang, autoupdate: store.getAutoUpdate(), anticall: store.getAnticall(), linkpreview: store.getLinkPreview() };
}
const HANDLERS = {
  async status() {
    const s = snapshot();
    return { ok: true, data: { v: require('../package.json').version, up: Math.round(process.uptime()), mode: s.mode, plat: process.platform, node: process.version, mem: Math.round(process.memoryUsage().rss / 1048576), lang: s.lang, autoupdate: s.autoupdate } };
  },
  async restart(a, env) {
    const bootnote = require('./bootnote');
    let chat = null; try { if (env.sock) chat = require('../whatsapp/owner').ownerChat(env.sock); } catch (err) { /* ok */ }
    if (chat) bootnote.write({ type: 'restart', chat });
    await env.post({ ok: true, data: {} });   // the answer goes out first: the bot is about to stop
    await tell(env, ['🔐 *Dashboard: restart*', '▸ Your dashboard asked the bot to restart.', stop(prefixOf())].join('\n'));
    require('./restart').restartBot();
    return null;
  },
  async update(a, env) {
    const up = require('./updater');
    let info;
    try { info = await up.getLatest(); } catch (err) { return { ok: false, error: 'The bot could not reach the update server.' }; }
    if (!info.ok) return { ok: false, error: String(up.reasonText(info.reason) || 'Could not check for updates.').replace(/[*_`]/g, '').slice(0, 100) };
    const base = { current: String(info.current || ''), latest: String(info.latest || info.current || '') };
    if (!info.available) return { ok: true, data: { state: 'uptodate', ...base } };
    if (a.apply !== true) return { ok: true, data: { state: 'available', ...base } };
    let result;
    try { result = await up.applyUpdate(info); } catch (err) { return { ok: false, error: 'The update did not install. The bot is unchanged.' }; }
    try { if (env.sock) require('./bootnote').write({ type: 'update', chat: require('../whatsapp/owner').ownerChat(env.sock), from: info.current, to: result.version, notes: up.notesFor(info) }); } catch (err) { /* ok */ }
    await env.post({ ok: true, data: { state: 'installing', ...base } });
    await tell(env, ['🔐 *Dashboard: update*', `▸ Your dashboard is installing version ${base.latest}.`, stop(prefixOf())].join('\n'));
    require('./restart').restartBot();
    return null;
  },
  async settings(a, env) {
    const store = require('../whatsapp/store'), i18n = require('./i18n');
    const keys = Object.keys(a || {});
    if (!keys.length || keys.length > 6) return { ok: false, error: 'No settings to change.' };
    for (const k of keys) {
      const v = a[k];
      const good = (k === 'mode' && (v === 'public' || v === 'private')) || (k === 'prefix' && typeof v === 'string' && /^[^\sA-Za-z0-9]{1,3}$/.test(v)) || (k === 'lang' && (v === 'auto' || LANGS.includes(v)))
        || ((k === 'autoupdate' || k === 'linkpreview') && typeof v === 'boolean') || (k === 'anticall' && ['off', 'reject', 'block'].includes(v));
      if (!good) return { ok: false, error: 'One of the values is not allowed. Nothing was changed.' };
    }
    for (const k of keys) {
      const v = a[k];
      if (k === 'mode') store.setMode(v);
      else if (k === 'prefix') store.setPrefix(v);
      else if (k === 'lang') store.setAuto('language', v === 'auto' ? 'auto' : i18n.parse(v) || 'en');
      else if (k === 'autoupdate') store.setAutoUpdate(v);
      else if (k === 'anticall') store.setAnticall(v);
      else if (k === 'linkpreview') store.setLinkPreview(v);
    }
    const names = { mode: 'who can use the bot', prefix: 'command symbol', lang: 'language', autoupdate: 'automatic updates', anticall: 'calls', linkpreview: 'link previews' };
    const changed = keys.map((k) => names[k]).join(', ');
    await tell(env, ['🔐 *Dashboard: settings changed*', `▸ *Changed:* ${changed}`, stop(prefixOf())].join('\n'));
    return { ok: true, data: { applied: keys } };
  },
  ...require('./dashgroups').HANDLERS,
  ...require('./dashowner').HANDLERS,
  ...require('./dashadmin').HANDLERS,
  ...require('./dashbackup').HANDLERS,
  ...require('./dashplugins').HANDLERS,
  ...require('./dashadmins').HANDLERS,
  async 'db.save'() {
    const cloud = require('./clouddb');
    const s = cloud.status();
    if (!s.configured) return { ok: false, error: 'No database has been added to this bot yet.' };
    if (!s.on) return { ok: false, error: 'Saving is off. Fix the database problem, then restart the bot.' };
    let timer;
    const slow = new Promise((r) => { timer = setTimeout(() => r('slow'), 45000); });
    const done = await Promise.race([cloud.save(), slow]);
    clearTimeout(timer);
    if (done === 'slow') return { ok: false, error: 'Still saving. Look at the database card again in a minute.' };
    const after = cloud.status();
    return after.problem ? { ok: false, error: after.problem } : { ok: true, data: {} };
  },
  async 'signin.code'(a, env) {
    if (!/^\d{6}$/.test(String(a.code || ''))) return { ok: false, error: 'Bad code.' };
    if (a.to !== undefined) {   // the code is for an invited group admin: only to a number the owner invited
      const to = String(a.to).replace(/\D/g, ''), x = require('./dashadmins').list().find((y) => y.number === to);
      if (!x || !env.sock) return { ok: false, error: 'That number is not a group admin.' };
      try { await env.sock.sendMessage(`${to}@s.whatsapp.net`, { text: require('./i18n').translate(['🔐 *Your sign-in code*', `▸ *Code:* ${a.code}`, '▸ _Valid for 10 min. Not you? Ignore this message._'].join('\n')) }); } catch (err) { return { ok: false, error: 'The bot could not message that number.' }; }
      return { ok: true, data: {} };
    }
    const sent = await tell(env, ['🔐 *Your sign-in code*', `▸ *Code:* ${a.code}`, '▸ _Valid for 10 min. Not you? Ignore this message._'].join('\n'));
    return sent ? { ok: true, data: {} } : { ok: false, error: 'The bot could not message its owner.' };
  },
};

// verifies and runs one command, then reports how it ended. env: { botId, offset, sock, post(result) }
async function execute(c, env) {
  const v = verify(c, env.botId, env.offset);
  if (!v.ok) return { ran: false, why: v.why };
  const { id, type, args } = v.cmd;
  const send = (r) => env.post({ id, ...r });
  const handler = HANDLERS[type];
  if (!handler) { await send({ ok: false, error: 'This bot does not know that action.' }); return { ran: false, why: 'unknown' }; }
  if (type !== 'signin.code' && !remoteOn()) { await send({ ok: false, error: 'Remote control is switched off on the bot.' }); return { ran: false, why: 'off' }; }
  let out;
  try { out = await handler(args, { ...env, post: (r) => send(r), tell: (t) => tell(env, t) }); } catch (err) { out = { ok: false, error: 'The bot could not do that.' }; }
  if (out) await send(out);
  require('./dashlog').add(type, !(out && out.ok === false));
  return { ran: true, type };
}

module.exports = { pin, verify, execute, remoteOn, setRemote, forget, SITE_FILE, REMOTE_FILE, HANDLERS };
