require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const i18n = require('../core/i18n');

test('Arabic menu box lines stay left-to-right, other Arabic lines right-to-left', () => {
  const [box, plain] = i18n.translate('┃ ◈ مرحبا\nمرحبا', 'ar').split('\n');
  assert.strictEqual(box, '\u200e┃ ◈ مرحبا');
  assert.strictEqual(plain, '\u200fمرحبا');
});
