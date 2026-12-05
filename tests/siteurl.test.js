// v2.3.2: an old Render address saved in the settings becomes the new site; any other address is kept.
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
