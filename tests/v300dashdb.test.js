'use strict';
// 3.0.0: the dashboard is told how the database is doing, and can ask for a save. The link never leaves the bot.
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const clouddb = require('../core/clouddb');
const dashcmd = require('../core/dashcmd');

const LINK = 'postgresql://someone:very-secret-word@db.example.com:5432/postgres';
function withLink(value, fn) {
  const before = process.env.DATABASE_URL;
  if (value) process.env.DATABASE_URL = value; else delete process.env.DATABASE_URL;
  return Promise.resolve().then(fn).finally(() => { if (before === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = before; });
}

test('no database: the report says only that', () => withLink('', () => {
  assert.deepStrictEqual(clouddb.report(), { set: false });
}));

test('the report names the kind and carries nothing secret from the link', () => withLink(LINK, () => {
  const r = clouddb.report();
  assert.strictEqual(r.set, true);
  assert.strictEqual(r.kind, 'PostgreSQL');
  assert.strictEqual(r.ok, false);
  const text = JSON.stringify(r);
  for (const secret of ['very-secret-word', 'someone', 'db.example.com']) assert.ok(!text.includes(secret), secret);
}));

test('Save now explains itself when there is no database or saving is off', async () => {
  await withLink('', async () => assert.match((await dashcmd.HANDLERS['db.save']({}, {})).error, /No database/));
  await withLink(LINK, async () => assert.match((await dashcmd.HANDLERS['db.save']({}, {})).error, /restart the bot/));
});

test('the Docker settings pass the database link to the bot', () => {
  const compose = fs.readFileSync(path.join(__dirname, '..', 'docker-compose.yml'), 'utf8');
  for (const k of ['DATABASE_URL', 'DATABASE_SECRET', 'DATABASE_ID']) assert.ok(compose.includes(`${k}: "\${${k}:-}"`), k);
});
