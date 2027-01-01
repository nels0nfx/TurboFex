<div align="center">

# ⚡ TurboFex v3.9.10

**A multi-purpose WhatsApp bot (Baileys) that you deploy yourself: downloads, AI chat, tools, stickers, games, automation and group management.**

[![Join the channel](https://img.shields.io/badge/WhatsApp-Join%20Channel-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://whatsapp.com/channel/0029VbDpuKM8qIzkoQscOE2w)
[![Support group](https://img.shields.io/badge/Telegram-Support%20Group-26A5E4?style=for-the-badge&logo=telegram&logoColor=white)](https://t.me/+7PwU2Vo9czE1NTRk)
[![Pair your bot](https://img.shields.io/badge/Pair-Your%20Bot-black?style=for-the-badge&logo=github&logoColor=white)](https://turbofex.duckdns.org)

![Node.js](https://img.shields.io/badge/Node.js-20+-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Platform](https://img.shields.io/badge/Platform-Multi--Device-blue?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)

</div>

---

TurboFex is a general-purpose WhatsApp bot. You deploy your own copy and you are its owner. It downloads media, chats with AI, makes stickers, offers tools and games, automates your WhatsApp, and can also manage groups (protection, welcome messages, moderation).

<!-- counts: 239 commands, 13 categories -->
When you set the bot to public, everybody who messages it can use **239 commands in 13 categories**. You, the owner, have more: settings, diagnostics and all management commands. Send `.menu` to see them all.

> ⚠️ **Please read:** WhatsApp does not officially allow bots, and a number used for a bot can be banned.
> Use a **spare number** for the bot, never your main one.

---

## What it can do ✨

| | |
|---|---|
| 🎮 **Games and fun** | Wordle, hangman, trivia, tic-tac-toe, connect four, slots, riddles, quizzes, jokes, truth or dare, and more |
| 🌐 **Languages** | English, French, Spanish, Portuguese, Arabic and Indonesian. The bot owner picks one with `.language`, or the bot chooses by the country code of its number. The menu, help, group commands and group protection messages are translated; the rest is being added step by step and stays in English until then. |
| 🧰 **Tools** | Weather, dictionary, Wikipedia, currency, translation, QR codes, calculator, reminders, timers, notes and to-dos |
| 🎨 **Media** | Stickers, picture editing, audio and video effects, downloads (`.play`, `.dl`, `.tiktok`, `.ig`) and PDFs (`.pdf`). Some of these need extra tools on the computer or host that runs the bot; if one is missing, the bot says the feature is not available. |
| 👥 **Group management** | Welcome and goodbye messages, rules, warnings, kick / promote / demote, open and close the group, tag everyone, polls, giveaways, scheduled messages, birthdays, chat levels (`.rank`, `.top`) |
| 🛡️ **Protection** | Anti-link, banned words, anti-spam, anti-bot, anti-raid, slow mode, verification questions for new members. All of them are **off until you, the owner, switch them on**. |

The exact list is always in `.menu` and `.list`.

---

## Get started 🚀

You need a WhatsApp number for the bot and a place where the bot can keep running (a hosting panel or a computer that stays on).

1. **Get the bot.** Download the *hosting ZIP* (`TurboFex-hosting-...zip`) from the **Releases** page of https://github.com/nels0nfx/TurboFex and upload it to your host.
   Do not use the green *Code > Download ZIP* button: it adds an extra folder and the host cannot start the bot.
2. **Link your WhatsApp.** Open the pairing site and follow its steps. In WhatsApp go to *Linked devices > Link a device*. If the pairing code is not accepted, use the **QR code** option. At the end the site gives you a **session ID** like `TFX-K7M2-9QXA-4BNP`.

   | Platform | Link |
   |---|---|
   | 🔗 Pairing site | https://turbofex.duckdns.org |

3. **Give the ID to the bot.** Open `session_id.txt` (it is in the main folder of the ZIP), paste the ID after `SESSION_ID=`, save, and **start the bot straight away**.
4. **Try it.** Send **`.ping`** to the bot in a private chat, then **`.help`**. For group features, add the bot to a group and make it a group admin in WhatsApp.

**Good to know about the session ID**
- It works **once** and **expires after 5 minutes**, so paste it and start right away. If it expired, link again on the site and use the new ID.
- After the first successful start the bot keeps its login, so you do not need the ID again.
- The pairing site runs on a free host and can take up to a minute to wake up.
- Never share your session ID or pairing code with anyone.
- The number you link becomes the bot's number **and its owner**.

---

## Hosting guides ☁️

TurboFex is plain Node.js (version 20 or newer). It runs on a phone, a VPS, a hosting panel, Docker, or a normal computer. Pick one and open its guide.
Every guide ends the same way: paste your session ID in `session_id.txt` and start the bot.

**Keep your settings and login if your host deletes files:** add your own database (Supabase, Neon, MongoDB or MySQL). See [DATABASE.md](DATABASE.md).

<details>
<summary><b>📱 Termux (Android phone)</b></summary>

1. Install **Termux** from F-Droid (the Play Store version is old and no longer updated).
2. In Termux: `pkg update && pkg upgrade`, then `pkg install nodejs-lts git ffmpeg unzip nano`.
3. Allow Termux to read your downloads: `termux-setup-storage`.
4. Unpack the bot: `unzip ~/storage/downloads/TurboFex-hosting-*.zip -d ~/TurboFex` then `cd ~/TurboFex`.
5. Install it: `npm install`.
6. Open the session file, paste the session ID after `SESSION_ID=`, save (`Ctrl+O`, `Enter`, `Ctrl+X`): `nano session_id.txt`.
7. Start: `npm start`.

To keep it running when the screen is off: run `termux-wake-lock`, turn off battery optimisation for Termux in Android settings, and start the bot inside `tmux`
(`pkg install tmux`, then `tmux new -s bot`, `npm start`, and leave with `Ctrl+B` then `D`). Or use pm2: `npm install -g pm2` then `pm2 start ecosystem.config.js`.

*Termux note:* Termux has its own variable called `PREFIX`. TurboFex ignores it. To change the command symbol use `BOT_PREFIX=!` (or `.setprefix` in the chat).

</details>

<details>
<summary><b>🖥️ VPS or Linux server (Ubuntu, Debian)</b></summary>

1. Install the tools: `sudo apt update && sudo apt install -y git ffmpeg unzip curl`.
2. Install Node.js 20 or newer (for example `curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -` then `sudo apt install -y nodejs`). Check with `node -v`.
3. Upload the hosting ZIP to the server, then `unzip TurboFex-hosting-*.zip -d ~/TurboFex && cd ~/TurboFex && npm install`.
4. Paste the session ID in `session_id.txt` (`nano session_id.txt`) and test: `npm start`. Stop with `Ctrl+C` once it works.
5. Keep it running forever, with **one** of these:
   - **pm2:** `sudo npm install -g pm2`, then `pm2 start ecosystem.config.js`, `pm2 save`, `pm2 startup` (run the command it prints). Log: `pm2 logs turbofex`.
   - **systemd:** edit `hosting/turbofex.service` (your user name and folder), copy it to `/etc/systemd/system/`, then `sudo systemctl enable --now turbofex`. Log: `journalctl -u turbofex -f`.

</details>

<details>
<summary><b>🐳 Docker</b></summary>

1. Install Docker and Docker Compose on the server.
2. Unpack the hosting ZIP, open the folder, and create a file called `.env` with your settings: `SESSION_ID=TFX-XXXX-XXXX-XXXX` (and optionally `TIMEZONE=Africa/Lagos`, `BOT_PREFIX=.`). Auto like skips statuses older than 3 hours (they are still viewed); `STATUS_LIKE_MAX_HOURS=6` changes that, up to 24.
3. Start: `docker compose up -d --build`. Log: `docker compose logs -f`.
4. The login and the settings are saved in the `data`, `session` and `accounts` folders next to `docker-compose.yml`, so they survive a rebuild.
5. The bot can update itself, but inside Docker that only lasts until the container is rebuilt. For Docker, switch it off with `.autoupdate off` and update by unpacking a newer ZIP and running `docker compose up -d --build` again.

</details>

<details>
<summary><b>🎛️ Hosting panels (Pterodactyl and similar)</b></summary>

1. Create a server with a **Node.js 20 or newer** egg, then upload the hosting ZIP in the file manager and unzip it so that `index.js` is in the main folder.
2. Set the startup command to `npm start` (or `node index.js`) and let the panel run `npm install`.
3. Open `session_id.txt` in the file manager, paste the session ID, save, and start the server. If your panel has a *Variables* page, you can set `SESSION_ID` there instead.

</details>

<details>
<summary><b>🌐 Web-service hosts (Render, Railway, Koyeb, Heroku and similar)</b></summary>

1. Deploy the repository or the unpacked ZIP. Build command: `npm install`. Start command: `npm start` (a `Procfile` is included).
2. Add the variable `SESSION_ID` with your session ID (a host without file access cannot edit `session_id.txt`).
3. These hosts give the bot a `PORT`. TurboFex then opens a tiny status page on it (it only says that the bot is running; no numbers, no chats), so the host does not stop the bot for having no open port.
4. **Important:** many of these plans wipe the disk on every restart or deploy, and some put free apps to sleep. If the disk is wiped, the bot loses its login and needs a new session ID each time. Use a plan with a **persistent disk or volume**, mounted on the `data` and `session` folders, and a plan that does not sleep.

</details>

<details>
<summary><b>💻 Windows or Mac</b></summary>

Install Node.js (LTS) and Git, unpack the ZIP, open a terminal in the folder, run `npm install`, paste the session ID in `session_id.txt`, and run `npm start`. Install `ffmpeg` if you want the sticker, audio and video commands.

</details>

The bot checks for a new version when it starts and puts the old one back if an update breaks it. Nothing can promise it never stops: the host, the network and WhatsApp can all interrupt it,
which is why pm2, systemd or Docker's `restart: unless-stopped` are worth setting up on a server.

---

## Using the bot 💬

Every command starts with a symbol, called the *prefix*. The default is a dot: `.ping`.

| Send | What you get |
|---|---|
| `.help` | A short guide for beginners |
| `.menu` | All commands, by category |
| `.menu group` | One category with a description of each command |
| `.menu kick` | Help for one command: who can use it and where |
| `.list` | Every command with its description |
| `.help ask <question>` | Ask the AI about the bot, for example `.help ask how do I make a sticker` |

If you leave something out, the bot tells you what is missing and shows an example. For instance, `.weather` alone explains that it needs a city and shows `.weather Lagos`.

**Who can use what**

| Who | Can use |
|---|---|
| 👑 **You, the owner** (the person who deployed the bot) | Everything: settings, diagnostics and every management command, including group commands such as kick, warn, open, close and welcome. In a group, the bot itself must be a WhatsApp group admin to remove people, delete messages or change group settings. |
| 🙋 **Everyone else** (only when the bot is in *public* mode) | The normal commands: downloads, AI, tools, games and fun |

If someone is **not allowed** to use a command: in public mode the bot answers once a minute with "Bot owner only."; in private mode it does not answer at all.

**Public and private mode**

| Mode | What happens |
|---|---|
| 🔒 **Private** (default) | Only the owner can use commands. Group protections, running games and auto-replies still work. A few member commands stay open (`.rank`, `.top`, `.rules`, `.birthday`, `.feedback`, `.roast`). |
| 🌍 **Public** | Everybody can use the normal commands. Management commands stay with the owner. |

The owner switches with `.mode public` or `.mode private`.

---

## More features 🧩

<details>
<summary><b>🔌 Plugins</b></summary>

Plugins add extra commands made by other developers. Each one runs in a sealed sandbox: it cannot read your files, passwords or other plugins. Plugins need Node.js 22 or newer; on older versions TurboFex works as usual without them.

1. Send `.plugin store` to see the plugins in the TurboFex store, then `.plugin install <name>`. The bot shows what the plugin asks for and gives you a code.
2. Send `.plugin confirm <code>`. The plugin's commands now appear in the menu inside their normal category, each marked with 〔P〕. A plugin can choose its category with an optional `"category"` line in its manifest, and you can move any plugin yourself with `.plugin category <name> <category>`.

If you mistype a command, TurboFex says what it thinks you meant (the owner answers `yes` or `no`), `.again` repeats your last command, and a command that keeps failing rests for a few minutes by itself.

Some plugins come with the bot. TurboFex adds them for you (new bots and every update), they cannot be removed, and they are either already on or waiting for you to switch them on with `.plugin enable <name>`. A plugin you added yourself can be switched off with `.plugin disable <name>` or removed with `.plugin remove <name>`.

`.plugin doctor` shows how every plugin is doing. If a plugin is withdrawn from the TurboFex store, your bot removes it by itself within about 10 minutes and tells you. `.plugin off` removes every plugin command at once. Inside a group, `.plugin groups <name> deny` turns a plugin off for that group only.

</details>

<details>
<summary><b>👥 Several accounts on the same server</b></summary>

You can run more than one WhatsApp number (more than one bot) from the same folder. Each account is its own bot with **its own login, settings and data**; nothing is shared, so they cannot overwrite each other.

**The easiest way: use commands from your main bot.** `.addbot TFX-XXXX-XXXX-XXXX shop` adds a bot. `.bots` lists them, `.stopbot shop` and `.startbot shop` turn one off and on, `.relinkbot shop TFX-...` gives it a new session ID and `.removebot shop` deletes it and all its files.

**Or by file: add the next session ID to `session_id.txt`.** Keep the line that is already there and put the new session ID on a **new line below it**:

```
SESSION_ID=TFX-K7M2-9QXA-4BNP
SESSION_ID=TFX-AB2C-DE3F-GH4J
shop=TFX-ZZ22-3344-5566
```

Save the file. The bot sees the new ID and **creates the account by itself** (its folder `accounts/<name>/`, its own login and settings) and starts it, without touching the accounts that already run.
A line like `shop=TFX-...` gives the account that name; without a name it is called `account2`, `account3` and so on. The first line stays your main bot (it keeps its old `data/` and `session/`). Each account then remembers its login, so
you can delete its line later and it keeps running. Old or expired IDs are best removed from the file. A host that cannot edit files can put several IDs in the `SESSION_ID` variable, separated by commas.
(A file with just **one** new ID still replaces the login of the bot, the way it always did. Only a second ID adds an account.)

**The manual way** (to choose names, prefixes and time zones):

1. Copy `accounts.example.json` to **`accounts.json`** and list your accounts:
   ```json
   { "accounts": [ { "name": "main" }, { "name": "shop", "prefix": "!", "timezone": "Africa/Lagos" } ] }
   ```
   (No file access? Set the variable `ACCOUNTS=main,shop` instead.) A name is 1 to 20 letters, digits, `-` or `_`. Options per account: `prefix`, `timezone`, `number`, `sessionId`, and `"enabled": false` to switch one off for now.
2. The account called **`main`** keeps using the old places (`data/`, `session/`, `session_id.txt`), so a bot that already runs does not have to be linked again. Every other account gets its own folder `accounts/<name>/`
   with its own `session_id.txt`, created when you start the bot.
3. **Link each number on the pairing site**, one at a time, and paste each session ID in that account's own file (`accounts/shop/session_id.txt`), or set the variable `SESSION_ID_SHOP` (the name in capital letters).
4. Start the bot as usual (`npm start`). The log lines start with the account name, for example `[shop] ...`. If one account has a problem, the others keep running.
5. Updates: the first account in the list updates the shared program files, then **all accounts restart together**.
6. Every account uses its own memory. Start with one or two accounts on a small server or phone and add more only if it stays fast.

To remove an account, take it out of the list; its folder `accounts/<name>/` is kept until you delete it yourself.

</details>

<details>
<summary><b>👑 Owner shortcuts</b></summary>

- **Save a status by replying "save" to it.** Always on, no setup: reply to anybody's status with the word *save* (from your phone) and it is saved and sent to your own chat, or to the chat you choose with `.statusjid`. Nothing is sent or reacted in the chat where you replied.
- **Save a status by liking it.** Send `.savestatus on` and reacting to somebody's status (from your phone) saves it the same way. Switch it off with `.savestatus off`.
- **Sticker commands.** Reply to any sticker with `.setstickercmd vv`. When *you* send that sticker as a reply to a view-once message, the bot opens it **silently** (no answer, no reaction in the chat) and sends it to your view-once chat. Other commands work too (`.setstickercmd ping`) and answer normally. `.stickercmds` lists them, `.delstickercmd` removes one. Only you can use them.
- **Where copies go.** `.viewoncejid`, `.deletejid` and `.editjid` choose the chat that gets the copy of view-once, deleted and edited messages. Besides *me*, *here*, a number or a group, you can say **`chat`**: the copy is then sent to the chat where it happened. Everybody in that chat will see it.

</details>

---

## Good to know 📌

- **Protections are off by default.** You switch them on one by one, for example `.antilink delete` or `.welcome on`.
- **For anything that changes a group, the bot must be a group admin** in WhatsApp.
- **Link previews:** the bot tries to add a preview card to messages with a link. It depends on the website, so some links will not show one. The owner can turn it off with `.linkpreview off`.
- **Statuses:** WhatsApp only gives the bot the statuses of people saved as contacts on the bot's phone.
- **Anti-delete, anti-edit and view-once saving** can only save messages the bot saw before they changed, and should only be used for messages sent to you.
- **Lookups** (weather, dictionary, Wikipedia, currency, translation) use free public services, which can be slow or busy. If one does not answer, try again in a moment.
- **Downloads:** only download content you have the right to.
- **Backups:** while the bot is running it keeps a copy of its WhatsApp login every day (the last 3 copies) in its own `data` folder, and it can restore from them if the login file is damaged. These copies are never sent over WhatsApp.
- **Reconnecting and updates:** if the connection drops, the bot tries to reconnect by itself.

---

## Help and community 🤝

| | |
|---|---|
| 💬 Support group (Telegram) | https://t.me/+7PwU2Vo9czE1NTRk |
| 📣 Telegram channel | https://t.me/+e89lCBU2wLpjNWNk |
| 🟢 WhatsApp channel | https://whatsapp.com/channel/0029VbDpuKM8qIzkoQscOE2w |
| 💻 Source code and releases | https://github.com/nels0nfx/TurboFex |

Developers: the project is plain Node.js (CommonJS, no build step). `npm test` runs the tests in `tests/`.

---

<div align="center">

**TurboFex** is made by Nelson Fx (Trinity Flow). Released under the MIT license.

</div>

## AI answers (v2.6.0)
The `ai` command and the chatbot search the web by themselves when a question needs current facts (news, prices, scores, latest versions, "today", "now"). This needs no extra key: it reads public search feeds (Bing, Google News, DuckDuckGo). The real date and time come from the bot's clock, so set `TIMEZONE` (for example `Africa/Lagos`). Answers that used the web end with their source links. If search is down the answer says so.

To test the AI's web search on your server: `node tools/ai-search-check.js` (add `--ask` to also ask the real AI model). It shows, for each question, which search services answered and what reached the model. The bot's console also prints one `AI search | ...` line per searched question.

## Private posts (v2.6.0)
A private post can only be opened by a logged-in account that is allowed to see it. Export a cookies.txt from a browser where a spare account is logged in (for a private account, one that follows it) and send it to the bot with `.ytcookies` as the caption. Do it once per site (Instagram, Facebook, TikTok, X); sites are kept side by side. `.ytcookies` lists the saved sites, `.ytcookies remove instagram` removes one.

## Backups (v2.6.0)
`sh tools/backup.sh` copies the bot's login (`session`), its settings (`data`) and its private settings file into `~/turbofex-backups` (newest 14 kept). For a nightly backup add this line with `crontab -e`: `0 3 * * * sh $HOME/turbofex/tools/backup.sh >/dev/null 2>&1`. The backups hold the bot's login, so keep them private.

To test the AI's research on your server with the real internet: `node tools/ai-research-check.js` (it needs an AI key). It runs ten standard questions and the follow-ups and shows the plan, every search and store lookup, the sources found and the final answer.

## Measuring the AI (v2.6.0)
`node tools/ai-audit.js` tests every model your keys can use and says what to change. `node tools/ai-benchmark.js --mode legacy` and `--mode new` run the same 45 questions (15 categories) the old way and the new way; `node tools/ai-benchmark.js --compare before.json after.json` shows the difference. Add `--only gemini` or `--only groq` to compare models fairly.
