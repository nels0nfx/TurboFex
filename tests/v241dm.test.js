'use strict';
// Private chats: nobody has to be tagged. The person the owner chats with is the target; replies, tags and numbers still work in groups.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const { targetFor, dmPartner } = require('../whatsapp/utils');

const sock = { user: { id: '27899999999:1@s.whatsapp.net' } };
const dm = (fromMe, text = 'x') => ({ key: { remoteJid: '27811111111@s.whatsapp.net', fromMe }, message: { conversation: text } });
const group = () => ({ key: { remoteJid: '120363000000000174@g.us', participant: '27811111111@s.whatsapp.net', fromMe: false }, message: { conversation: 'x' } });

test('in a private chat the owner typing from the bot account means the person in that chat', () => {
  assert.equal(targetFor(dm(true), [], sock), '27811111111@s.whatsapp.net');
  assert.equal(dmPartner(dm(true)), '27811111111@s.whatsapp.net');
});

test('when somebody chats with the bot, the bot itself is the target, and a typed number still wins', () => {
  assert.equal(targetFor(dm(false), [], sock), '27899999999@s.whatsapp.net');
  assert.equal(targetFor(dm(false), ['2348012345678'], sock), '2348012345678@s.whatsapp.net');
  assert.equal(dmPartner(dm(false)), null);
});

test('in a group a target is still required', () => {
  assert.equal(targetFor(group(), [], sock), null);
  assert.equal(dmPartner(group()), null);
});
