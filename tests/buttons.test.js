require('./_setup');
const test = require('node:test');
const assert = require('node:assert');
const baileys = require('../core/baileys');
const store = require('../whatsapp/store');
const buttons = require('../core/buttons');
const dashboard = require('../commands/dashboard');
const cmd = require('../commands/buttons');

// a stand-in library that records what is built, in the shape the real one has
const I = { create: (o) => ({ ...o }), Body: { create: (o) => ({ ...o }) }, Footer: { create: (o) => ({ ...o }) }, NativeFlowMessage: { create: (o) => ({ ...o }) } };
baileys.setForTests({ proto: { Message: { InteractiveMessage: I } }, generateWAMessageFromContent: (jid, content) => ({ key: { id: 'BTN1' }, message: content }) });
console.error = () => {};

const CHAT = '27800000001@s.whatsapp.net';
const mk = (relay) => {
  const sent = []; const relayed = [];
  return { sent, relayed, sock: { user: { id: '27899999999:1@s.whatsapp.net' }, sendMessage: async (j, c) => { sent.push({ j, c }); return { key: { id: 'T' } }; }, relayMessage: relay || (async (j, m, o) => { relayed.push({ j, m, o }); }) } };
};

test('the owner switch: off by default, on and off', async () => {
  assert.strictEqual(store.getButtons(), false);
  const out = []; const reply = async (t) => { out.push(t); };
  await cmd.run({ args: ['on'], reply, prefix: '.' }); assert.strictEqual(store.getButtons(), true);
  await cmd.run({ args: ['off'], reply, prefix: '.' }); assert.strictEqual(store.getButtons(), false);
  await cmd.run({ args: [], reply, prefix: '.' }); assert.match(out.at(-1), /Buttons:\* off/);
});

test('buttons off: a plain message with the full text, nothing is relayed', async () => {
  store.setButtons(false);
  const m = mk();
  await buttons.send(m.sock, CHAT, { text: 'Code: 123', buttons: [{ type: 'copy', label: 'Copy code', code: '123' }] });
  assert.strictEqual(m.relayed.length, 0);
  assert.deepStrictEqual(m.sent.map((s) => s.c.text), ['Code: 123']);
});

test('buttons on: a native-flow message with the copy and link buttons, the packet around it, and the text kept in the body', async () => {
  store.setButtons(true); buttons.resume();
  const m = mk();
  await buttons.send(m.sock, CHAT, { text: '*Your dashboard*\n▸ *Open:* https://x.test/a', buttons: [{ type: 'copy', label: 'Copy code', code: 'ABCD-1234' }, { type: 'url', label: 'Open dashboard', url: 'https://x.test/a' }] }, { quoted: { key: { id: 'Q' } } });
  assert.strictEqual(m.sent.length, 0, 'not also sent as text');
  assert.strictEqual(m.relayed.length, 1);
  const flow = m.relayed[0].m.viewOnceMessage.message.interactiveMessage;
  assert.match(flow.body.text, /Open:\* https:\/\/x\.test\/a/, 'the link stays in the text');
  assert.ok(!/▸/.test(flow.body.text), 'plain style applies to the body');
  assert.deepStrictEqual(flow.nativeFlowMessage.buttons.map((b) => b.name), ['cta_copy', 'cta_url']);
  assert.deepStrictEqual(JSON.parse(flow.nativeFlowMessage.buttons[0].buttonParamsJson), { display_text: 'Copy code', copy_code: 'ABCD-1234' });
  assert.strictEqual(JSON.parse(flow.nativeFlowMessage.buttons[1].buttonParamsJson).url, 'https://x.test/a');
  const tags = m.relayed[0].o.additionalNodes.map((n) => n.tag);
  assert.deepStrictEqual(tags, ['biz', 'bot'], 'a private chat gets the bot node');
  const g = mk();
  await buttons.send(g.sock, '120363000000000001@g.us', { text: 't', buttons: [{ type: 'copy', label: 'Copy', code: 'x' }] });
  assert.deepStrictEqual(g.relayed[0].o.additionalNodes.map((n) => n.tag), ['biz'], 'a group does not');
  store.setButtons(false);
});

test('invalid buttons are dropped (only https links, no empty label or code, at most 3) and no valid button means a plain message', async () => {
  assert.strictEqual(buttons.nativeButton({ type: 'url', label: 'x', url: 'http://insecure.test' }), null);
  assert.strictEqual(buttons.nativeButton({ type: 'url', label: 'x', url: 'javascript:alert(1)' }), null);
  assert.strictEqual(buttons.nativeButton({ type: 'copy', label: '', code: '1' }), null);
  assert.strictEqual(buttons.nativeButton({ type: 'copy', label: 'a', code: '' }), null);
  store.setButtons(true); buttons.resume();
  const m = mk();
  await buttons.send(m.sock, CHAT, { text: 'only text', buttons: [{ type: 'url', label: 'x', url: 'ftp://nope' }] });
  assert.strictEqual(m.relayed.length, 0);
  assert.deepStrictEqual(m.sent.map((s) => s.c.text), ['only text']);
  const many = mk();
  await buttons.send(many.sock, CHAT, { text: 't', buttons: [1, 2, 3, 4, 5].map((n) => ({ type: 'copy', label: `B${n}`, code: String(n) })) });
  assert.strictEqual(many.relayed[0].m.viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons.length, buttons.MAX_BUTTONS);
  store.setButtons(false);
});

test('a failure falls back to the plain message and pauses buttons for an hour; "on" resumes them', async () => {
  store.setButtons(true); buttons.resume();
  const bad = mk(async () => { throw new Error('rejected'); });
  await buttons.send(bad.sock, CHAT, { text: 'Code: 9', buttons: [{ type: 'copy', label: 'Copy code', code: '9' }] });
  assert.deepStrictEqual(bad.sent.map((s) => s.c.text), ['Code: 9'], 'the person still gets the code');
  assert.strictEqual(buttons.on(), false, 'paused');
  const next = mk();
  await buttons.send(next.sock, CHAT, { text: 'again', buttons: [{ type: 'copy', label: 'Copy', code: '1' }] });
  assert.strictEqual(next.relayed.length, 0);
  buttons.resume();
  assert.strictEqual(buttons.on(), true);
  store.setButtons(false);
});

test('buttons test sends the test message even while buttons are off; the dashboard link gets an Open button only when on', async () => {
  store.setButtons(false);
  const t = mk();
  await cmd.run({ sock: t.sock, jid: CHAT, msg: {}, args: ['test'], reply: async () => {}, prefix: '.' });
  assert.strictEqual(t.relayed.length, 1);
  assert.strictEqual(t.relayed[0].m.viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons.length, 2);

  const dl = require('../core/dashlink');
  const realLink = dl.link;
  dl.link = async () => ({ ok: true, url: 'https://turbofex.duckdns.org/d/abc', minutes: 5 });
  try {
    const off = mk(); const replies = [];
    await dashboard.run({ sock: off.sock, jid: CHAT, msg: {}, args: [], reply: async (x) => { replies.push(x); }, prefix: '.', isGroup: false, config: {}, silent: false });
    assert.match(replies[0], /https:\/\/turbofex\.duckdns\.org\/d\/abc/, 'off: the normal reply with the link');
    store.setButtons(true); buttons.resume();
    const on = mk(); const r2 = [];
    await dashboard.run({ sock: on.sock, jid: CHAT, msg: {}, args: [], reply: async (x) => { r2.push(x); }, prefix: '.', isGroup: false, config: {}, silent: false });
    assert.strictEqual(r2.length, 0);
    const flow = on.relayed[0].m.viewOnceMessage.message.interactiveMessage;
    assert.strictEqual(JSON.parse(flow.nativeFlowMessage.buttons[0].buttonParamsJson).url, 'https://turbofex.duckdns.org/d/abc');
    assert.match(flow.body.text, /abc/);
  } finally { dl.link = realLink; store.setButtons(false); }
});
