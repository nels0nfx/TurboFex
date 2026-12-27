'use strict';
// tools/site-commands.js: writes site-commands.json, the command numbers and list the website reads from GitHub.
//   node tools/site-commands.js     (a test fails when the file is out of date, so a release never carries an old one)
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const clean = (s) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
const nice = (t) => (t.length <= 2 ? t : t.charAt(0) + t.slice(1).toLowerCase());

function build() {
  const { groupByCategory } = require('../whatsapp/categories');
  const list = [];
  for (const file of fs.readdirSync(path.join(ROOT, 'commands')).sort()) {
    if (file.endsWith('.js')) list.push(...[].concat(require(path.join(ROOT, 'commands', file))));
  }
  const categories = groupByCategory(list, false).map((g) => ({ key: g.key, title: nice(g.meta.title), count: g.cmds.length, commands: g.cmds.map((c) => ({ name: String(c.name), description: clean(c.description) })) }));
  const member = new Set(categories.flatMap((c) => c.commands.map((x) => x.name)));
  const ownerCommands = [...new Set(list.filter((c) => c && c.name && !member.has(String(c.name)) && (c.ownerOnly || c.realOwnerOnly)).map((c) => String(c.name)))].sort();
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const all = new Set(list.filter((c) => c && c.name).map((c) => String(c.name))).size;
  return { bot: { version, commands: member.size, all, categories: categories.length }, categories, ownerCommands };
}
const write = () => { const snap = { generated: new Date().toISOString().slice(0, 10), ...build() }; fs.writeFileSync(path.join(ROOT, 'site-commands.json'), `${JSON.stringify(snap, null, 1)}\n`); return snap; };

module.exports = { build, write };
if (require.main === module) { const s = write(); console.log(`site-commands.json: v${s.bot.version}, ${s.bot.all} commands, ${s.bot.commands} for members, in ${s.bot.categories} categories.`); process.exit(0); }
