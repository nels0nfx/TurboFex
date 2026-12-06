'use strict';
// Games and commands that were removed cannot be found or started any more: no command, no alias, no menu line, no game handler.
require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const handler = require('../whatsapp/handler');
const games = require('../whatsapp/play');

const GONE = ['battleship', 'seabattle', 'sinkships', 'memorygame', 'memory', 'emojimemory', 'bingo', 'mines', 'minesweeper', 'connect4', 'c4', 'duel', 'typerace',
  'twotruths', 'hotseat', 'storychain', 'buttons', 'report', 'habit', 'shoplist', 'gradecalc', 'fuelcost', 'timer', 'upper', 'lower'];

test('removed commands and their aliases do not resolve', () => {
  for (const name of GONE) assert.ok(!handler.resolveCommand(name), `${name} is gone`);
});

test('removed games have no handler and no file', () => {
  for (const g of ['battleship', 'memorygame', 'bingo', 'mines', 'connect4', 'duel', 'typerace']) {
    assert.equal(games[g], undefined, `${g} handler`);
    assert.ok(!fs.existsSync(path.join(__dirname, '..', 'whatsapp', 'play', `${g}.js`)), `${g}.js`);
  }
});

test('the games that stay still resolve', () => {
  for (const name of ['tictactoe', 'hangman', 'trivia', 'wordchain', 'blackjack', 'wordle', 'flags']) assert.ok(handler.resolveCommand(name), name);
});

test('timein and its aliases now belong to time', () => {
  for (const n of ['timein', 'worldtime', 'time2']) assert.equal(handler.resolveCommand(n).name, 'time');
});
