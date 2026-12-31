// WhatsApp Status: auto view, auto like (react) and auto save, with a natural delay
const store = require('./store');
const seen = require('./seen');
const media = require('./media');
const clock = require('../core/clock');
const { ownerChat, normalize } = require('./owner');
const idmap = require('./idmap');
const ack = require('./ack');
const names = require('./names');
const { num, selfJid } = require('./utils');
const jsonstore = require('../core/jsonstore');
const clockCore = require('../core/clock');

// Everything the status features count or remember is kept on disk (data/status-activity.json), so a restart does not make
// the bot forget how many statuses it already liked today, what it did with each status, or its totals.
//   likes     the daily like counter { day, count, lastAt }
//   totals    seen / viewed / liked / saved / errors / rejected / limited since the bot was first used
//   progress  what was already done for each status id { t: time, v: viewed, l: liked, s: saved, n: failed tries }
//   history   the last interactions (newest last)
const js = jsonstore.open('status-activity', () => ({ likes: { day: '', count: 0, lastAt: 0 }, totals: {}, progress: {}, history: [], last: null, lastError: null }), { delay: 500 });
const COUNTERS = ['seen', 'viewed', 'liked', 'saved', 'errors', 'rejected', 'limited', 'unconfirmed', 'failed', 'retried', 'noOwner', 'unreadable', 'packets'];
const MAX_PROGRESS = 1500;
const MAX_HISTORY = 200;

const settings = { minimumDelayMs: 0 }; // tests can shorten delays (also retryDelaysMs, ackWaitMs, likeGapMs, retryWaitMs, likeMaxAgeHours)
const stats = { seen: 0, viewed: 0, liked: 0, saved: 0, errors: 0, rejected: 0, limited: 0, unconfirmed: 0, failed: 0, retried: 0, noOwner: 0, unreadable: 0, packets: 0, viewMs: null, route: '-', lagSec: null, last: js.data.last || null, lastError: js.data.lastError || null }; // shown by !statusinfo
for (const k of COUNTERS) stats[k] = Number(js.data.totals[k]) || 0; // the totals come back after a restart

// adds one to a counter and saves it
function bump(k) {
  stats[k] = (Number(stats[k]) || 0) + 1;
  js.data.totals[k] = stats[k];
  js.touch();
}
function unbump(k) {
  stats[k] = Math.max(0, (Number(stats[k]) || 0) - 1);
  js.data.totals[k] = stats[k];
  js.touch();
}
function note(k, v) {
  stats[k] = v;
  if (k === 'last' || k === 'lastError') {
    js.data[k] = v;
    js.touch();
  }
}
const history = (n = 20) => js.data.history.slice(-n).reverse();
function record(action, who, ok, extra) {
  js.data.history.push({ at: Date.now(), action, who: num(who), ok: !!ok, ...(extra || {}) });
  if (js.data.history.length > MAX_HISTORY) js.data.history.splice(0, js.data.history.length - MAX_HISTORY);
  js.touch();
}

// what was already done for a status (made when the status is first seen)
function progressOf(id) {
  const all = js.data.progress;
  let p = all[id];
  if (!p) {
    p = all[id] = { t: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > MAX_PROGRESS) for (const k of keys.slice(0, keys.length - MAX_PROGRESS)) delete all[k];
    js.touch();
  }
  return p;
}
const inflight = new Set(); // statuses being handled right now (in this process)
// things that can arrive on the status channel but are not a status
const NOT_A_STATUS = new Set(['messageContextInfo', 'senderKeyDistributionMessage', 'reactionMessage', 'encReactionMessage', 'protocolMessage', 'pollUpdateMessage', 'keepInChatMessage', 'messageStubType']);

// "save it when I like it" (commands/statuscmds.js's savestatus): a reaction carries no content of its own, only the id of
// the status it reacts to, so a status is kept here a while after it is seen, in case the owner likes it afterwards.
const likeCache = new Map(); // status id -> { msg, who, at }
const LIKE_CACHE_MS = 24 * 3600 * 1000;
const LIKE_CACHE_MAX = 300;
function cacheForLike(id, msg, who) {
  if (!id) return;
  likeCache.set(id, { msg, who, at: Date.now() });
  if (likeCache.size > LIKE_CACHE_MAX) likeCache.delete(likeCache.keys().next().value);
}
const savedByLike = new Map(); // status id -> time: a like only ever saves a status once, even if liked more than once
// the owner reacted to a status from their own phone: saves it, same as replying "save" (whatsapp/statusreply.js), but
// through a like instead of a reply. Does nothing unless savestatus is ON, the reaction is a real like (not taken back),
// and the status it points to is still in the cache above.
const isOwnStatusLike = (msg) => !!(msg.key?.fromMe && msg.message && (media.unwrap(msg.message) || {}).reactionMessage?.key?.remoteJid === 'status@broadcast');
const firstLike = new Map(); // status id -> { at, by }: the first of two likes
const reposted = new Set();
const DOUBLE_MS = 60 * 1000;
// two likes on one status within a minute (like, unlike, like again) put it on the owner's status
async function repostOnDoubleLike(sock, id, by) {
  if (reposted.has(id)) return;
  const first = firstLike.get(id);
  if (!first || Date.now() - first.at > DOUBLE_MS) {
    firstLike.set(id, { at: Date.now(), by });
    if (firstLike.size > 300) firstLike.delete(firstLike.keys().next().value);
    return;
  }
  if (first.by === by) return; // the same like delivered again
  firstLike.delete(id);
  reposted.add(id);
  if (reposted.size > 500) reposted.clear();
  const to = normalize(sock, store.statusCfg().saveTo) || ownerChat(sock);
  const hit = likeCache.get(id);
  if (!hit || Date.now() - hit.at > LIKE_CACHE_MS) {
    reposted.delete(id);
    return void (await sock.sendMessage(to, { text: '⚠️ I do not have that status (it arrived before my last restart). Try a newer one.' }).catch(() => {}));
  }
  try {
    const m = media.unwrap(hit.msg.message) || {};
    const kind = m.imageMessage ? 'image' : m.videoMessage ? 'video' : null;
    const words = m.conversation || m.extendedTextMessage?.text;
    if (!kind && !words) return void (await sock.sendMessage(to, { text: `⚠️ Only a picture, video or text status can be reposted.\n_${Object.keys(m).join(', ').slice(0, 80)}_` }));
    const content = kind
      ? { [kind]: await media.download(sock, hit.msg, media.KEEP_BYTES), caption: m[`${kind}Message`].caption || undefined }
      : { text: words.slice(0, 700) };
    await require('./statuspost').post(sock, content);
    await sock.sendMessage(to, { text: '✅ Reposted to your status.' });
  } catch (err) {
    reposted.delete(id);
    console.error('Reposting a double-liked status failed:', err.message);
    await sock.sendMessage(to, { text: `⚠️ That status could not be reposted.\n_${String(err.message).slice(0, 120)}_` }).catch(() => {});
  }
}

async function handleOwnReaction(sock, reaction, cfg, by) {
  if (!reaction || !reaction.text) return; // the like was removed rather than added
  if (cfg.repostOnLike || cfg.saveOnLike) console.log('Your status like was seen.');
  if (cfg.repostOnLike && reaction.key?.id) await repostOnDoubleLike(sock, reaction.key.id, by);
  if (!cfg.saveOnLike) return;
  const id = reaction.key && reaction.key.id;
  if (!id) return;
  const hit = likeCache.get(id);
  if (!hit || Date.now() - hit.at > LIKE_CACHE_MS) { likeCache.delete(id); return; } // too old, or never seen here
  if (Date.now() - (savedByLike.get(id) || 0) < 60 * 60 * 1000) return; // already saved from a like on this one
  savedByLike.set(id, Date.now());
  if (savedByLike.size > 500) savedByLike.clear();
  const to = normalize(sock, store.statusCfg().saveTo) || ownerChat(sock);
  try {
    await saveStatus(sock, hit.msg, to, hit.who);
    bump('saved');
  } catch (err) {
    savedByLike.delete(id);
    console.error('Saving a liked status failed:', err.message);
  }
}

const rand = (a, b) => (b > a ? a + Math.random() * (b - a) : a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

async function saveStatus(sock, msg, to, who) {
  const m = media.unwrap(msg.message) || {};
  const header = `📥 *Status saved*\n👤 From @${num(who)}\n🕒 ${clock.stamp(Date.now())}`;
  const mentions = who ? [who] : [];
  if (m.imageMessage || m.videoMessage || m.audioMessage) {
    const buffer = await media.download(sock, msg, media.KEEP_BYTES);
    if (m.imageMessage) return sock.sendMessage(to, { image: buffer, caption: `${header}${m.imageMessage.caption ? `\n\n${m.imageMessage.caption}` : ''}`, mentions });
    if (m.videoMessage) return sock.sendMessage(to, { video: buffer, caption: `${header}${m.videoMessage.caption ? `\n\n${m.videoMessage.caption}` : ''}`, mentions });
    await sock.sendMessage(to, { text: header, mentions });
    return sock.sendMessage(to, { audio: buffer, mimetype: m.audioMessage.mimetype || 'audio/ogg; codecs=opus', ptt: !!m.audioMessage.ptt });
  }
  const text = m.conversation || m.extendedTextMessage?.text;
  if (text) return sock.sendMessage(to, { text: `${header}\n\n${text}`, mentions });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (promise, ms, label) =>
  Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} timed out`)), ms))]);

// Marks a status as viewed IN A WAY THE POSTER CAN SEE, and ALSO registers the view for the bot's own account.
// sock.readMessages() only tells the poster when the bot account has "read receipts" on; otherwise it sends a private
// "read-self" receipt. So the real "read" receipt is sent directly (it is instant), and readMessages() runs in the
// background afterwards so the bot's own devices know it was seen. Nothing here can hold up the like.
// The private "read-self" receipt is sent too, every time. When the POSTER has read receipts off, WhatsApp does not pass
// the normal "read" receipt on, so the view could stay unregistered and WhatsApp then refused the like. "read-self" is the
// receipt WhatsApp itself sends in that case, and it is harmless when the poster has read receipts on.
// It is sent at most ONCE per status (the ids are remembered): sending the same private receipt again and again does nothing new.
const ownViewSent = new Set();
async function registerOwnView(sock, key, poster, other) {
  if (key.id && ownViewSent.has(key.id)) return true;
  if (key.id) {
    ownViewSent.add(key.id);
    if (ownViewSent.size > 2000) ownViewSent.delete(ownViewSent.values().next().value);
  }
  // The owner's phone files a status under one of the poster's two addresses (hidden LID or number), so both are told:
  // with only the other one, the phone kept showing the status as not opened.
  let sent = false;
  const answers = [];
  for (const p of [...new Set([poster, other].filter(Boolean))]) {
    try {
      const r = await sendViewReceipt(sock, key, p, 'read-self');
      if (r.ok !== false) sent = true;
      answers.push(r.ok === false ? `refused (error ${r.error})` : r.ok ? 'accepted' : 'sent');
      if (r.ok === false) console.log(`WhatsApp refused the seen mark for your phone (error ${r.error})`);
    } catch (err) {
      // never stops anything: it is a safety net
      answers.push('not sent');
    }
  }
  stats.ownView = answers.join(', '); // shown by statusinfo, so a status that stays unopened on the phone can be traced
  return sent;
}
// WhatsApp answers every receipt with an "ack" whose id is the status id, and it can REFUSE it (error 479) while sendReceipt()
// still looks successful. This is a known problem of the WhatsApp library for statuses whose poster is addressed by the hidden
// LID: the view then stays unregistered, and the like for that poster is refused too. That is why the answer is read here, and the
// same receipt is sent with the poster's OTHER address (phone number) when the first one is refused.
// A receipt that was accepted may get no answer at all (only refusals are always answered), so a short wait (half a second) without an
// answer counts as accepted: the view stays fast, and a refusal is still seen.
const viewForms = { lidRefused: 0, pnAccepted: 0 }; // learned: when LID receipts keep being refused and numbers work, numbers go first
async function sendViewReceipt(sock, key, poster, type) {
  const answer = ack.listen(sock, key.id, settings.receiptAckWaitMs || 500);
  try {
    await within(sock.sendReceipt('status@broadcast', poster, [key.id], type), 8000, 'view receipt');
  } catch (err) {
    answer().catch(() => {});
    throw err;
  }
  return answer();
}
async function markViewed(sock, msg, who) {
  const key = msg.key;
  let lastErr = null;
  let accepted = null;
  // the forms of the poster that are already known (nothing is asked from WhatsApp here: the view must stay instant)
  const known = [who, key.participantPn, key.participantAlt, idmap.isLid(who) ? idmap.pnSync(who) : idmap.lidSync(who)].filter(Boolean);
  let posters = [...new Set(known)];
  if (viewForms.lidRefused >= 2 && viewForms.pnAccepted >= 1) posters = [...posters.filter((p) => !idmap.isLid(p)), ...posters.filter((p) => idmap.isLid(p))];
  for (const p of posters) {
    try {
      const r = await sendViewReceipt(sock, key, p, 'read');
      if (r.ok === false) {
        if (idmap.isLid(p)) viewForms.lidRefused += 1;
        lastErr = new Error(`WhatsApp refused the view receipt (error ${r.error})`);
        continue; // the same receipt with the other address of the poster
      }
      accepted = p;
      if (!idmap.isLid(p)) viewForms.pnAccepted += 1;
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  // the private "read-self" receipt (see registerOwnView) goes out once, with the address that worked
  // the address the status arrived under goes first, then the other form
  const arrived = key.participant || accepted || posters[0];
  await registerOwnView(sock, key, arrived, known.find((p) => idmap.isLid(p) !== idmap.isLid(arrived)));
  // readMessages() builds the same receipt for the address in the key. It is only run when that address was accepted: a receipt
  // WhatsApp just refused is not sent again.
  if (accepted && accepted === who) within(sock.readMessages([key]), 10000, 'readMessages').catch(() => {});
  if (!accepted) throw lastErr || new Error('could not mark the status as viewed');
}

// Reacts to a status.
// On accounts WhatsApp moved to hidden "LID" addresses, the list of people who receive the like must contain LID
// addresses ONLY. A list that mixes LID and phone-number addresses is refused by WhatsApp (error 479) while the library
// still reports success. So the lists are tried in this order, and WhatsApp's real answer is read after each one:
//   1. LID only (poster + the bot)       2. phone numbers only       3. the old mixed list (old library versions)
// If every list is refused, the like is sent straight to the poster as a last resort.
let routeBrokenUntil = 0;

// A real person does not like hundreds of statuses a day. The bot stops liking (it keeps viewing) after this many per day,
// and keeps a short pause between two likes. Both protect the account from being limited by WhatsApp.
const LIKE_GAP_MS = 1500;
// Statuses older than this are still VIEWED but not liked. After a new link or a long break WhatsApp hands over the statuses of the
// last 24 hours in one go; liking hundreds of old statuses within minutes is what gets an account limited. (STATUS_LIKE_MAX_HOURS changes it.)
// STATUS_LIKE_MAX_HOURS sets it (default 3, never more than 24, because WhatsApp itself removes a status after 24 hours).
// A status that is too old is only skipped for NOW (nothing is saved about it), so a higher limit set later still applies.
const likeMaxAgeS = () => {
  const h = Number(settings.likeMaxAgeHours != null ? settings.likeMaxAgeHours : process.env.STATUS_LIKE_MAX_HOURS);
  return Math.min(24, h > 0 ? h : 3) * 3600;
};
// A like moves through these states (kept per status on disk, in progress[id].r):
//   PENDING      about to be sent        SENT         the library sent it, WhatsApp has not answered yet
//   CONFIRMED    WhatsApp answered and accepted it (the only state that counts as a like)
//   UNCONFIRMED  no answer in time       FAILED       every way was refused, or the send itself failed
// UNCONFIRMED and FAILED are tried again (see LIKE_TRIES); the same emoji is sent, so a like that did arrive is only replaced.
// progress[id].l is the short form: 1 = confirmed, 2 = daily limit, 4 = gave up after a failure, 5 = gave up without any answer.
const LIKE_TRIES = 3;
const LIKE_DONE = new Set([1, 2, 4, 5]); // (an old "3" meant "too old": that is looked at again each time now)
const retrying = new Set(); // statuses waiting for their next like try (in this process)
// "Today" is the day in the bot's own time zone (the one set with the region command), the same clock the rest of the bot uses.
const dayKey = () => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: clockCore.zone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch (err) {
    return new Date().toISOString().slice(0, 10);
  }
};
const likeDay = js.data.likes; // saved with the rest: the counter survives a restart
function rollDay() {
  const today = dayKey();
  if (likeDay.day !== today) {
    Object.assign(likeDay, { day: today, count: 0 });
    js.touch();
  }
  return today;
}
// Takes one place in today's likes BEFORE the like is sent. Several likes can be waiting at the same time, so checking
// only the finished ones let the daily limit be passed. Returns the day it counted for, or null when the limit is reached.
function reserveLike(limit) {
  const today = rollDay();
  if (limit && likeDay.count >= limit) return null;
  likeDay.count += 1;
  js.touch();
  return today;
}
function releaseLike(day) {
  if (day && likeDay.day === day && likeDay.count > 0) {
    likeDay.count -= 1; // the like failed: the place is given back
    js.touch();
  }
}

async function react(sock, to, key, emoji, opts, onSent) {
  const id = ack.newId(sock);
  const answer = ack.listen(sock, id, settings.ackWaitMs || 4000); // how long to wait for WhatsApp's answer
  try {
    await within(sock.sendMessage(to, { react: { key, text: emoji } }, { ...opts, ...(id ? { messageId: id } : {}) }), 15000, 'like');
    if (onSent) onSent(); // the library accepted it: the state is now SENT (not yet confirmed)
  } catch (err) {
    answer().catch(() => {}); // the send failed or timed out: stop listening, so nothing is left behind
    throw err;
  }
  return answer();
}

const lidOf = (j) => (j && idmap.isLid(j) ? `${num(j)}@lid` : null);
const pnOf = (j) => (j && idmap.isPn(j) ? `${num(j)}@s.whatsapp.net` : null);

const routeName = (list) => `status (${list.every((j) => j.endsWith('@lid')) ? 'lid' : list.some((j) => j.endsWith('@lid')) ? 'mixed' : 'number'} list)`;

// Tries the recipient lists one after the other. Returns { confirmed } or null when all were refused.
//   WhatsApp ACCEPTED it (an answer without an error)  -> done, confirmed.
//   WhatsApp REFUSED it (an error)                      -> the next list.
//   WhatsApp gave NO ANSWER at all                      -> also the next list (at most 2 tries in all). A like that WhatsApp silently
//     drops looks exactly like this, and before, the first silence was taken as "done" and no other way was ever tried. The same like
//     sent twice is harmless: it replaces the first. If no list ever gets an answer, the like counts as sent but unconfirmed.
async function tryLists(sock, key, emoji, lists, onSent) {
  let silent = null;
  let silentTries = 0;
  for (const list of lists) {
    try {
      const r = await react(sock, 'status@broadcast', key, emoji, { statusJidList: list }, onSent);
      if (r.ok === true) {
        stats.route = routeName(list);
        return { confirmed: true };
      }
      if (r.ok === null) {
        if (!silent) silent = list;
        silentTries += 1;
        if (silentTries >= 2) break;
        continue;
      }
      bump('rejected');
      console.log(`⚠️ WhatsApp refused a like with the list [${list.map((j) => j.split('@')[1]).join(', ')}] (error ${r.error}), trying the next way...`);
    } catch (err) {
      // try the next list
    }
  }
  if (silent) {
    stats.route = routeName(silent);
    return { confirmed: false };
  }
  return null;
}

// Every list refused for several statuses in a row = the list route itself is broken (not just one poster). One poster
// whose status is refused (for example a poster with read receipts off) must never switch the good route off for everybody.
let refusedRun = 0;
const ROUTE_BROKEN_AFTER = 3;

// Finds BOTH forms of the poster (the hidden LID and the phone number). What is already known is used first; when one form is
// missing, WhatsApp's group lists are asked (they carry both forms), but never for longer than a few seconds. A form that
// cannot be found is simply left out: the like then uses the forms that exist instead of being skipped.
async function resolvePoster(sock, who, key) {
  const forms = [who, key.participantPn, key.participantAlt];
  let lid = forms.map(lidOf).find(Boolean) || idmap.lidSync(forms.map(pnOf).find(Boolean));
  let pn = forms.map(pnOf).find(Boolean) || (lid && idmap.pnSync(lid));
  if (!lid && pn) {
    try { lid = await within(idmap.lidFor(sock, pn), settings.resolveWaitMs || 5000, 'identity lookup'); } catch (err) { /* stays unknown */ }
  } else if (lid && !pn) {
    try { pn = await within(idmap.pnFor(sock, lid), settings.resolveWaitMs || 5000, 'identity lookup'); } catch (err) { /* stays unknown */ }
  }
  return { lid: lid || null, pn: pn || null };
}

// Returns true (WhatsApp answered and accepted it), false (sent, but WhatsApp gave no answer) or throws (every way was refused).
// onSent() is called once the first send went out, so the caller can move the like from PENDING to SENT.
async function likeStatus(sock, msg, who, emoji, onSent) {
  const key = msg.key;
  const mePn = selfJid(sock);
  const meLid = lidOf(sock.user?.lid) || idmap.lidSync(mePn);
  const { lid: posterLid, pn: posterPn } = await resolvePoster(sock, who, key);

  const uniq = (l) => [...new Set(l.filter(Boolean))];
  const lists = [];
  if (posterLid && meLid) lists.push(uniq([posterLid, meLid]));
  if (posterPn) lists.push(uniq([posterPn, mePn]));
  lists.push(uniq([who, key.participantPn, key.participantAlt, mePn])); // what old library versions accepted

  let viaList = null;
  if (Date.now() > routeBrokenUntil) {
    let r = await tryLists(sock, key, emoji, lists, onSent);
    if (!r) {
      // Refused everywhere. A common reason: WhatsApp has not registered our view of this status (it does not pass a view
      // on when the poster has read receipts off). Register the view privately again, give WhatsApp a moment, and try once more.
      await registerOwnView(sock, key, who);
      await sleep(settings.retryWaitMs != null ? settings.retryWaitMs : 1200);
      r = await tryLists(sock, key, emoji, lists, onSent);
    }
    if (r) {
      refusedRun = 0;
      viaList = r;
    } else {
      refusedRun += 1;
      if (refusedRun >= ROUTE_BROKEN_AFTER) {
        refusedRun = 0;
        routeBrokenUntil = Date.now() + 10 * 60 * 1000; // the list route is broken for everybody: only the direct way is used for a while
      }
    }
  }
  const listRoute = stats.route;

  // ALSO straight to the poster, every time. That is how WhatsApp's own apps send a like: a reaction addressed to the person, which also
  // reaches your own phone and lights the heart there. The list above is a broadcast that only imitates it, and WhatsApp's own phone did
  // not show it as liked. Before, the direct way was only a last resort, used when every list had been refused. Sending the same like
  // twice is harmless: the second replaces the first.
  let viaDirect = null;
  let directError = null;
  for (const to of uniq([posterLid, posterPn, who])) {
    try {
      const r = await react(sock, to, key, emoji, {}, onSent);
      if (r.ok !== false) {
        viaDirect = r;
        break;
      }
      bump('rejected');
      directError = r.error;
    } catch (err) {
      directError = err && err.message;
    }
  }

  if (viaList || viaDirect) {
    stats.route = viaList && viaDirect ? `${listRoute} + direct` : viaDirect ? 'direct' : listRoute;
    return !!((viaList && viaList.confirmed) || (viaDirect && viaDirect.ok === true));
  }
  throw new Error(`WhatsApp refused the like (error ${directError || 'unknown'}). This is a known problem of the WhatsApp library with some accounts.`);
}

// Statuses are handled a few at a time: after a reconnect WhatsApp can hand over dozens at once, and sending views and
// likes for all of them together made everything slow. There are TWO lanes: VIEWS (instant, nothing ever waits in them) and
// LIKES / SAVES (they wait for the status delay and the pause between likes). Before, one lane did both, so once the daily
// like limit was reached every status still sat through the delay and views became very slow.
function makeLane(max) {
  const waiting = [];
  let running = 0;
  const pump = () => {
    while (running < max && waiting.length) {
      const job = waiting.shift();
      running += 1;
      job().catch(() => {}).finally(() => {
        running -= 1;
        pump();
      });
    }
  };
  return (job) => {
    waiting.push(job);
    pump();
  };
}
const viewLane = makeLane(8);
const slowLane = makeLane(3);

// A status that is left alone says why in the console (once per reason and poster every 10 minutes), so nothing is dropped without a trace.
const skippedAt = new Map();
function skipped(msg, reason) {
  const who = msg.key.participant || msg.key.participantPn || msg.key.participantAlt || (msg.key.fromMe ? 'the bot number' : '?');
  const k = `${reason}|${who}`;
  const t = Date.now();
  if (skippedAt.has(k) && t - skippedAt.get(k) < 600000) return;
  skippedAt.set(k, t);
  if (skippedAt.size > 500) skippedAt.delete(skippedAt.keys().next().value);
  console.log(`ℹ️ Status left alone (${reason}) from ${/^\d+/.test(String(who)) ? num(who) : who}`);
}
async function handleStatus(sock, msg) {
  const cfg = store.statusCfg();
  // The owner's own phone can react ("like") to somebody's status; when savestatus is on, that saves it, just like
  // replying "save" does. This runs before the normal own-number skip below, because that is exactly what a reaction
  // sent from the bot's own WhatsApp number looks like.
  if (msg.key.fromMe && msg.message) {
    const own = media.unwrap(msg.message) || {};
    if (own.reactionMessage) return void handleOwnReaction(sock, own.reactionMessage, cfg, msg.key.id);
  }
  // only the real status is kept: extra packets with the same id (keys, context) must not replace the picture or video
  const body = !msg.key.fromMe && msg.message ? media.unwrap(msg.message) || {} : {};
  if (Object.keys(body).some((k) => body[k] && !NOT_A_STATUS.has(k))) {
    cacheForLike(msg.key.id, msg, msg.key.participant || msg.key.participantPn || msg.key.participantAlt || msg.participant);
  }
  if (!cfg.view && !cfg.like && !cfg.save && !cfg.saveOnLike && !cfg.repostOnLike) return;
  // A status the phone could not decrypt arrives WITHOUT its content (messageStubType 2). Before, it was dropped here without a trace,
  // so that person's status was never viewed or liked. A view and a like only need the key (who posted it and its id), not the content.
  const unreadable = !msg.message && msg.messageStubType === 2;
  if (msg.key.fromMe) return skipped(msg, 'it was posted from the bot\'s own WhatsApp number');
  if (!msg.message && !unreadable) return skipped(msg, `no content, stub ${msg.messageStubType ?? 'none'}`);
  if (msg.message && msg.message.protocolMessage) return; // a status being deleted
  const id = msg.key.id;
  if (id && seen.statuses.has('status', id)) return; // handled by an older version: never twice
  if (id && inflight.has(id)) return; // already being worked on right now

  // Only a real status counts: a picture, a video, a voice note or a text. Other things can arrive on the status channel
  // (reactions to a status, key updates, messages without any content): they are never viewed, liked or counted.
  // Every kind of status counts (picture, video, voice, text, and the newer kinds): only the things that are NOT a status are left out.
  const inner = media.unwrap(msg.message) || {};
  if (!unreadable && !Object.keys(inner).some((k) => inner[k] && !NOT_A_STATUS.has(k))) return skipped(msg, `not a status, it holds: ${Object.keys(inner).join(', ') || 'nothing'}`);

  idmap.learnKey(msg.key); // the key carries both forms of the poster: remember them so the like can use either
  const who = msg.key.participant || msg.key.participantPn || msg.key.participantAlt || msg.participant;
  if (!who) {
    bump('noOwner'); // not silent any more: nobody can be viewed or liked without knowing who posted it
    note('lastError', 'a status arrived without its owner');
    return skipped(msg, 'WhatsApp did not say who posted it');
  }
  if (id && retrying.has(id)) return; // its next like try is already planned
  const posted = Number(msg.messageTimestamp?.low ?? msg.messageTimestamp) || 0;
  if (posted && Date.now() / 1000 - posted > 24 * 3600) return skipped(msg, 'older than a day'); // it has expired anyway

  // What is still to do for THIS status. What was done before a restart is remembered, so after a reconnect nothing is
  // done twice and nothing that was only half done is forgotten.
  const first = !(id && js.data.progress[id]);
  const prog = id ? progressOf(id) : { t: Date.now() };
  const tooOldToLike = !!posted && Date.now() / 1000 - posted > likeMaxAgeS();
  const todo = {
    view: (cfg.view || cfg.like) && !prog.v && (prog.n || 0) < 3, // a view or save that failed three times is not tried again
    like: cfg.like && !LIKE_DONE.has(prog.l) && !tooOldToLike && (!prog.r || prog.r.n < LIKE_TRIES),
    save: cfg.save && !prog.s && (prog.n || 0) < 3 && !unreadable, // there is nothing to save when the content could not be read
  };
  if (!todo.view && !todo.like && !todo.save) return;
  if (id) inflight.add(id);
  const finish = () => {
    if (id) inflight.delete(id);
    js.touch();
  };

  stats.lagSec = posted ? Math.max(0, Math.round(Date.now() / 1000 - posted)) : null; // how long WhatsApp took to bring it to the bot
  names.learnMessage({ key: { remoteJid: 'status@broadcast', participant: who }, pushName: msg.pushName });
  if (first) bump('seen');
  if (first && unreadable) {
    bump('unreadable');
    console.log(`⚠️ The status of ${num(who)} arrived unreadable (WhatsApp could not decrypt it): it is still viewed and liked.`);
  }
  note('last', Date.now());
  console.log(`📢 Status from ${num(who)} (${[cfg.view && 'view', cfg.like && 'like', cfg.save && 'save'].filter(Boolean).join(', ')})${first ? '' : ' (finishing what a restart interrupted)'}`);
  const fail = (what, err) => {
    bump('errors');
    if (what !== 'like') prog.n = (prog.n || 0) + 1; // a like has its own try counter (prog.r.n)
    note('lastError', `${what}: ${String(err?.message || err).slice(0, 80)}`);
    console.error(`Status ${what} failed:`, err?.message || err);
  };
  // The view is ALWAYS immediate. The "status delay" setting (if you set one) only delays the like and the save.
  const wait = Math.max(settings.minimumDelayMs, rand(cfg.delayMin, cfg.delayMax) * 1000);
  // 1) the VIEW: always immediate
  const viewJob = async () => {
    if (!todo.view) return;
    const t0 = Date.now();
    try {
      await markViewed(sock, msg, who);
      bump('viewed');
      prog.v = 1;
      stats.viewMs = Date.now() - t0;
    } catch (err) {
      fail('view', err);
    }
  };

  // ONE like try. The like moves PENDING -> SENT -> CONFIRMED / UNCONFIRMED / FAILED, and only CONFIRMED counts as a like.
  // What happens after an unanswered or failed try is decided here: another try later, or giving up after LIKE_TRIES tries.
  const attemptLike = async (reserved) => {
    const r = prog.r || (prog.r = { s: 'PENDING', n: 0 });
    if (reserved) r.res = reserved; // the day this like holds a place in (given back if it fails)
    if (r.n > 0) bump('retried');
    r.n += 1;
    r.s = 'PENDING';
    r.at = Date.now();
    r.e = r.e || pick(store.statusCfg().emojis); // the same emoji on every try: a like that did arrive is only replaced, never doubled
    js.touch();
    const sent = () => {
      if (r.s === 'PENDING') {
        r.s = 'SENT';
        js.touch();
      }
    };
    try {
      const confirmed = await likeStatus(sock, msg, who, r.e, sent);
      if (confirmed) {
        if (r.u) unbump('unconfirmed'); // an earlier try had no answer, this one did: it is not "without an answer" any more
        r.u = 0;
        r.s = 'CONFIRMED';
        prog.l = 1;
        bump('liked');
        record('like', who, true, { id, confirmed: true, state: r.s, tries: r.n });
        console.log(`❤️ Liked the status of ${num(who)} (${stats.route})${r.n > 1 ? ` (try ${r.n})` : ''}`);
        return;
      }
      r.s = 'UNCONFIRMED';
      if (!r.u) {
        r.u = 1;
        bump('unconfirmed');
      }
      record('like', who, true, { id, confirmed: false, state: r.s, tries: r.n });
      console.log(`❔ Like for ${num(who)} sent, but WhatsApp gave no answer (try ${r.n} of ${LIKE_TRIES})`);
    } catch (err) {
      r.s = 'FAILED';
      releaseLike(r.res); // nothing was accepted: the place in today's likes is given back
      r.res = null;
      record('like', who, false, { id, state: r.s, tries: r.n });
      fail('like', err);
    }
    const tooOld = !!posted && Date.now() / 1000 - posted > likeMaxAgeS();
    if (r.n >= LIKE_TRIES || tooOld) {
      prog.l = r.s === 'FAILED' ? 4 : 5; // gave up; the state (FAILED / UNCONFIRMED) stays as the honest record
      if (r.s === 'FAILED') bump('failed');
      js.touch();
      return;
    }
    scheduleRetry();
  };
  const scheduleRetry = () => {
    const delays = settings.retryDelaysMs || [20000, 120000];
    const ms = delays[Math.min(Math.max((prog.r.n || 1) - 1, 0), delays.length - 1)];
    if (id) retrying.add(id);
    const timer = setTimeout(() => slowLane(() => retryJob().catch((e) => fail('status', e))), ms);
    if (timer.unref) timer.unref();
  };
  const retryJob = async () => {
    if (id) {
      retrying.delete(id);
      inflight.add(id);
    }
    try {
      const live = store.statusCfg();
      if (!live.like || LIKE_DONE.has(prog.l)) return; // switched off, or done meanwhile: nothing to do (and nothing is forgotten)
      if (posted && Date.now() / 1000 - posted > likeMaxAgeS()) {
        prog.l = prog.r.s === 'FAILED' ? 4 : 5; // too old to be liked now
        return;
      }
      let day = null;
      if (!prog.r.res) {
        day = reserveLike(Number(live.dailyLikeLimit) || 0);
        if (!day) {
          prog.l = 2;
          bump('limited');
          return;
        }
      }
      await attemptLike(day);
    } finally {
      if (id) inflight.delete(id);
      js.touch();
    }
  };

  // 2) the LIKE and the SAVE: only here is there any waiting. Past the daily like limit there is nothing to wait for.
  const slowJob = async () => {
    let reserved = null;
    let wantLike = todo.like;
    if (wantLike) {
      const live = store.statusCfg(); // read NOW, not when the status arrived: a limit set a moment ago must count
      reserved = live.like ? (prog.r && prog.r.res) || reserveLike(Number(live.dailyLikeLimit) || 0) : null; // a place kept from before a restart is not taken twice
      if (!reserved) {
        wantLike = false;
        if (live.like) {
          prog.l = 2; // skipped because of the daily limit: it is not liked tomorrow instead
          bump('limited');
          if (likeDay.told !== likeDay.day && (likeDay.told = likeDay.day)) console.log(`ℹ️ Daily like limit (${live.dailyLikeLimit}) reached: statuses are still viewed, but not liked until tomorrow.`);
        }
      }
    }
    const wantSave = todo.save;
    if (!wantLike && !wantSave) return; // nothing left to do: no delay, no waiting place taken
    if (wait > 0) await sleep(wait);
    if (wantLike) {
      // the owner may have lowered the limit or switched liking off while this like was waiting its turn
      const live = store.statusCfg();
      if (!live.like || (Number(live.dailyLikeLimit) && likeDay.count > Number(live.dailyLikeLimit))) {
        releaseLike(reserved);
        wantLike = false;
        if (live.like) prog.l = 2;
      }
    }
    if (!wantLike && !wantSave) return;
    if (wantLike) {
      const pause = LIKE_GAP_MS - (Date.now() - likeDay.lastAt);
      if (pause > 0) await sleep(pause + Math.random() * 500);
      likeDay.lastAt = Date.now();
      if (settings.likeGapMs) await sleep(settings.likeGapMs);
      await attemptLike(reserved);
    }
    if (wantSave) {
      try {
        await saveStatus(sock, msg, normalize(sock, cfg.saveTo) || ownerChat(sock), who);
        bump('saved');
        prog.s = 1;
        record('save', who, true, { id });
      } catch (err) {
        record('save', who, false, { id });
        fail('save', err);
      }
    }
  };

  viewLane(async () => {
    try {
      await viewJob();
    } catch (e) {
      fail('status', e);
    }
    // the daily limit is already reached and nothing else is to be done: skip the slow queue completely
    const lim = Number(store.statusCfg().dailyLikeLimit) || 0;
    if (todo.like && !todo.save && lim && likeToday() >= lim) {
      prog.l = 2;
      bump('limited');
      return finish();
    }
    if (todo.like || todo.save) slowLane(() => slowJob().catch((e) => fail('status', e)).finally(finish));
    else finish();
  });
}

const likeToday = () => (likeDay.day === dayKey() ? likeDay.count : 0);

// Prints a line the moment WhatsApp SENDS a status packet to the bot, before anything is decrypted, checked or skipped.
// If a status never shows this line, WhatsApp did not send it to this device at all (nothing the bot can do);
// if it shows this line but nothing after it, the status was lost on its way through the library.
function watchPackets(sock) {
  if (!sock || !sock.ws || typeof sock.ws.on !== 'function') return;
  sock.ws.on('CB:message', (node) => {
    try {
      const a = node && node.attrs;
      if (!a || a.from !== 'status@broadcast') return;
      bump('packets');
      console.log(`📥 WhatsApp sent a status packet (from ${num(a.participant || a.participant_pn || a.participant_lid || '?')}, ${a.offline ? 'it was waiting offline' : 'live'})`);
    } catch (err) { /* only a diagnostic line */ }
  });
}
module.exports = { isOwnStatusLike, watchPackets, saveStatus, handleStatus, settings, stats, markViewed, likeStatus, likeToday, history, store: js, progressOf, LIKE_TRIES };
