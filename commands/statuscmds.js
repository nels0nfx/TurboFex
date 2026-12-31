// WhatsApp Status settings (owner): auto view, auto like, auto save, emojis, delay and where saved statuses go
const store = require('../whatsapp/store');
const { parseDestination } = require('../whatsapp/dest');
const statusEngine = require('../whatsapp/status');
const clock = require('../core/clock');
const { DEFAULT_STATUS_EMOJIS, split: emojiList } = require('../whatsapp/statusemojis');

const base = { category: 'status', ownerOnly: true };

function toggle(name, aliases, key, label, description, note) {
  return {
    ...base, name, aliases, description,
    async run({ args, reply, prefix }) {
      const c = (args[0] || '').toLowerCase();
      if (c !== 'on' && c !== 'off') {
        return reply(`*${label}:* ${store.statusCfg()[key] ? 'ON' : 'OFF'}. \`${prefix}${name} on\` or \`off\``);
      }
      store.updateStatusCfg((s) => {
        s[key] = c === 'on';
      });
      return reply(`✅ ${label} is now *${c.toUpperCase()}*.${c === 'on' && note ? `\n${note}` : ''}`);
    },
  };
}


module.exports = [
  toggle('autoviewstatus', ['viewstatus'], 'view', 'Auto view status', 'Automatically view everybody\'s WhatsApp statuses: autoviewstatus on / off', 'Use ' + 'statusdelay to wait a little before viewing.'),
  toggle('autolikestatus', ['likestatus'], 'like', 'Auto like status', 'Automatically react to statuses with a heart or your own emojis: autolikestatus on / off', 'Choose the emojis with statusemoji.'),
  toggle('autosavestatus', [], 'save', 'Auto save status', 'Copy EVERY status to your chat (or another chat) automatically: autosavestatus on / off', 'They are sent to your own chat unless you set another with statusjid.'),
  {
    ...base,
    name: 'statusemoji',
    description: 'Emojis used for auto like: statusemoji ❤️ 🔥 😂 (any number, one is picked at random each time, reset = back to the default list)',
    async run({ rest, reply, prefix }) {
      if (!rest) return reply(`💖 Auto-like emojis: ${store.statusCfg().emojis.join(' ')}\nChange them: ${prefix}statusemoji ❤️ 🔥 😂`);
      if (rest.toLowerCase() === 'reset') {
        store.updateStatusCfg((s) => {
          s.emojis = [...DEFAULT_STATUS_EMOJIS];
          s.emojisSet = false;
        });
        return reply(`✅ Back to the default list (${DEFAULT_STATUS_EMOJIS.length} emojis).`);
      }
      const list = emojiList(rest); // no limit on how many
      if (!list.length) return reply('⚠️ I could not find any emoji in that. Example: statusemoji ❤️ 🔥 😂');
      store.updateStatusCfg((s) => {
        s.emojis = list;
        s.emojisSet = true;
      });
      return reply(`✅ Auto-like emojis: ${list.join(' ')}`);
    },
  },
  {
    ...base,
    name: 'statuslimit',
    description: 'Most statuses the bot likes per day (it keeps viewing after that): statuslimit 200, statuslimit off',
    async run({ args, reply, prefix }) {
      const cfg = store.statusCfg();
      const a = (args[0] || '').toLowerCase();
      if (!a) return reply(`*Daily like limit:* ${cfg.dailyLikeLimit || 'none'}\n▸ Liked today: ${statusEngine.likeToday()}\n▸ Change it: \`${prefix}statuslimit 200\` or \`${prefix}statuslimit off\`\n_A limit protects the account: nobody likes hundreds of statuses a day._`);
      if (['off', '0', 'none'].includes(a)) {
        store.updateStatusCfg((s) => {
          s.dailyLikeLimit = 0;
        });
        return reply('*Daily like limit is OFF.*\n_Liking a very large number of statuses can get the account limited by WhatsApp._');
      }
      const n = parseInt(a, 10);
      if (!Number.isFinite(n) || n < 1 || n > 5000) return reply(`⚠️ Use a number between 1 and 5000, e.g. ${prefix}statuslimit 200`);
      store.updateStatusCfg((s) => {
        s.dailyLikeLimit = n;
      });
      return reply(`✅ The bot will like at most *${n}* statuses per day.`);
    },
  },
  {
    ...base,
    name: 'statusdelay',
    description: 'Wait before viewing/liking a status: statusdelay 5 (5 seconds), statusdelay 3 10 (random 3-10 s), statusdelay off',
    async run({ args, reply, prefix }) {
      const cfg = store.statusCfg();
      if (!args[0]) {
        const d = cfg.delayMax > cfg.delayMin ? `${cfg.delayMin}-${cfg.delayMax} seconds (random)` : cfg.delayMin ? `${cfg.delayMin} seconds` : 'none (instant)';
        return reply(`⏱️ Status delay: *${d}*\nChange it: ${prefix}statusdelay 5  or  ${prefix}statusdelay 3 10  or  ${prefix}statusdelay off`);
      }
      if (['off', '0', 'none'].includes(args[0].toLowerCase())) {
        store.updateStatusCfg((s) => {
          s.delayMin = 0;
          s.delayMax = 0;
        });
        return reply('✅ Statuses are handled instantly.');
      }
      const a = parseFloat(args[0]);
      const b = args[1] != null ? parseFloat(args[1]) : a;
      if (![a, b].every((n) => Number.isFinite(n) && n >= 0 && n <= 600)) return reply('⚠️ Use seconds between 0 and 600, e.g. statusdelay 5 or statusdelay 3 10');
      store.updateStatusCfg((s) => {
        s.delayMin = Math.min(a, b);
        s.delayMax = Math.max(a, b);
      });
      return reply(a === b ? `✅ I will wait ${a} seconds before handling a status.` : `✅ I will wait a random ${Math.min(a, b)}-${Math.max(a, b)} seconds.`);
    },
  },
  {
    ...base,
    name: 'savestatus',
    aliases: ['statusreply', 'savereply', 'replysave'],
    description: 'Save a status when you like (react to) it: savestatus on / off (it goes to the chat from statusjid)',
    async run({ args, reply, prefix }) {
      const words = args.map((w) => w.toLowerCase());
      const reply2 = words[0] === 'reply'; // two separate switches: like and reply
      const c = words[0] === 'reply' || words[0] === 'like' ? words[1] : words[0];
      const cfg = store.statusCfg();
      const where = cfg.saveTo || 'your own chat';
      if (c !== 'on' && c !== 'off') {
        return reply(`📥 *Save a status*\n*When you like it:* ${cfg.saveOnLike ? 'ON' : 'OFF'}\n*When you reply "save":* ${cfg.replySave ? 'ON' : 'OFF'}\n\n▸ \`${prefix}savestatus like on\` / \`off\`\n▸ \`${prefix}savestatus reply on\` / \`off\`\n▸ Choose where with \`${prefix}statusjid\``);
      }
      store.updateStatusCfg((s) => {
        if (reply2) s.replySave = c === 'on';
        else s.saveOnLike = c === 'on';
      });
      if (reply2) return reply(c === 'on' ? `✅ *Replying "save" to a status now saves it.*\n▸ Saved statuses go to ${where}.` : '✅ Replying "save" to a status no longer saves it.');
      return reply(c === 'on' ? `✅ *Liking a status now saves it.*\n▸ Saved statuses go to ${where} (change it with \`${prefix}statusjid\`).\n▸ WhatsApp only gives the bot the statuses of people saved as contacts.` : '✅ Liking a status no longer saves it.');
    },
  },
  {
    ...base,
    name: 'statusjid',
    description: 'Where saved statuses are sent: statusjid here / me / a number / a group (number from gjids)',
    async run({ sock, jid, rest, reply, prefix }) {
      const cfg = store.statusCfg();
      if (!rest) return reply(`📥 Saved statuses go to: ${cfg.saveTo || 'your own chat (default)'}\nChange: ${prefix}statusjid here | me | 27821234567 | 3 (group number from ${prefix}gjids)`);
      const d = await parseDestination(sock, rest, jid);
      if (d.error) return reply('⚠️ I could not find that chat. Use here, me, a phone number, a group id, or a group number from gjids.');
      store.updateStatusCfg((s) => {
        s.saveTo = d.jid;
      });
      return reply(d.jid ? `✅ Saved statuses will go to ${d.name || d.jid}` : '✅ Saved statuses go to your own chat again.');
    },
  },
  {
    ...base,
    name: 'statusinfo',
    description: 'Show all status settings',
    async run({ reply }) {
      const s = store.statusCfg();
      const st = statusEngine.stats;
      // The last likes, with what WhatsApp answered for each. WhatsApp itself shows the owner nothing when the account has
      // read receipts off, so this is where the owner sees that a like went through.
      const likes = statusEngine.history(60).filter((h) => h.action === 'like').slice(0, 6);
      const recent = likes.length
        ? `\n\n*Last likes*\n${likes.map((h) => `${!h.ok ? '❌ failed' : h.confirmed === false ? '❔ sent, no answer' : '✅ confirmed'} · @${h.who} · ${clock.stamp(h.at)}`).join('\n')}`
        : '';
      const delay = s.delayMax > s.delayMin ? `${s.delayMin}-${s.delayMax}s random` : s.delayMin ? `${s.delayMin}s` : 'none';
      const on = (v) => (v ? 'ON' : 'OFF');
      const bad = [st.rejected && `refused ${st.rejected}`, st.unconfirmed && `no answer ${st.unconfirmed}`, st.errors && `problems ${st.errors}${st.lastError ? ` (last: ${st.lastError})` : ''}`].filter(Boolean);
      await reply(
        `*Status settings*\n` +
          `*View:* ${on(s.view)} · *Like:* ${on(s.like)} · *Save:* ${on(s.save)}\n` +
          `*Likes today:* ${statusEngine.likeToday()}/${s.dailyLikeLimit || '∞'} · *Delay:* ${delay} · *Saved to:* ${s.saveTo || 'your own chat'}\n` +
          `*Since start:* received ${st.seen}${st.last ? ` (last ${clock.stamp(st.last)})` : ''}, viewed ${st.viewed}, liked ${st.liked}, saved ${st.saved}` +
          `${bad.length ? `\n*Trouble:* ${bad.join(', ')}` : ''}` +
          `${st.ownView ? `\n*Seen mark for your phone:* ${st.ownView}` : ''}` +
          `${st.viewMs != null ? `\n*View took:* ${st.viewMs} ms` : ''}` +
          `${st.lagSec != null ? `\n*Last status reached the bot:* ${st.lagSec}s after it was posted` : ''}` +
          recent +
          (st.seen ? '' : `\n_No status yet. WhatsApp only sends statuses of people saved as contacts on the bot's phone._`)
      );
    },
  },
];
