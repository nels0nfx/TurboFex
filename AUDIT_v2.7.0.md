# TurboFex audit (v2.6.0 reviewed, v2.7.0)

Scope: source (core, whatsapp, commands), tests, docs, packaging, and the real text the bot sends.
Method: read the code and the owner rules; ran the full test suite; ran every command (742 runs, DM and group, owner, no arguments) through the real handler with a fake socket and read the final text.

## Needs your action
1. API key in public code. `commands/medianew.js` (line 60) has a Google/Tenor API key as the fallback value. That file is excluded from hiding, so the key is readable on GitHub. Rotate the key, then set it only as the `TENOR_KEY` environment variable. Not changed here: removing the fallback would switch the GIF feature off until the variable is set.
2. Old pairing site still in the README. The code and `AGENTS.md` use `turbofex.duckdns.org` (since v2.3.2); the README and `PROJECT_GUIDE.md` still pointed to the old Render site. README links fixed. Still to review by you: the README sentence "The pairing site runs on a free host and can take up to a minute to wake up" (Render wording), and `PROJECT_GUIDE.md` section 5.
3. This ZIP is a development ZIP: it holds the private files (`OWNER_PREFERENCES.private.md`, `AGENTS.md`, ...). The push command keeps them out of Git; never upload this ZIP anywhere public.

## Checked and fine
- Technical detail (package names, "npm install", error reasons) is shown to the owner only. Members get a plain sentence (media, QR, capacity guard, command errors).
- Permission denials stay silent, as required. No command was found that answers a non-owner with a denial.
- Updates are validated before install (compile check, required files, rollback copy). No eval or shell injection found in command code; child processes use argument lists.
- No bullets (`▸`), divider lines or title emoji reach the chat in the plain style (the output layer works).
- Every command answered something or was silent by rule; none crashed.

## Response formatting
v2.6.1 removed decoration (emoji, exclamation marks, filler) from many replies. That was the wrong reading of the request, so v2.6.2 puts all of it back exactly as in v2.6.0. Kept from that work: the password is sent in a code block (a password containing `*`, `_` or `~` could be shown with broken bold or italics).
What the full run of all commands showed (742 runs): no crashes, no command silent by mistake, no bullets or divider lines in plain style, and technical detail only for the owner.
The message style is a setting: `style plain` (default; removes title emoji and bullets) or `style classic` (keeps them).

## Open items (not changed, your decision)
- Sticker error in `commands/tgsticker.js` names "sharp or ffmpeg" to members (the only member-visible package name left).
- `PROJECT_GUIDE.md` counts are old (it says about 205 command files and 442 commands; the bot loads 402 commands from 215 files). Convention 7 in section 6 (bold emoji titles, `▸` bullets) is superseded by the plain style in the owner file; the guide should say so.
- `README.md` command count line (312) was not re-counted.

## Testing
- Full suite, before: 1089 tests, 79 failing. After: same 79, no new failures. All 79 are environment, not code: this machine has no `node_modules` and no network, so `quickjs-emscripten` (plugin sandbox) and similar optional packages are missing. Run `npm test` on the phone or host to confirm there.
- Tests changed: version checks (v124, v161, v1601), the push-check fix (_unpack, siteurl, v187 and 14 files that load _unpack).

## Push check (found when the first push of v2.6.1 stopped)
`tools/obfuscate.private.js` hides the code, then runs the tests against it. 16 tests read the raw source text of files the tool hides (for example, the checks that every translated English line is still written in the bot), so they could never pass on hidden code. v2.6.0 has the same 16 failures when hidden (checked with the original ZIP), so this was not caused by the v2.6.1 changes; earlier pushes most likely skipped the check because `node_modules` was not installed.
Fix (tests only, no bot code): `tests/_unpack.js` gives tests the decoded text of hidden files inside the project; two tests were adjusted (`siteurl`, `v187`). Checked on a hidden copy: only the 79 environment failures remain, and they pass where `npm install` has been run.


## v2.6.3: features added

Already in the bot, so not added again: saving other people's statuses (`statusreply`, `statusjid`, automatic save) and picture-to-text (`ocr`, now with an AI fallback).

New commands: `alerts`, `digest`, `awayhours`, `contactrule`, `transcribe`, `webpdf`, `exportsettings`, `importsettings`. The waiting line applies only to slow commands (max 8 waiting, 5 minutes).

Things to know:
- Alerts are on by default (`alerts off` turns them off). At most one alert per kind every 3 hours.
- `webpdf` makes a text-only PDF; letters outside the Latin alphabet show as `?`.
- `importsettings` keeps the target's own API keys, saves a `settings-before-import-*.json` backup, and needs a restart to apply fully.
- Voice-to-text: max 120 s, 20 per hour, others' notes go to the owner chat only.
- Still open: a hard-coded key in `commands/medianew.js` (rotate it, then use `TENOR_KEY`).


## v2.6.4: features added and reply check

Already in the bot, so not added again: `shorten` (link shortener), `todo` (to-do list), `crypto` (live coin price). Stock prices were left out because there is no reliable free source without a key.

New commands (all owner-only except `linkcheck`, `dlmany`): `snip`, `invoice`, `followup`, `linkcheck`, `pricealert`, `cleanup`, `msgsearch`, `autobackup`, `dlmany`. A small background job (`whatsapp/housekeeping.js`) handles follow-up reminders, price alerts (checked every 5 minutes), the daily cleanup and the weekly backup.

Things to know:
- `msgsearch` is OFF until turned on. It keeps only message text (no media), up to 5000 messages for 60 days, in `data/msglog.json`.
- `cleanup` removes only old files in `data/tmp`, stopped download folders and old `settings-before-import-*` copies. Settings, sessions and chats are never touched.
- `autobackup` sends `groups.json` and `features.json` (they contain your API keys) to your own chat only.
- `linkcheck` points out warning signs; it cannot prove a link is safe.
- `invoice` is a text-only PDF; non-Latin letters show as `?`.

Reply check: every command reply was run and checked for broken formatting (unbalanced bold, raw placeholders, stray symbols). One real problem was found and fixed: the `calc` example was left unformatted because `12*(3+4)` looked like bold to the formatter. No wording or emoji was changed.


## v2.6.5: speed check

Measured on the code: 0.05 ms per chat message, 0.07 ms per command, about 1 ms for the menu; memory flat (13.7 to 13.9 MB heap) over 30000 messages from many people and groups; no blocking process calls in the message path. Only change: the `msgsearch` log is saved at most every 30 seconds. Real speed on your host depends mostly on the network, the downloader and the host's memory, not on the bot code.


## v2.6.6: replies, errors, permissions

Changed files: `core/errortext.js` (new), `core/access.js` (new), `whatsapp/handler.js`, `commands/update.js`, `commands/restart.js`, `core/ai.js`, `commands/menu.js`, `commands/list.js`, `whatsapp/botknowledge.js`, `core/lang/features-*.js` and tests.

Decision to know about: your saved rule B1 said the bot stays silent when someone lacks permission. A public bot now answers with one short line instead. Private mode (the default) is unchanged: strangers still get no reply at all. To go back to silence, remove the `denied` block in `whatsapp/handler.js`.

The update message used to promise a later message. That promise was real (the new copy sends "Update complete" after the restart), but the words were filler, so they are gone; the note after the restart still arrives.

## v2.6.7 notes
- Permissions: only two levels remain, owner and public. Commands marked admin-only now behave as owner-only. Public mode stays (the owner's answer), but management commands are never open to members.
- Shortened: pairing (start, code, entered, linked, failed, lost, timeout), status, on/off toggles, protection mode screens, status settings, antibot, antispam, chatbot, intro, setapi, privacy, help guide, AI failure message, bot-admin warning.
- Not found: the small-capital pairing title seen in a pasted message could not be reproduced from the source. `commands/server.js` still uses small capitals inside its own box. Long screens still to shorten: ytcookies, schedule, delcmd, settings.
- Leftover admin wording in a few descriptions (topwarned, delete, rank).

## v2.6.8
- Shortened server, ytcookies, schedule and settings screens; the leftover admin wording is now owner wording. No long screens known remain except per-feature help of rarely used commands.

## v2.6.9
- Global formatting standard applied in whatsapp/plain.js (plain style). Checked 806 real replies from all commands. The "powered by" watermark line keeps its small capitals (it comes from the brand file, which is not changed).

## v2.7.0
- Wording audit against the rule that each deployer is the owner and the user. Left as they are on purpose: texts about the WhatsApp group-admin rights the bot itself needs, the `admins` listing command, and the dashboard feature that lets the owner invite group admins.
