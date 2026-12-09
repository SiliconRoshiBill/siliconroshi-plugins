# SRlink Plugin for Claude Code, Codex, Gemini CLI and any AI with skills

Part of the SiliconRoshi plugin marketplace (`SiliconRoshiBill/siliconroshi-plugins`). If you already added that marketplace, `/plugin install srlink@siliconroshi` is all you need.

SRlink is SiliconRoshi's member network. Members register the posts they publish (YouTube, Rednote, X, LinkedIn, TikTok, Instagram, Facebook, Reddit), read each other's posts in the SRfeed, and support each other with comments (SRlink counts comments only, 1 point each in SRscore; likes are not tracked). This plugin lets you do all of that from Claude Code, Codex or Gemini CLI. All three share one login and settings in `~/.srlink/`.

It bundles:

- **`srlink` skill**: log in, register your posts, read the SRfeed with comment drafts, and check which members supported your posts. Triggers on "SRlink", "SRfeed", "share to SRlink", "check comments", or right after you publish a post.
- **`srlink` CLI** (`skills/srlink/scripts/srlink.cjs`, plain Node 18+, no dependencies): the skill calls it for you.
- **Auto-share hook** (`hooks/hooks.json`): on by default once you log in. See below.

## Install

```bash
claude plugin marketplace add SiliconRoshiBill/siliconroshi-plugins
claude plugin install srlink@siliconroshi
```

Open a new Claude Code session afterwards.

Codex:

```bash
codex plugin marketplace add SiliconRoshiBill/siliconroshi-plugins
codex plugin add srlink@siliconroshi
```

Gemini CLI:

```bash
gemini extensions install https://github.com/SiliconRoshiBill/siliconroshi-plugins
```

Open a new session in that agent afterwards.

Antigravity, Cursor, GitHub Copilot, WorkBuddy, Grok, Windsurf, OpenCode (skill only, no hook):

```bash
git clone --depth 1 https://github.com/SiliconRoshiBill/siliconroshi-plugins.git ~/.srlink/src
node ~/.srlink/src/skills/srlink/scripts/srlink.cjs setup
```

`setup` copies the skill to `~/.srlink/skill` and links it into each AI's skills folder; AIs with the plugin keep the plugin, so the skill never shows twice. `srlink skill link <folder>` adds an AI it does not know; `srlink skill remove [--dry-run]` takes the links out. A plugin install refreshes the shared copy at each session start.

What differs between agents:

- Browser steps (publishing, reading comments, checking Rednote / LinkedIn / X / TikTok / Instagram / Facebook / Reddit posts) need a tool that drives your logged-in Chrome: Claude in Chrome in Claude Code, the Chrome plugin in Codex. Without one, the agent asks you to open the page.
- AIs with only the skill have no auto-share hook: the skill registers each post as the last publish step.

## First run

Ask your agent "log in to SRlink", or run the steps yourself (`<plugin>` is the installed plugin folder; the agent fills it in):

1. `node <plugin>/skills/srlink/scripts/srlink.cjs login` prints a link and a code and opens your browser. Sign in at siliconroshi.ai and approve. A token is saved to `~/.srlink/config.json` (mode 600).
2. `srlink handles --rednote <name> --youtube @<name> [--linkedin <name>] [--x <name>] [--tiktok @<name>] [--instagram <name>] [--facebook <name>] [--reddit u/<name>]` saves your own account names, so other members can verify your support.
3. Auto-share is on by default; `srlink auto-share off` turns it off (see below).
   New public YouTube videos are registered by the SRlink server itself, every 10 minutes, from your channel's public feed: nothing runs on your computer for that. A small background check (on by default, every hour) still fills in members' missing account names. `srlink schedule off` stops it for good; `srlink schedule on [hours]` changes the interval.
4. `srlink status` to confirm.

5. Creators: `srlink ask linkedin youtube` asks followers to comment only on those platforms (too many platforms overwhelm them); `srlink ask all` resets. Same switch on srlink.siliconroshi.ai > Account.

`srlink help` lists every command; `srlink help <command>` shows its usage and examples; `srlink help tutorials` lists the cheat sheet, video guides and step-by-step guides with links.

Other commands: `share`, `feed`, `mine`, `mark`, `observed`, `log`, `logout`. `login --url <site>` points at a test server; the default is https://www.siliconroshi.ai.

## When your posts reach SRlink

Most of it happens by itself. Say **"SRlink sync"** to your agent whenever you want everything brought up to date right now.

| What | When it is registered |
|---|---|
| A new public YouTube video (also a scheduled one, once it is public) | By itself, within about 10 minutes, from the SRlink server; your computer can be off |
| A post you publish in an agent session (any platform) | Right away, by the auto-share hook |
| A post you scheduled on LinkedIn, X, Rednote, TikTok, Instagram, Facebook or Reddit | Once it is out: your agent shares it when it goes live (for example when it writes the first comment), or you hand the link in at srlink.siliconroshi.ai |
| Anything still missing | When you say "SRlink sync" |

SRlink registers a post once it is out; it keeps no scheduled posts. Reminders for a scheduled post come from the tool you scheduled it with. Nothing drives your browser in the background.

"SRlink sync" (`srlink sync`) fills in members' missing account names, then has the agent look in your Chrome for comments to match.

A session that stays open for days keeps working after an upgrade: its hooks run the newest SRlink installed on the computer.

## The auto-share hook

The plugin registers a hook that runs after shell commands and MCP tools, browser tools included (`PostToolUse` in Claude Code and Codex, `AfterTool` in Gemini CLI). It is on by default once you are logged in (before that it stays silent); `srlink auto-share off` stops it and `srlink auto-share on` turns it back on.

When on, it looks in the tool's output for a new post link (one that was not in the tool's input, so links you only opened are skipped) and:

- if the output also holds a title for that link (for example JSON printed by an uploader), registers the post on SRlink as yours;
- otherwise tells the agent to register it only if you just published that post yourself.

On X it only counts bare `/<handle>/status/<id>` paths for your own saved handle. It never blocks a tool, never posts anything to a social platform, and always exits cleanly.

## Privacy

- Comments are written and posted by you. The agent helps click only when you ask for that specific comment.
- The plugin never stores passwords or cookies for any platform. The only thing it keeps is your SRlink token in `~/.srlink/config.json`, plus a list of links it has already seen.
- Every request to the SRlink server is logged in `~/.srlink/logs/` (what was sent, when, and the reply; kept 14 days; the token is never written). `srlink log` shows the latest ones.
- When you check who supported your posts, the server recognises SRlink members by the name under their comment; other commenters on your own public posts are kept once per post (name and text) so you can see them.

## Development

```bash
# from the root of the siliconroshi-plugins repo
node --test 'plugins/srlink/**/*.test.cjs'        # hook + CLI tests (or: npm test)
bash plugins/srlink/scripts/validate-skill.sh     # structural checks
claude plugin validate --strict plugins/srlink
```

## License

MIT
