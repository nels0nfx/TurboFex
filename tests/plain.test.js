require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const { plain } = require('../whatsapp/plain');

test('bullets become dashes, a title keeps one emoji, a bold label loses its emoji, dividers go, sections get a blank line', () => {
  assert.strictEqual(plain('🔐 *Dashboard log*\n▸ 5m ago: *restart* ✅\n▸ *Now:* ON'), '🔐 *Dashboard log*\n\n- 5m ago: *restart* ✅\n*Now:* ON');
  assert.strictEqual(plain('📏 *Longest word:* hello\n⏳ *Reading time:* 1 min'), '📏 *Longest word:* hello\n*Reading time:* 1 min');
  assert.strictEqual(plain('*Update*\n────────────────\nv2.3.7'), '*Update*\n\nv2.3.7');
});

test('a short "Label: value" line loses its emoji too, a sentence does not', () => {
  assert.strictEqual(plain('*Bot* is alive\n📦 Version: v2.3.8\n💾 RAM: 63 MB'), '*Bot* is alive\nVersion: v2.3.8\nRAM: 63 MB');
  assert.strictEqual(plain('*Rules*\n📌 No spam please\n🔥 be kind: always'), '*Rules*\n\n📌 No spam please\n🔥 be kind: always');
});

test('the title keeps its one small emoji', () => {
  assert.strictEqual(plain('✅ *Reminder set.*'), '✅ *Reminder set.*');
  assert.strictEqual(plain('⚠️ That is not a TikTok link.'), '⚠️ That is not a TikTok link.');
  assert.strictEqual(plain('❌ *Incorrect answer,* @1. 2 tries left.'), '❌ *Incorrect answer,* @1. 2 tries left.');
});

test('what a person wrote and what carries meaning is left alone', () => {
  // later lines that are not bold titles or bullets keep their emoji (a rule the admin wrote, a note)
  assert.strictEqual(plain('*Group rules*\n📌 No spam\n🔥 Be kind'), '*Group rules*\n\n📌 No spam\n🔥 Be kind');
  // game boards: lines of emoji only, with or without spaces
  assert.strictEqual(plain('Round 1\n🟩🟨⬜⬜🟩\n🟥 🟥 🟦'), 'Round 1\n🟩🟨⬜⬜🟩\n🟥 🟥 🟦');
  // emoji in the middle of a line, code blocks, numbered lists, bullets with a dot, the menu tree
  assert.strictEqual(plain('Result 🎉 done\n```\n▸ 🎵 keep\n```\n1. one\n• two\n┃ 🎵 tree'), 'Result 🎉 done\n```\n▸ 🎵 keep\n```\n1. one\n- two\n┃ 🎵 tree');
  assert.strictEqual(plain('1️⃣ first\n2️⃣ second'), '1️⃣ first\n2️⃣ second');
});

test('already plain text, empty text and non-text are returned unchanged, and it is idempotent', () => {
  const t = '*Title*\n\nplain line\n*Label:* value';
  assert.strictEqual(plain(t), t);
  assert.strictEqual(plain(plain('🎵 *T*\n▸ *A:* 1')), plain('🎵 *T*\n▸ *A:* 1'));
  assert.strictEqual(plain(''), '');
  assert.strictEqual(plain(undefined), undefined);
});
