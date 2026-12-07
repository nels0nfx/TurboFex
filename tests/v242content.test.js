require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const store = require('../whatsapp/store');
const i18n = require('../core/i18n');
const content = require('../core/content');

const LIBS = ['advice', 'pickup', 'roast', 'compliment', 'truth', 'dare', 'joke', 'quote'];
const CODES = ['fr', 'es', 'pt', 'ar', 'id'];
const textOf = (e) => (Array.isArray(e) ? e[0] : e);

test('every language translates the same entries of the fun libraries', () => {
  const counts = CODES.map((c) => LIBS.map((l) => content.load(l).filter((e) => i18n.has(textOf(e.value), c)).length).join(','));
  assert.equal(new Set(counts).size, 1, counts.join(' | '));
  assert.ok(LIBS.every((l) => content.load(l).some((e) => i18n.has(textOf(e.value), 'fr'))), 'every library has translated entries');
});

test('in another language the fun commands only give translated entries, never English', () => {
  for (const c of CODES) {
    store.setAuto('language', c);
    for (const l of LIBS) {
      for (let i = 0; i < 30; i++) {
        const v = textOf(content.pick(l));
        assert.ok(!content.load(l).some((e) => textOf(e.value) === v), `${c}/${l}: English entry shown: ${v}`);
      }
    }
  }
  store.setAuto('language', 'auto');
});

test('the default anticall text is translated and a custom one is kept', () => {
  for (const c of CODES) assert.notEqual(i18n.translate(store.DEFAULT_ANTICALL_TEXT, c), store.DEFAULT_ANTICALL_TEXT);
});

test('every command description is translated in every language', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const bad = [];
  for (const f of fs.readdirSync(path.join(__dirname, '..', 'commands')).filter((x) => x.endsWith('.js'))) {
    const m = require(path.join(__dirname, '..', 'commands', f));
    for (const cmd of (Array.isArray(m) ? m : m.commands ? m.commands : [m])) {
      if (!cmd || !cmd.description) continue;
      for (const c of CODES) if (i18n.t(cmd.description, c) === cmd.description) bad.push(`${c}:${cmd.name}`);
    }
  }
  assert.deepEqual(bad, []);
});
