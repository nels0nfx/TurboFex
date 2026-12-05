'use strict';
// tools/stamp-build.js (v2.3.5): writes build.json, the identity of this build. The push command runs it before anything is committed.
//   node tools/stamp-build.js
// The id comes from the files the bot actually runs (not from the clock): the same files always give the same id, and any change gives a
// new one, even when the version number is the same. So pushing again without changes does not make every bot update, and pushing a
// changed build under the same version does.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SKIP_DIRS = new Set(['node_modules', 'data', 'session', '.git', '.github', 'tests', 'accounts']);
const SKIP_FILES = new Set(['build.json', 'session_id.txt', 'config.js', 'config.env', '.env', 'accounts.json', 'removed.txt', '.cursorrules', '.gitignore', '.dockerignore', '.gitattributes']);

function walk(root, dir, out) {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(root, rel, out); continue; }
    if (SKIP_FILES.has(e.name) || /\.md$/i.test(e.name) || /\.private\./i.test(e.name)) continue;
    out.push(rel);
  }
  return out;
}
function compute(root) {
  const h = crypto.createHash('sha256');
  for (const rel of walk(root, '', []).sort()) {
    h.update(`${rel}\0`).update(fs.readFileSync(path.join(root, rel))).update('\0');
  }
  return h.digest('hex').slice(0, 16);
}
function stamp(root) {
  let version = '';
  try { version = String(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || ''); } catch (err) { /* ok */ }
  const id = compute(root);
  fs.writeFileSync(path.join(root, 'build.json'), `${JSON.stringify({ build: id, version }, null, 2)}\n`);
  return { id, version };
}
module.exports = { compute, stamp };
if (require.main === module) {
  const r = stamp(path.join(__dirname, '..'));
  console.log(`Build ${r.id} (version ${r.version || '?'}) written to build.json`);
}
