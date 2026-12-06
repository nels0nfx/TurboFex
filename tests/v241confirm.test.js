'use strict';
// "Did you mean ...?" with yes / no: works in private chats and groups, for the person who made the typo only, and expires.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const context = require('../whatsapp/context');

test('a waiting question is answered by its own person only, once', () => {
  context.reset();
  context.ask('g@g.us', ['111', '222'], { fixed: 'x' });
  assert.equal(context.answer('g@g.us', ['999'], 'yes'), null, 'another person cannot confirm it');
  assert.equal(context.answer('g@g.us', ['222'], 'hello'), null, 'other words are not an answer');
  assert.equal(context.answer('g@g.us', ['222'], 'Yes please').answer, 'yes', 'any of the person\'s ids works');
  assert.equal(context.answer('g@g.us', ['111'], 'yes'), null, 'it only works once');
});

test('no cancels, and an old question expires', () => {
  context.reset();
  context.ask('c', ['1'], { fixed: 'x' });
  assert.equal(context.answer('c', ['1'], 'no').answer, 'no');
  assert.equal(context.answer('c', ['1'], 'yes'), null);
  const real = Date.now; context.ask('c', ['1'], { fixed: 'x' });
  Date.now = () => real() + 61000;
  try { assert.equal(context.answer('c', ['1'], 'yes'), null, 'after a minute it is gone'); } finally { Date.now = real; }
});
