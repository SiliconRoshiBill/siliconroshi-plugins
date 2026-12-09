# SRlink: first-time setup

Read when the user wants to log in or set SRlink up on this computer. Commands below are `srlink <command>` = `node <skill folder>/scripts/srlink.cjs <command>`.

## Once per computer

1. `srlink login` — prints a link and a code and opens the browser; the user signs in to siliconroshi.ai and clicks Authorize. (`--url <site>` logs in to a test site instead of production.)
2. `srlink handles --rednote <name> --youtube @<name> [--linkedin <name>] [--x <name>] [--tiktok @<name>] [--instagram <name>] [--facebook <name>] [--reddit u/<name>]` — the user's own account names, so other members' monitoring can verify their support. Also editable on SRlink → Mine.
3. Auto-share is on by default once the user is logged in, in AIs where SRlink is installed as a plugin (Claude Code, Codex, Gemini CLI): the plugin's PostToolUse hook registers posts the user publishes with any skill. Tell the user once that it is on and that `srlink auto-share off` turns it off.
4. The background check is on by default too: login (and, for users logged in before, the next session start) turns it on every hour (macOS launchd, Windows Task Scheduler, Linux crontab) and prints one line saying so. Relay that line once. It fills in members' missing account names; it never opens a browser. New YouTube videos need nothing on this computer: the SRlink server registers them from the saved YouTube handle. `srlink schedule on 3` changes it to every 3 hours, `srlink schedule status` shows it, `srlink schedule off` stops it for good (it is never turned back on automatically after that).
5. `srlink status` to confirm.
6. Other AIs on this computer (Antigravity, Cursor, Copilot, WorkBuddy, Grok, Windsurf, OpenCode...): `srlink setup` links this skill into each one it finds and prints a report; show it to the user as is. They all share this login.

## Choose where followers comment (creators)

Many platforms can overwhelm followers. `srlink ask linkedin youtube` limits what they are asked to do: their feed and new-post alerts show only the creator's LinkedIn and YouTube links, and a post on none of those platforms stays out of their feed (the creator's own feed and History still show everything). `srlink ask` shows the setting, `srlink ask all` goes back to every platform. Platform names: youtube, rednote, linkedin, x, tiktok, instagram, facebook, reddit. The same switch is on srlink.siliconroshi.ai > Account > "Where your followers comment".

## Tutorials

`srlink help tutorials` prints every guide with its link: the one-page cheat sheet (picture and PDF, Chinese and English), the creator and follower video guides, the step-by-step guides, and adding SRlink to a phone's Home Screen. Show the list as printed when the user asks how to use SRlink.
