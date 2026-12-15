// Some tests read the bot's raw source text (for example to check that every translated English line is still written in the bot).
// tools/obfuscate.private.js hides that source before a push and runs the tests against it. Requiring this file gives the tests the
// real, decoded text of a hidden file that lives inside this project, so the same checks pass on plain and on hidden code.
// Files outside the project (temporary copies the tests make) and files that are not hidden are read exactly as before.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

if (!fs.readFileSync.__unpacks) {
  const ROOT = path.resolve(__dirname, '..') + path.sep;
  const plainRead = fs.readFileSync;
  const readFileSync = function readFileSync(file, ...rest) {
    const data = plainRead.call(this, file, ...rest);
    try {
      if (typeof file !== 'string' || !file.endsWith('.js') || !path.resolve(file).startsWith(ROOT)) return data;
      const text = typeof data === 'string' ? data : Buffer.isBuffer(data) && data.length < 5e6 ? data.toString('utf8') : '';
      if (!text.startsWith('// TFX-PACKED')) return data;
      const m = /Buffer\.from\('([A-Za-z0-9+/=]+)', 'base64'\)/.exec(text);
      if (!m) return data;
      const plain = zlib.gunzipSync(Buffer.from(m[1], 'base64')).toString('utf8');
      return typeof data === 'string' ? plain : Buffer.from(plain, 'utf8');
    } catch (err) {
      return data;
    }
  };
  readFileSync.__unpacks = true;
  fs.readFileSync = readFileSync;
}
