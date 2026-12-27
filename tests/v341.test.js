'use strict';
// 3.4.1: the About text is set with WhatsApp's new request, and a refusal is never reported as success.
const test = require('node:test');
const assert = require('assert');
const { setAbout } = require('../whatsapp/about');

const reply = (body) => ({ tag: 'iq', attrs: {}, content: [{ tag: 'result', attrs: {}, content: Buffer.from(JSON.stringify(body)) }] });
const socket = (answer, sent) => ({ generateMessageTag: () => '1', query: async (n) => { sent.push(n); return answer; }, updateProfileStatus: async () => { throw new Error('old request used'); } });

test('about: the new request carries the text with no time limit', async () => {
  const sent = [];
  await setAbout(socket(reply({ data: { xwa2_update_text_status: { result: 'SUCCESS' } } }), sent), 'Hi 10:00');
  assert.strictEqual(sent[0].attrs.xmlns, 'w:mex');
  assert.deepStrictEqual(JSON.parse(sent[0].content[0].content).variables.input, { text: 'Hi 10:00', ephemeral_duration_sec: -1 });
});

test('about: anything but success is an error, and setbio says so', async () => {
  const bad = socket(reply({ errors: [{ message: 'nope' }] }), []);
  await assert.rejects(setAbout(bad, 'x'), /nope/);
  const said = [];
  await require('../commands/setbio').run({ sock: bad, rest: 'x', prefix: '.', reply: async (t) => { said.push(t); } });
  assert.match(said[0], /did not accept/);
  assert.doesNotMatch(said[0], /nope/);
});

test('about: a timed text is tried when an endless one is refused', async () => {
  const sent = [];
  const sock = socket(null, sent);
  sock.query = async (n) => { sent.push(n); return JSON.parse(n.content[0].content).variables.input.ephemeral_duration_sec === -1 ? reply({ errors: [{ message: 'bad' }] }) : reply({ data: { xwa2_update_text_status: { result: 'SUCCESS' } } }); };
  assert.strictEqual(await setAbout(sock, 'x'), 86400);
  assert.strictEqual(sent.length, 2);
});

test('about: a refusal carries what came back', async () => {
  await assert.rejects(setAbout(socket(reply({ data: { other: null } }), []), 'x'), (e) => e.message === 'empty answer' && /\[result\] \{"data":\{"other":null/.test(e.detail));
});

test('about: a binary answer that says SUCCESS is a success, sent once', async () => {
  const sent = [];
  const binary = { tag: 'iq', attrs: { type: 'result' }, content: [{ tag: 'result', attrs: {}, content: Buffer.concat([Buffer.from([0, 14]), Buffer.from('SUCCESS'), Buffer.from([0xff, 0xfe])]) }] };
  assert.strictEqual(await setAbout(socket(binary, sent), 'test'), -1);
  assert.strictEqual(sent.length, 1);
});
