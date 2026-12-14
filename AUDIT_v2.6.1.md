# TurboFex audit (v2.6.0 reviewed, fixes in v2.6.1)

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

## Response formatting (done in v2.6.1)
Rules applied: plain, short, no filler, no decoration, honest errors (owner rules 0c P1-P6 and R1).
- Removed decoration the plain layer missed: result and title emoji, exclamation marks and filler in ping, coin, dice, wheel, love meter, ship, slots, rock-paper-scissors, fortune, age, countdown, reminder, feedback, rating, goodbye, support, level-up, welcome, rank, warnings, votes, would-you-rather, never-have-I-ever, did-you-know, random, time, alive, and the win lines of all chat games.
- Removed the "Searching YouTube..." progress message.
- Password: now sent in a code block. Before, a password containing `*`, `_` or `~` could be shown with broken bold or italics.
- Sticker error no longer names internal packages to members.
- All five translations were updated for the changed lines (about 245 keys). Lines built from pieces fall back to English only if a piece was not found.
- Result of the all-commands run: exclamation marks 25 to 9 and lines starting with an emoji 80 to 58. What is left is on purpose or content: jokes, quotes, pickup lines, hug and slap lines (the content is the feature), the default welcome and goodbye templates (admin-editable), tag-all, owner and support contact lines, and the list and menu trees.

## Open items (not changed, your decision)
- Decorative emoji remain in: `tagall`, `owner`, `support`, `setwelcome` / `setgoodbye` defaults, `wordchain`, `groupinfo` toggles, `pdf` usage. Say the word and they go too.
- `PROJECT_GUIDE.md` counts are old (it says about 205 command files and 442 commands; the bot loads 402 commands from 215 files). Convention 7 in section 6 (bold emoji titles, `▸` bullets) is superseded by the plain style in the owner file; the guide should say so.
- `README.md` command count line (312) was not re-counted.

## Testing
- Full suite, before: 1089 tests, 79 failing. After: same 79, no new failures. All 79 are environment, not code: this machine has no `node_modules` and no network, so `quickjs-emscripten` (plugin sandbox) and similar optional packages are missing. Run `npm test` on the phone or host to confirm there.
- Tests updated for the changed wording: v107, v109, v124, v161, v1601, v207, v208, v210.
