// Downloads a video from a link (YouTube, TikTok, Instagram, Facebook, X and most other sites) or from a name.
const { downloadVideo, explain, loginFor } = require('../core/ytdlp');
const xmedia = require('../core/xmedia');
const cookiejar = require('../core/cookiejar');
const fs = require('fs');
const path = require('path');
const { DATA } = require('../core/paths');
const videoprep = require('../whatsapp/videoprep');

// true when the owner saved a login (cookies) for X: a post X shows only to logged-in people is then tried with that login
const hasXLogin = () => {
  try {
    return cookiejar.inspect(fs.readFileSync(path.join(DATA, 'cookies.txt'), 'utf8')).sites.some((x) => x === 'x.com' || x === 'twitter.com');
  } catch (err) {
    return false;
  }
};

module.exports = {
  name: 'dl',
  aliases: ['video', 'download'],
  category: 'download',
  slow: true,
  weight: 'medium',
  needs: [],
  description: 'Download a video from a link or a name (up to 720p): dl <link or name>. For music use play',
  async run({ sock, jid, msg, rest, reply, prefix, isOwner }) {
    if (!rest) return reply(`📥 *Video download*\n▸ Send a link or a name.\n▸ *Example:* \`${prefix}dl https://youtu.be/...\``);
    // an X / Twitter post: its own extractor first (checked file), the general downloader only when X could not be read
    if (xmedia.parse(rest)) {
      const x = await xmedia.get(rest);
      if (x.ok) {
        const caption = [x.author && `*${x.author}*`, (x.text || '').slice(0, 200)].filter(Boolean).join('\n');
        if (x.kind === 'image') return sock.sendMessage(jid, { image: x.buffer, caption }, { quoted: msg });
        // WhatsApp plays videos up to about 64 MB inline; a bigger one is sent as a file so it still arrives
        if (x.buffer.length > 64 * 1024 * 1024) return sock.sendMessage(jid, { document: x.buffer, mimetype: 'video/mp4', fileName: 'video.mp4', caption }, { quoted: msg });
        return sock.sendMessage(jid, { ...(await videoprep.prepare(x.buffer)), mimetype: 'video/mp4', gifPlayback: !!x.gif, caption }, { quoted: msg });
      }
      if (['missing', 'nomedia', 'big', 'link'].includes(x.why) && !(x.why === 'missing' && hasXLogin())) return reply(xmedia.WHY[x.why]);
    }
    try {
      const v = await downloadVideo(rest, { login: loginFor(isOwner) });
      const caption = [`🎬 *${v.title || 'Video'}*`, v.artist && `👤 ${v.artist}`, v.duration && `⏱️ ${v.duration}`].filter(Boolean).join('\n');
      if (v.ext === '.mp4') return await sock.sendMessage(jid, { ...(await videoprep.prepare(v.buffer)), mimetype: 'video/mp4', caption }, { quoted: msg });
      // another format: sent as a file so it still reaches the person
      return await sock.sendMessage(jid, { document: v.buffer, mimetype: v.mimetype, fileName: `${(v.title || 'video').slice(0, 60)}${v.ext}`, caption }, { quoted: msg });
    } catch (err) {
      console.error('dl failed:', err.message);
      const host = /facebook\.com|fb\.watch|fb\.com/i.test(rest) ? 'that Facebook link' : 'that link';
      return reply(explain(err, { isOwner, prefix, what: host })); // one shared wording for every download command
    }
  },
};
