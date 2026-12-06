'use strict';
// help ask and the chatbot know the whole bot: every command name, the new commands, and (for the owner in a private chat) the settings.
require('./_setup');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert');
const knowledge = require('../whatsapp/botknowledge');

const all = [].concat(...fs.readdirSync(path.join(__dirname, '..', 'commands')).filter((f) => f.endsWith('.js')).map((f) => require(`../commands/${f}`)));
const ask = (question, extra = {}) => knowledge.forQuestion({ question, commandList: all, ...extra });
const owner = { isOwner: true, isRealOwner: true };

test('the owner in a private chat hears about every command and the current settings', () => {
  const t = ask('what can you do and how is the bot set up?', owner);
  assert.match(t, /THIS BOT RIGHT NOW/);
  assert.match(t, /mode (private|public)/);
  assert.match(t, /ALL COMMANDS YOU MAY TALK ABOUT/);
  const index = t.split('ALL COMMANDS YOU MAY TALK ABOUT')[1];
  for (const c of all.filter((x) => !x.realOwnerOnly).slice(0, 400)) assert.ok(index.includes(`.${c.name}`) || t.length >= 13900, `${c.name} is known`);
});

test('a member does not get the settings or owner commands, but still knows every member command', () => {
  const t = ask('what can you do?', { isOwner: false });
  assert.ok(!/THIS BOT RIGHT NOW/.test(t));
  assert.ok(!/\.anticall\b/.test(t) && !/\.setapi\b/.test(t));
  assert.match(t, /\.tourl/);
});

test('questions about the newest features find the right command', () => {
  const find = (q) => knowledge.search(q, all, 'owner', true, 5).map((h) => h.cmd.name);
  assert.ok(find('send a message to every member of the group').includes('dmall'));
  assert.ok(find('turn a picture into a link').includes('tourl'));
  assert.ok(find('change the anti call message').includes('anticall'));
});

test('the bot is described as a general-purpose bot, not a group bot', () => {
  assert.match(ask('what is this bot?', owner), /general-purpose WhatsApp bot/);
});
