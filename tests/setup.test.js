require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const setup = require('../core/setup');

const fresh = () => ({ sessionDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-session-')), number: '', ownerNumber: '', pairingNumber: '', pairMethod: '', legacyOwner: false, consoleLink: false });

// Linking only ever happens on the pairing site. Nothing is ever asked in the console (v2.8.0: console linking was removed).
test('no login yet -> nothing is asked, the bot waits for a session ID', async () => {
  const cfg = fresh();
  const res = await setup.ensure(cfg);
  assert.strictEqual(res.needsSession, true);
  assert.strictEqual(cfg.number, '');
  assert.strictEqual(cfg.pairMethod, '');
});
test('a bot that is already linked asks nothing, and learns its number from the login', async () => {
  const cfg = fresh();
  fs.writeFileSync(path.join(cfg.sessionDir, 'creds.json'), JSON.stringify({ registered: true, me: { id: '27831112222:5@s.whatsapp.net' } }));
  const res = await setup.ensure(cfg);
  assert.strictEqual(res.linked, true);
  assert.strictEqual(cfg.number, '27831112222');
  assert.strictEqual(cfg.ownerNumber, '27831112222');
});
test('an older setup with its own OWNER_NUMBER keeps that owner once a login exists', async () => {
  const cfg = { ...fresh(), legacyOwner: true, ownerNumber: '27800000001' };
  fs.writeFileSync(path.join(cfg.sessionDir, 'creds.json'), JSON.stringify({ registered: true, me: { id: '27821234567:5@s.whatsapp.net' } }));
  await setup.ensure(cfg);
  assert.strictEqual(cfg.ownerNumber, '27800000001');
  assert.strictEqual(cfg.number, '27821234567');
});
test('a login from the site decides the number and the owner, also when an older number was saved', () => {
  const cfg = { ...fresh(), number: '27800000009', ownerNumber: '27800000009', pairingNumber: '27800000009' };
  fs.writeFileSync(path.join(cfg.sessionDir, 'creds.json'), JSON.stringify({ registered: true, me: { id: '27831112222:5@s.whatsapp.net' } }));
  assert.strictEqual(setup.adoptLinkedNumber(cfg), true);
  assert.strictEqual(cfg.number, '27831112222');
  assert.strictEqual(cfg.ownerNumber, '27831112222');
  assert.strictEqual(JSON.parse(fs.readFileSync(setup.FILE, 'utf8')).number, '27831112222');
});
test('the instructions name the site and the SESSION_ID setting, and never ask for a number', () => {
  const t = setup.helpText({ pairSiteUrl: 'https://pair.example.com/', sessionIdFile: '/bot/session_id.txt' }, 'logged-out');
  assert.match(t, /https:\/\/pair\.example\.com(?!\/)/);
  assert.match(t, /SESSION_ID/);
  assert.match(t, /session_id\.txt/);
  assert.match(t, /RESTART/);
  assert.match(t, /logged this bot out/);
  assert.doesNotMatch(t, /Number:|Choose 1 or 2/);
});
test('there is no console-linking setting any more: CONSOLE_LINK and PAIR_METHOD do nothing', () => {
  const { execFileSync } = require('child_process');
  const read = (env) => JSON.parse(execFileSync(process.execPath, ['-e', "const c=require('./config');console.log(JSON.stringify({l:c.consoleLink,m:c.pairMethod}))"], { cwd: path.join(__dirname, '..'), env: { ...process.env, TURBOFEX_DATA: require('os').tmpdir(), ...env } }).toString());
  assert.deepStrictEqual(read({ PAIR_METHOD: 'code', CONSOLE_LINK: '1' }), { l: false, m: '' });
  assert.deepStrictEqual(read({ PAIR_METHOD: 'code', CONSOLE_LINK: '' }), { l: false, m: '' });
});
