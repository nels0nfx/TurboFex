// v2.9.7: the external database setting, and every command is classified for the daily tips.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const clouddb = require('../core/clouddb');

test('database links: a password with symbols works, placeholders and other text are explained', () => {
  const l = clouddb.parseUrl('postgresql://me.ref:p#w@rd?/1@db.example.com:5432/postgres');
  assert.strictEqual(l.kind, 'PostgreSQL');
  assert.strictEqual(l.password, 'p#w@rd?/1');
  assert.strictEqual(new URL(l.clean.replace(/^postgresql:/, 'http:')).hostname, 'db.example.com');
  assert.strictEqual(clouddb.parseUrl('mysql://a:b@h/x').kind, 'MySQL');
  assert.strictEqual(clouddb.parseUrl('mongodb+srv://a:b@h.mongodb.net/').kind, 'MongoDB');
  assert.throws(() => clouddb.parseUrl('postgresql://a:[YOUR-PASSWORD]@h/db'), /password/);
  assert.throws(() => clouddb.parseUrl('https://supabase.com/dashboard'), /not a database link/);
});

test('what went wrong is said plainly and never shows the link', () => {
  const said = clouddb.explain(Object.assign(new Error('getaddrinfo ENOTFOUND secret-host'), { code: 'ENOTFOUND' }));
  assert.match(said, /not found/);
  assert.ok(!said.includes('secret-host'));
});

test('a saved copy can never write outside the bot folders', () => {
  for (const bad of ['../x', 'data/../../x', 'session/..', '/etc/passwd', 'data//x', 'core/boot.js']) assert.strictEqual(clouddb.target(bad), null, bad);
  assert.ok(clouddb.target('data/plugins/a/index.js'));
});

// A new command must be put in one of the two lists, so a feature that has to be switched on is never forgotten by the tips.
// Has a switch or a setting: add it to CATALOG in whatsapp/tips.js. Otherwise: add its name to tests/tips-not-needed.txt.
test('every command is either in the daily tips or marked as not needing one', () => {
  const tips = require('../whatsapp/tips');
  const listed = new Set(tips.CATALOG.map((e) => e[0]));
  const skipped = new Set(fs.readFileSync(path.join(__dirname, 'tips-not-needed.txt'), 'utf8').split(/\s+/).filter(Boolean));
  const names = [];
  for (const f of fs.readdirSync(path.join(__dirname, '../commands'))) {
    if (f.endsWith('.js')) for (const c of [].concat(require(`../commands/${f}`))) if (c && c.name) names.push(c.name);
  }
  const missing = names.filter((n) => !listed.has(n) && !skipped.has(n));
  assert.deepStrictEqual(missing, [], 'new command(s): add to CATALOG in whatsapp/tips.js, or to tests/tips-not-needed.txt');
  assert.deepStrictEqual([...skipped].filter((n) => listed.has(n)), []);
});
