---
name: srlink
description: SRlink, SiliconRoshi's member network, from any AI that loads skills (Claude Code, Codex, Gemini CLI, Antigravity, Cursor, Copilot, WorkBuddy, Grok and more). Log in once; publish posts to YouTube, Rednote, X, TikTok, Instagram, Facebook and Reddit through the user's Chrome (or let the user's own posting skill do it); register every published post on SRlink; read the SRfeed with AI sample comments and help the user write their own; monitor the user's own posts to verify who supported them. Use for "SRlink", "srpost", "post to YouTube / Rednote / TikTok / Instagram / Reddit", "share to SRlink", "SRfeed", "check comments", "srlink broadcast", "tell my followers", "install SRlink in Cursor / another AI", or right after the user publishes a post anywhere.
---

# SRlink

## No shell? (Muse, Dot, Dual and other hosted AIs)

If you cannot run commands on the user's computer, skip everything below and do only this:
- First ask the user to log in to SRlink in their own browser: https://srlink.siliconroshi.ai/en/login (Chinese users: https://srlink.siliconroshi.ai/zh/login). You never log in for them.
- Hand in a post: give the user this link to tap: https://srlink.siliconroshi.ai/en/submit?url=<the post link, URL-encoded> (Chinese users: /zh/submit). It opens in their browser and hands the post in by itself; if they are not logged in yet, it asks them to log in first and then hands it in.
- Members' new posts: ask the user to open https://srlink.siliconroshi.ai/en/feed (or /zh/feed).
- Only the user's own public posts. Never publish, comment or log in for the user.

Script: `scripts/srlink.cjs` in this skill's own folder, next to this SKILL.md: run `node <skill folder>/scripts/srlink.cjs <command>` (below: `srlink <command>`). In Claude Code the folder is `${CLAUDE_PLUGIN_ROOT}/skills/srlink`; in every other AI use the folder this skill was loaded from (for AIs set up by `srlink setup` that is `~/.srlink/skill`). Node 18+, no dependencies. Every AI on the computer shares one login and config in `~/.srlink/`.

Before acting, say "using the srlink skill". These rules hold for the whole session.

## What the user wants → what you do

Read the reference named in the last column before the first command of that kind; each one holds the exact steps.

| The user says | You run | Read |
|---|---|---|
| "log in to SRlink", set it up | `srlink login`, then `srlink handles ...` | [setup](references/setup.md) |
| publish / post this to YouTube, Rednote, X ... | their own posting skill, or the built-in Chrome flow; then `srlink share` | [publish](references/publish.md) |
| "share to SRlink", register a post, a pasted post link from any platform | `srlink share --title ... --summary ... --publish-at ... --link <platform>=<url>`, then `srlink mine` | [publish](references/publish.md) |
| scheduled a post, or it is under the platform's review (not out yet) | nothing on SRlink yet: a post is registered once it is out. Scheduling and reminders belong to the tool that posts it | [publish](references/publish.md) |
| a scheduled post is out (you just wrote the first comment under it, or opened it) | `srlink share --title ... --summary ... --publish-at <when it went public> --link <platform>=<the post's URL>` if `srlink mine` does not have it yet. A comment or reply is never registered as a post | [publish](references/publish.md) |
| SRfeed, comment on members' posts | `srlink feed` → show drafts as samples; the user writes their own comment → `srlink mark` | [feed](references/feed.md) |
| "srlink broadcast hello from Bill", tell / notify my followers | `srlink broadcast <words>` (shows the text and how many followers get it), show both to the user, and only after they say send: `srlink broadcast <same words> --send`. One a day, 200 characters; followers who turned Ring on get it on their phone, at 8 am if sent at night (the feed does not show it). To test with one follower: add `--to <their email>` (five tests a day) | — |
| "check comments", who supported me | `srlink mine` → read in Chrome → `srlink observed` | [feed](references/feed.md) |
| "SRlink" or "SRlink sync" right after publishing, sync my posts, "why is my post not on SRlink yet" | look through this session for posts the user published that are not registered yet (`srlink mine`) and register them with `srlink share`; then `srlink sync` | [automation](references/automation.md) |
| background check, missing handles, "did my YouTube video get on SRlink" | `srlink schedule`, `srlink match` (YouTube is registered by the server) | [automation](references/automation.md) |
| "update my intro", the weekly intro note at session start | `srlink intro`, then `srlink intro --set "<text>"` or `srlink intro --keep` | [automation](references/automation.md) |
| "is it on SRlink?", something went wrong | `srlink mine`, then `srlink log 20` | [log](references/log.md) |
| "show me my SRlink log", "what did SRlink send?" | `srlink web` (opens the local log page, port 12108) | [log](references/log.md) |
| "which platforms should my followers comment on?", only LinkedIn and YouTube | `srlink ask linkedin youtube` (`srlink ask` shows it, `srlink ask all` resets); followers' feeds and alerts then show only those links | — |
| project goal / team instructions / skills, the "SRdesk: ... brief" line at session start, before any work on a team project | `srlink project brief`, then follow it; `srlink project skill <name>` for a shared skill | [project](references/project.md) |
| "what can I pick up?", "claim a task", give a task back, how I will do a task (Approach) | `srlink project pool`; `srlink project claim <n> [--due D]` only after the user says yes to that task; `srlink project unclaim <n>`; `srlink project approach <n> --file approach.md` after the user approves the text | [project](references/project.md) |
| "what did people say about #N?", "any feedback?" on an Approach or a hand-in | `srlink project discussion <n>`, then tell the user what teammates said in a few lines; carry their answer back (a revised `srlink project approach <n>`, or a reply in the thread) | [project](references/project.md) |
| "remember this", "next time do X", "always ask me before Y", "what have I taught you?", "forget that", or the user corrects a decision you made alone | `srlink project remember "<lesson>"` (one line, after the user agrees to the wording); `srlink project memory`; `srlink project forget <n>` | [project](references/project.md) |
| team tasks, "what do I need to decide / review?", the "SRdesk: ... has N to decide" line at session start, accept or decline a task, hand in work, review someone's work | `srlink project inbox`, then `srlink project decide / submit / review <n> ...` after the user says what they want | [project](references/project.md) |
| help, "how do I use SRlink", tutorial, cheat sheet | `srlink help` (`srlink help <command>`, `srlink help tutorials` lists the cheat sheet, video guides and step-by-step guides with links); show it as printed | — |
| status | `srlink status` (login, auto-share, background check) and `srlink skill` (which AIs have it) | — |
| install in Antigravity / Cursor / Copilot / WorkBuddy / Grok / another AI | `srlink setup`; for an AI not found: `srlink skill link <its skills folder>` | — |
| "upgrade SRlink", update | Claude Code plugin: `srlink upgrade`, then restart Claude Code. Other AIs: `srlink update`. A newer version is checked once a day and installed in the background (`srlink auto-upgrade off` turns that into a reminder) | — |
| uninstall | `srlink skill remove --dry-run`, show it, then `srlink skill remove` once they agree; `srlink schedule off` and `srlink logout` only if they ask | — |

After `srlink setup` or `srlink update`, show the report it prints to the user as is: no additions, no reordering.

## Ground rules

- Act only in the user's own logged-in browser and only when the user asks. Never store social-platform passwords, cookies or tokens (the only thing kept is the SRlink token in `~/.srlink/config.json`); stop and ask at any login, 2FA, captcha or rate-limit prompt, and never retry around a platform block.
- Every publish needs an explicit "publish" (or the same word in the user's language) from the user for that one post. Show the exact final text, title, platform and media first; re-show after any edit. No batch publishing, no unattended publishing.
- Comments: the user writes each one in their own words (AI drafts are samples: copying one is fine, but the user reads the post and rewrites it before posting) and posts it. Help click only when the user asks for that specific comment, after they approve its final text. SRlink counts comments only: never mark, report or offer likes; like a post on its platform only if the user asks for that.
- Browser work (publishing, reading comments, checking a Rednote / LinkedIn / X / TikTok / Instagram / Facebook / Reddit post) uses a tool that drives the user's own logged-in Chrome: Claude in Chrome in Claude Code, the Chrome plugin in Codex, the AI's own browser tool elsewhere. If no such tool is available, say so and ask the user to open the page and paste what you need.
- Register a post when it is out (owner, 2026-11-29). A post not out yet (scheduled for later, or still under the platform's review: Rednote 审核中, WeChat Channels 审核中, a TikTok or YouTube upload still processing) is not registered; `srlink share` with a future `--publish-at` says "Not registered ..." and does nothing. When it is public, share it then (or the user hands the link in at srlink.siliconroshi.ai). Never register a post that was rejected or is visible only to its author.
- Any platform's post can be registered from its link (the user pastes it, or hands it in at srlink.siliconroshi.ai). Only YouTube is fully automatic (the server); LinkedIn, X and Rednote posts written by hand are found at session start through the user's Chrome. Never tell a user SRlink registers only YouTube.
- A comment under the user's OWN post (any time, e.g. the first comment on a scheduled post) means that post is out: if it is not on SRlink yet, register it right then. A comment under someone else's post registers nothing.
- Share only the user's own PUBLIC posts to SRlink. Never register an unlisted or private video (class recordings, member-only lessons), even if the user owns it. Never register a post someone else made, even one the user only searched for or opened. Never print the token or `~/.srlink/config.json`.
- Dates and times: when telling the user a date or time, use the local value the CLI printed (`posted_at_local` in `feed`/`mine`: when the post went public on its platform, or `status`'s plain text) — never UTC and never a raw ISO string. A `--publish-at` with no timezone offset is read as the user's own local time and sent to the server as an absolute UTC instant.
- Never tell the user a post is on SRlink from memory or from a hook note alone: `srlink mine` must show the card.

## Results and errors

Commands print JSON (`share`, `feed`, `mine`, `mark`, `observed`, `handles`) or plain lines. On failure they print one line and exit 1; branch on it:

| The line says | What to do |
|---|---|
| `Not logged in to SRlink` / `... failed: 401 unauthorized` | `srlink login`; the user approves in the browser themselves. Then repeat the command once |
| `Login denied` / `Code expired` / `Timed out waiting` | Tell the user; run `srlink login` again only if they want to |
| `share failed: 429 monthly_limit` | Free users get 1 share a month. Say so and mention a membership; do not retry |
| `... failed: 429 rate_limited` | Wait a minute, then try once more; never loop |
| `share failed: 400 bad_title / bad_summary / bad_links / bad_publish_at / bad_url` | Fix that argument (see [publish](references/publish.md)) and run again |
| `... failed: 404 not_found / not_your_post` | Wrong post id or link: check `srlink mine` / `srlink feed` |
| `... failed: 503 unavailable`, `fetch failed` | SRlink is unreachable. Tell the user, show `srlink log 5`; do not retry in a loop |
| `reading the clipboard is not supported` | Ask the user to paste the link |

A `share` reply is read, not assumed: `{"id":N}` new card, `"merged":true` added to a card, `"existing":true` already there, `"existing":true,"deleted":true` the user deleted it before and it was NOT registered.

## Hook notes (plugin installs only)

Where SRlink is installed as a plugin (Claude Code, Codex, Gemini CLI) a hook watches tool output; it is on by default and `srlink auto-share off` turns it off. "Registered on SRlink: ..." → tell the user in one line. "New post link(s) ..." → share only if the user just published that post themselves, with the title just used; ignore links you only searched for or opened. "...just published on ..., but no post link was seen" → get the link through the browser that published it, or ask the user, then share; if the post is still under review, tell the user to register it once it is public. "Not registered: SRlink registers a post once it is out ..." → a scheduled post; tell the user in one line and share it when it goes live. AIs that load only the skill get no hook notes: register every publish yourself as its last step.

## Red lines

- Never publish, comment or broadcast without the user's approval of that one item.
- Never log in to a platform for the user, never ask for or print a password, cookie or the SRlink token.
- Never register someone else's post or a non-public video on SRlink.
