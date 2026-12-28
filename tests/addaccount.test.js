require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const addaccount = require('../core/addaccount');
const accounts = require('../core/accounts');
const sessionid = require('../core/sessionid');

const A = 'TFX-AAAA-BBBB-CCCC';
const B = 'TFX-DDDD-EEEE-FFFF';
const opts = (root, memoryMB = 4000) => ({ root, env: {}, memoryMB });
const linked = (root, dir, number) => {
  fs.mkdirSync(path.join(root, dir, 'session'), { recursive: true });
  fs.writeFileSync(path.join(root, dir, 'session', 'creds.json'), JSON.stringify({ registered: true, me: { id: `${number}:2@s.whatsapp.net` } }));
};
const fresh = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tfx-add-'));
  linked(root, '.', '2340000000001');
  return root;
};

test('a new account gets its own folders and is picked up by the launcher', () => {
  const root = fresh();
  assert.strictEqual(addaccount.add(A, 'shop', opts(root)).ok, true);
  const plan = accounts.load(root, {});
  assert.deepStrictEqual(plan.accounts.map((a) => a.name), ['main', 'shop']);
  const [main, shop] = plan.accounts;
  for (const k of ['dataDir', 'sessionDir', 'sessionIdFile']) assert.notStrictEqual(main[k], shop[k]);
  assert.strictEqual(sessionid.readFile(shop.sessionIdFile), A);
});

test('reused IDs, used names, bad input and low memory are refused', () => {
  const root = fresh();
  assert.strictEqual(addaccount.add('hello', '', opts(root)).ok, false);
  assert.strictEqual(addaccount.add(A, 'main', opts(root)).ok, false);
  assert.strictEqual(addaccount.add(A, '../x', opts(root)).ok, false);
  assert.strictEqual(addaccount.add(A, '', opts(root, 300)).ok, false);
  assert.strictEqual(addaccount.add(A, 'shop', opts(root)).ok, true);
  assert.strictEqual(addaccount.add(A, 'two', opts(root)).ok, false);
  linked(root, 'accounts/shop', '2340000000002');
  assert.strictEqual(addaccount.add(B, 'shop', opts(root)).ok, false);
});

test('an account that never linked can be given a new ID', () => {
  const root = fresh();
  addaccount.add(A, 'shop', opts(root));
  const r = addaccount.add(B, 'shop', opts(root));
  assert.strictEqual(r.ok && r.retry, true);
});

test('one number is never linked to two accounts', () => {
  const root = fresh();
  addaccount.add(A, 'shop', opts(root));
  const creds = { me: { id: '2340000000001:9@s.whatsapp.net' } };
  assert.strictEqual(addaccount.numberTaken(creds, 'shop', root), 'main');
  assert.strictEqual(addaccount.numberTaken(creds, 'main', root), '');
});
