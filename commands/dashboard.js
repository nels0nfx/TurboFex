const dash = require('../core/dashlink');
const dashcmd = require('../core/dashcmd');

module.exports = {
  name: 'dashboard',
  category: 'owner',
  description: 'Open your online dashboard (sign-in link, sent here in private): dashboard / dashboard remote on / off / dashboard off / dashboard status',
  realOwnerOnly: true,
  noReact: true,
  async run({ args, reply, prefix, isGroup, config }) {
    const choice = (args[0] || '').toLowerCase();
    if (isGroup) return reply('🔐 *Please use this in a private chat with me.*\n▸ Your sign-in link must not be shown in a group.');
    if (choice === 'status') {
      return reply(`🔐 *Dashboard*\n${dash.getKey() ? '▸ *Status:* Connected' : '▸ *Status:* Not connected'}\n${dashcmd.remoteOn() ? '▸ *Remote control:* On' : '▸ *Remote control:* Off'}\n▸ *Open it:* \`${prefix}dashboard\``);
    }
    if (choice === 'remote') {
      const word = (args[1] || '').toLowerCase();
      if (word === 'on') { dashcmd.setRemote(true); return reply('✅ *Remote control is on.*\n▸ Your dashboard can show status, update, restart and change a few settings. You are told here every time.'); }
      if (word === 'off') { dashcmd.setRemote(false); return reply('✅ *Remote control is off.*\n▸ The dashboard can no longer change this bot. Sign-in codes still arrive here.'); }
      return reply(`🔐 *Remote control*\n${dashcmd.remoteOn() ? '▸ *Remote control:* On' : '▸ *Remote control:* Off'}\n▸ *Change it:* \`${prefix}dashboard remote on\` or \`${prefix}dashboard remote off\``);
    }
    if (choice === 'off') {
      const r = await dash.unlink(config);
      if (!r.ok && r.why === 'nokey') return reply('🔐 *The dashboard is not connected.*\n▸ Nothing to switch off.');
      return reply('✅ *Dashboard disconnected.*\n▸ To connect again, link your number once more on the pairing site.');
    }
    const r = await dash.link(config);
    if (r.ok) return reply(`🔐 *Your dashboard*\n▸ *Open:* ${r.url}\n▸ _The link works once and expires in ${r.minutes} min. Keep it to yourself._`);
    if (r.why === 'nokey') return reply(`⚠️ *Your dashboard is not connected yet.*\n▸ Update the bot, link your number once more on the pairing site, then send \`${prefix}dashboard\` again.`);
    if (r.why === 'closed') return reply('⚠️ *The dashboard is not open yet.*\n▸ Please try again later.');
    if (r.why === 'busy') return reply(`⚠️ *Too many tries.*\n▸ Wait a moment and send \`${prefix}dashboard\` again.`);
    return reply(`⚠️ *I could not reach the dashboard right now.*\n▸ Try again shortly: \`${prefix}dashboard\``);
  },
};
