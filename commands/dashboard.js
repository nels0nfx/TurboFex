const dash = require('../core/dashlink');
const dashcmd = require('../core/dashcmd');
const buttons = require('../whatsapp/buttonmode');

module.exports = {
  name: 'dashboard',
  category: 'owner',
  description: 'Open your online dashboard (sign-in link, sent here in private): dashboard / dashboard remote on / off / dashboard off / dashboard status',
  realOwnerOnly: true,
  noReact: true,
  async run({ args, reply, prefix, isGroup, config, sock, jid, msg, silent }) {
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
    if (choice === 'log') {
      const rows = require('../core/dashlog').recent(15);
      if (!rows.length) return reply('🔐 *Dashboard log*\n▸ Nothing yet. Actions from your dashboard will be listed here.');
      const clock = require('../core/clock');
      return reply(`🔐 *Dashboard log*\n${rows.map((r) => `▸ ${clock.duration(Date.now() - r.t)} ago: *${r.type}* ${r.ok ? '✅' : '⚠️'}`).join('\n')}`);
    }
    if (choice === 'groups') {
      const dg = require('../core/dashgroups');
      const word = (args[1] || '').toLowerCase();
      if (word === 'on') { dg.setOn(true); return reply('✅ *Groups are shown on your dashboard.*\n▸ Only group names and sizes are shared, never members.'); }
      if (word === 'off') { dg.setOn(false); return reply('✅ *Groups are hidden from your dashboard.*'); }
      if (word === 'hide' || word === 'show') {
        const text = args.slice(2).join(' ');
        if (!text) return reply(`⚠️ *Which group?*\n▸ Example: \`${prefix}dashboard groups hide Family\``);
        let hit = null;
        try { hit = await require('../whatsapp/groups').resolve(sock, text); } catch (err) { hit = null; }
        if (!hit) return reply('⚠️ *I could not find exactly one group with that name.*\n▸ Use more of the name.');
        dg.setHidden(hit.jid, word === 'hide');
        return reply(word === 'hide' ? `✅ *Hidden:* ${hit.name}` : `✅ *Shown:* ${hit.name}`);
      }
      return reply(`🔐 *Groups on the dashboard*\n${dg.isOn() ? '▸ *Shown:* Yes' : '▸ *Shown:* No'}\n▸ *Hidden groups:* ${dg.hiddenList().length}\n▸ *Change it:* \`${prefix}dashboard groups on\`, \`off\`, \`hide <name>\` or \`show <name>\``);
    }
    if (choice === 'off') {
      const r = await dash.unlink(config);
      if (!r.ok && r.why === 'nokey') return reply('🔐 *The dashboard is not connected.*\n▸ Nothing to switch off.');
      return reply('✅ *Dashboard disconnected.*\n▸ To connect again, link your number once more on the pairing site.');
    }
    const r = await dash.link(config);
    if (r.ok) {
      const text = `🔐 *Your dashboard*\n▸ *Open:* ${r.url}\n▸ _The link works once and expires in ${r.minutes} min. Keep it to yourself._`;
      const body = `🔐 *Your dashboard*\n▸ _The link works once and expires in ${r.minutes} min. Keep it to yourself._`;
      return buttons.reply({ sock, jid, msg, reply, silent }, { interactive: { body, nativeFlow: { buttons: [{ type: 'cta_url', text: 'Open dashboard', url: r.url }] } } }, text);
    }
    if (r.why === 'nokey') return reply(`⚠️ *Your dashboard is not connected yet.*\n▸ Update the bot, link your number once more on the pairing site, then send \`${prefix}dashboard\` again.`);
    if (r.why === 'closed') return reply(`⚠️ *The dashboard is not open yet.*\n▸ Please try again later.\n▸ _Asked: ${r.site || 'unknown'} (bot v${require('../package.json').version})_`);
    if (r.why === 'busy') return reply(`⚠️ *Too many tries.*\n▸ Wait a moment and send \`${prefix}dashboard\` again.`);
    return reply(`⚠️ *I could not reach the dashboard right now.*\n▸ Try again shortly: \`${prefix}dashboard\`\n▸ _Asked: ${r.site || 'unknown'}_`);
  },
};
