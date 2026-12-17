require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const { plain } = require('../whatsapp/plain');

test('v2.6.9 plain look: bold title with one emoji, blank-line sections, dashes, numbered steps', () => {
  const t = plain('🩺 *Status*\n▸ *Bot:* v1\n*Health*\n▸ Messages: 3\n• Other\n1) one\n2) two');
  assert.strictEqual(t, '🩺 *Status*\n\n*Bot:* v1\n\n*Health*\n- Messages: 3\n- Other\n1. one\n2. two');
});

test('v2.6.9 plain look: a line that starts with a command becomes a dash item, and it is stable', () => {
  const t = plain('Say when.\n`.remind 10m call mom`\n*Longest:* 30 days');
  assert.strictEqual(t, 'Say when.\n- `.remind 10m call mom`\n*Longest:* 30 days');
  assert.strictEqual(plain(t), t);
});

test('v2.6.9 plain look: the menu tree and code blocks are left alone', () => {
  const t = '*Menu*\n┃ ◈ ping\n```\n▸ keep\n```';
  assert.strictEqual(plain(t), '*Menu*\n\n┃ ◈ ping\n```\n▸ keep\n```');
});
