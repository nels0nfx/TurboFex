// Linking the bot. The normal way is the pairing SITE: the person links there, gets a session ID, puts it in SESSION_ID
// and starts the bot (core/sessionid.js). The bot's number and its owner come from that login, so NOTHING is asked in the console.
const fs = require('fs');
const path = require('path');
const { DATA } = require('./paths');

const FILE = path.join(DATA, 'setup.json');
const line = '==============================================';

function saveNumber(number) {
  try {
    require('./safefile').save(FILE, { number });
  } catch (err) {
    console.log('Could not save the number:', err.message);
  }
}

// is the bot already linked? (then nothing is asked)
function linkedAccount(sessionDir) {
  try {
    const creds = JSON.parse(fs.readFileSync(path.join(sessionDir, 'creds.json'), 'utf8'));
    if (creds && creds.registered) return { registered: true, number: String(creds.me?.id || '').split('@')[0].split(':')[0].replace(/\D/g, '') };
  } catch (err) {
    // no login yet
  }
  return { registered: false };
}

// questions in the console. ask() gives null when nobody can answer (no keyboard, closed, or too slow)
function apply(config, number, method) {
  config.number = number;
  config.pairingNumber = number;
  if (!config.legacyOwner) config.ownerNumber = number; // one number is both the bot and its owner
  if (method) config.pairMethod = method;
}

async function ensure(config) {
  const linked = linkedAccount(config.sessionDir);
  if (linked.registered) {
    if (!config.number && linked.number) apply(config, linked.number, '');
    return { linked: true };
  }
  return { needsSession: true }; // not linked: the pairing site is the only way (the caller explains it)
}

// A login that just came from the site decides the bot's number and its owner (also when an older login was replaced)
function adoptLinkedNumber(config) {
  const linked = linkedAccount(config.sessionDir);
  if (!linked.registered || !linked.number) return false;
  const changed = config.number !== linked.number;
  apply(config, linked.number, '');
  if (changed) saveNumber(linked.number);
  return changed;
}

const REASONS = {
  none: 'This bot is not linked to WhatsApp yet.',
  failed: 'The session ID in the file could not be used (see the message above).',
  'logged-out': 'WhatsApp logged this bot out, so its saved login was removed.',
  invalid: 'WhatsApp did not accept the saved login, so the bot needs a new one.',
};

// the instructions shown instead of any question
function helpText(config, reason = 'none') {
  const site = String(require('./siteurl').site(config.pairSiteUrl)).replace(/\/+$/, '');
  const file = path.basename(config.sessionIdFile || 'session_id.txt');
  const rule = '==============================================';
  return [
    '',
    rule,
    '  🔗 LINK THE BOT WITH A SESSION ID',
    `  ${REASONS[reason] || REASONS.none}`,
    '',
    `  1) Open the pairing site:  ${site}`,
    '  2) Link your WhatsApp number there and copy the session ID',
    '     (it looks like TFX-XXXX-XXXX-XXXX).',
    `  3) Open the file  ${file}  in the main folder of the bot`,
    '     (Files tab of your panel) and paste the ID after SESSION_ID=',
    '     Save the file.',
    '  4) RESTART the bot. Nothing is asked here in the console.',
    '',
    '  A session ID works once and expires after 5 minutes: paste it and restart right away.',
    rule,
    '',
  ].join('\n');
}

// No login and no way to get one right now: explain and wait (a restart picks up the new settings).
// The process stays alive on purpose: a host that restarts stopped bots would otherwise loop and keep asking the site.
function waitForSession(config, reason = 'none', log = console.log) {
  if (config.sessionIdFile) require('./sessionid').ensureFile(config.sessionIdFile, config.pairSiteUrl); // the file is ready to paste in
  log(helpText(config, reason));
  const again = setInterval(() => log(`ℹ️ Waiting for a session ID. ${REASONS[reason] || ''} Paste a session ID from ${config.pairSiteUrl} in ${path.basename(config.sessionIdFile || 'session_id.txt')} and restart the bot.`), 30 * 60 * 1000);
  return again;
}

module.exports = { ensure, linkedAccount, adoptLinkedNumber, helpText, waitForSession, FILE };
