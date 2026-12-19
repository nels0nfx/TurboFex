require('./quiet'); // must come first, before the WhatsApp library loads
const fs = require('fs');
const path = require('path');
const config = require('../config');
const brand = require('./brand');
const health = require('./health');
const repair = require('./repair');
const { RESTART_CODE } = require('./restart');
const bootnote = require('./bootnote');
const { DATA } = require('./paths');

// One chat that keeps failing with real "Bad MAC" errors gets its own keys cleared and the bot restarts (at most every 3 hours).
// Only that chat is touched; all the other chats keep their keys.
function installAutoRepair() {
  const marker = path.join(DATA, 'last-repair.txt');
  repair.onChatStorm((chat) => {
    let last = 0;
    try {
      last = Number(fs.readFileSync(marker, 'utf8')) || 0;
    } catch (err) {
      last = 0;
    }
    if (Date.now() - last < 3 * 3600 * 1000) return;
    try {
      fs.mkdirSync(path.dirname(marker), { recursive: true });
      fs.writeFileSync(marker, String(Date.now()));
    } catch (err) {
      // not important
    }
    require('./flush').flushAll().catch(() => {}).finally(() => {
      const n = repair.clearChat(config.sessionDir, chat);
      bootnote.write({ type: 'repair' });
      console.log(`🛠️ One chat keeps failing to decrypt ("Bad MAC"). Cleared ${n} old key file(s) for that chat only and restarting. This is safe, you stay logged in.`);
      setTimeout(() => process.exit(RESTART_CODE), 1000);
    });
  });
}

async function start() {
  console.log(`\n⚡ Starting ${brand.botName} by ${brand.creator}...\n`);

  require('./flush').installSignals(); // every saved file is written when the host stops or restarts the bot
  process.on('unhandledRejection', (err) => console.error('Unhandled error:', err));
  let crashRestart = false;
  process.on('uncaughtException', (err) => {
    console.error('Crash prevented:', err);
    // one is survived; the same thing again and again means the bot is not healthy: restart cleanly (everything is saved first)
    if (!crashRestart && require('./crashguard').record()) {
      crashRestart = true;
      console.error('💥 Fatal errors keep happening. Restarting the bot now (your login and saved data are kept).');
      require('./restart').restartBot(1000);
    }
  });

  installAutoRepair();
  require('./memguard').start(() => { // memory is almost full and stays full: a quiet, clean restart is better than the host killing the bot
    try { require('./bootnote').write({ type: 'memory' }); } catch (err) { /* the restart matters more */ }
    require('./restart').restartBot(500);
  });

  // One bot per data folder: a second copy would overwrite the first one's saved settings and records
  if (!(await require('./lock').acquire())) {
    console.error('❌ Another copy of the bot is running with the same data folder. This copy stops so the saved data is not overwritten.');
    process.exit(1);
  }

  // Leftover temporary files of old downloads are removed now and every hour, so the disk never fills up
  const dltemp = require('./dltemp');
  dltemp.cleanStale(0);
  setInterval(() => dltemp.cleanStale(), 60 * 60 * 1000).unref();

  // Look for a new version BEFORE the bot loads
  const { autoUpdateOnStart } = require('./updater');
  const updated = await autoUpdateOnStart();
  if (updated) {
    console.log('✅ Update installed. Restarting...');
    process.exit(RESTART_CODE);
  }

  // Linking: the login comes from the pairing site (SESSION_ID). The console never asks for a number or a pairing code
  const sessionid = require('./sessionid');
  const setup = require('./setup');
  if (config.sessionIdFile) sessionid.ensureFile(config.sessionIdFile, config.pairSiteUrl); // session_id.txt is always there, ready for the ID (never overwritten)
  const restored = await sessionid.restore(config);
  if (restored === 'restored') setup.adoptLinkedNumber(config); // the number and the owner are the ones of this login
  const linkState = await setup.ensure(config);
  if (linkState && linkState.needsSession) {
    setup.waitForSession(config, restored === 'failed' ? 'failed' : 'none'); // explains what to do and waits; no connection is made
    return;
  }

  // A linked bot needs its permission pass from the pairing site (core/fleet.js). An older bot that was linked before
  // this feature existed gets one silently, using the key it already has for the user dashboard.
  const fleet = require('./fleet');
  if (linkState && linkState.linked && !fleet.hasStamp()) await fleet.obtain(config);
  const may = fleet.mayStart(!!(linkState && linkState.linked));
  if (!may.ok) {
    console.error(`❌ ${may.reason}`);
    process.exit(1);
  }

  const { startWhatsApp } = require('../whatsapp/connection');
  await startWhatsApp();
}

module.exports = { start };
