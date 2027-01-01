require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const i18n = require('../core/i18n');

test('Arabic menu box lines stay left-to-right, other Arabic lines right-to-left', () => {
  const [box, plain] = i18n.translate('┃ ◈ مرحبا\nمرحبا', 'ar').split('\n');
  assert.strictEqual(box, '\u200e┃ ◈ مرحبا');
  assert.strictEqual(plain, '\u200fمرحبا');
});

test('a list description is translated whole, and reads right-to-left inside the box', () => {
  const line = i18n.translate('│    _Captions for a post: reply to a picture with caption, or caption <what it is about>_', 'ar');
  assert.ok(line.startsWith('\u200e│    _\u2067') && line.endsWith('\u2069_'));
  assert.ok(!line.includes('Captions for a post'));
});

test('an Arabic riddle accepts an Arabic answer', () => {
  const riddle = require('../whatsapp/play/riddle');
  const words = require('../whatsapp/play/riddlewords');
  for (const byCode of Object.values(words)) for (const [, answers] of Object.values(byCode)) assert.ok(answers.every((a) => riddle.norm(a)));
});
