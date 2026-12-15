// v2.3.2: an old Render address saved in the settings becomes the new site; any other address is kept.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const { site, NEW_SITE, isOld } = require('../core/siteurl');

test('empty means the new site; the old Render addresses become the new site', () => {
  assert.strictEqual(site(''), NEW_SITE); assert.strictEqual(site(undefined), NEW_SITE);
  for (const v of ['https://turbofex-pair.onrender.com', 'https://turbofex-pair.onrender.com/', 'http://TurboFex-Pair.onrender.com', 'https://my-own-name.onrender.com', 'https://pair-turbofex-2.onrender.com/x', ' https://turbofex-pair.onrender.com/pair ']) assert.strictEqual(site(v), NEW_SITE, v);
  assert.ok(isOld('https://turbofex-pair.onrender.com'));
});
test('an address a person chose is kept exactly', () => {
  for (const v of ['https://my-site.example.com', 'https://turbofex.duckdns.org', 'http://localhost:3000']) assert.strictEqual(site(v), v);
  assert.ok(!isOld('https://example.com/onrender.com'));
});
test('config.js uses it: PAIR_SITE_URL set to the old address gives the new site', () => {
  const old = process.env.PAIR_SITE_URL; process.env.PAIR_SITE_URL = 'https://turbofex-pair.onrender.com';
  delete require.cache[require.resolve('../config')];
  try { assert.strictEqual(require('../config').pairSiteUrl, NEW_SITE); } finally { if (old === undefined) delete process.env.PAIR_SITE_URL; else process.env.PAIR_SITE_URL = old; delete require.cache[require.resolve('../config')]; }
});

test('a config that still carries the Render address is moved to the new site at the point of use (v2.3.3)', () => {
  const dl = require('../core/dashlink');
  const src = require('fs').readFileSync(require('path').join(__dirname, '../core/dashlink.js'), 'utf8');
  assert.ok(/siteurl'\)\.site\(config && config\.pairSiteUrl\)/.test(src));
  assert.strictEqual(require('../core/siteurl').site('https://turbofex-pair.onrender.com'), 'https://turbofex.duckdns.org');
  assert.ok(dl);
});

test('.alive tells the owner which site the bot uses, and shows the new site even for an old saved address', async () => {
  const cmd = require('../commands/alive');
  let out = '';
  await cmd.run({ reply: async (t) => { out = t; }, isOwner: true, config: { pairSiteUrl: 'https://turbofex-pair.onrender.com' } });
  assert.match(out, /Site: turbofex\.duckdns\.org/);
  out = '';
  await cmd.run({ reply: async (t) => { out = t; }, isOwner: false, config: { pairSiteUrl: 'https://x.test' } });
  assert.ok(!/Site:/.test(out), 'members do not see it');
});
