---
name: srlink
description: SRlink, SiliconRoshi's member network, from any AI that loads skills (Claude Code, Codex, Gemini CLI, Cursor, Copilot, WorkBuddy, Grok and more). Log in once; publish posts to YouTube, Rednote, X, TikTok, Instagram and Reddit through the user's Chrome (or let the user's own posting skill do it); register every published post on SRlink; read the SRfeed with AI comment drafts and help the user comment; monitor the user's own posts to verify who supported them. Use for "SRlink", "srpost", "post to YouTube / Rednote / TikTok / Instagram / Reddit", "share to SRlink", moving (rescheduling) or cancelling a scheduled post on any platform, "SRfeed", "check comments", "install SRlink in Cursor / another AI", or right after the user publishes a post anywhere.
---

# SRlink

## No shell? (Muse, Dot, Dual and other hosted AIs)

If you cannot run commands on the user's computer, skip everything below and do only this:
- First ask the user to log in to SRlink in their own browser: https://srlink.app/en/login (Chinese users: https://srlink.app/zh/login). You never log in for them.
- Hand in a post: give the user this link to tap: https://srlink.app/en/submit?url=<the post link, URL-encoded> (Chinese users: /zh/submit). It opens in their browser and hands the post in by itself; if they are not logged in yet, it asks them to log in first and then hands it in.
- Members' new posts: ask the user to open https://srlink.app/en/feed (or /zh/feed).
- Only the user's own public posts. Never publish, comment or log in for the user.

Script: `scripts/srlink.cjs` in this skill's own folder, next to this SKILL.md: run `node <skill folder>/scripts/srlink.cjs <command>` (below: `srlink <command>`). In Claude Code the folder is `${CLAUDE_PLUGIN_ROOT}/skills/srlink`; in every other AI use the folder this skill was loaded from (for AIs set up by `srlink setup` that is `~/.srlink/skill`). Node 18+, no dependencies. Every AI on the computer shares one login and config in `~/.srlink/`.

Before acting, say "using the srlink skill". These rules hold for the whole session.

## What the user wants → what you do

Read the reference named in the last column before the first command of that kind; each one holds the exact steps.

| The user says | You run | Read |
|---|---|---|
| "log in to SRlink", set it up | `srlink login`, then `srlink handles ...` | [setup](references/setup.md) |
| publish / post this to YouTube, Rednote, X ... | their own posting skill, or the built-in Chrome flow; then `srlink share` | [publish](references/publish.md) |
| "share to SRlink", register a post | `srlink share --title ... --summary ... --publish-at ... --link <platform>=<url>`, then `srlink mine` | [publish](references/publish.md) |
| scheduled a post on any platform, or it is under the platform's review (not out yet) | `srlink share ... --publish-at <time> --link <platform>=pending` (under review: add `--review`): SRlink keeps it as a card only the user sees (`#<N>`). 15 minutes after its time SRlink rings the user's phone to paste the link on srlink.app; nothing to do in the session. Still here once it is out: `srlink share --into <N> --link <platform>=<url>` | [publish](references/publish.md) |
| a scheduled post is out and its URL is in front of you (you just added the first comment on its page, or opened it) | `srlink live --link <platform>=<the post's URL>`: finds the card waiting for that platform and fills it with the real time. A comment or reply is never registered as a post | [publish](references/publish.md) |
| moved a scheduled post to a new time (you or any skill changed it on the platform, or the user says they did) | `srlink reschedule <N> --publish-at <new time>` in the same step (ids: `srlink due --upcoming`); the user cancelled it: `srlink due --missing <N>` | [publish](references/publish.md) |
| SRfeed, comment on members' posts | `srlink feed` → user picks a draft → `srlink mark` | [feed](references/feed.md) |
| "check comments", who supported me | `srlink mine` → read in Chrome → `srlink observed` | [feed](references/feed.md) |
| "SRlink" or "SRlink sync" right after publishing, sync my posts, "why is my post not on SRlink yet" | look through this session for posts the user published that are not registered yet (`srlink mine`) and register them with `srlink share`; then `srlink sync` | [automation](references/automation.md) |
| background check, missing handles, "did my YouTube video get on SRlink" | `srlink schedule`, `srlink match` (YouTube is registered by the server) | [automation](references/automation.md) |
| "update my intro", the weekly intro note at session start | `srlink intro`, then `srlink intro --set "<text>"` or `srlink intro --keep` | [automation](references/automation.md) |
| "is it on SRlink?", something went wrong | `srlink mine`, then `srlink log 20` | [log](references/log.md) |
| status | `srlink status` (login, auto-share, background check) and `srlink skill` (which AIs have it) | — |
| install in Cursor / Copilot / WorkBuddy / Grok / another AI | `srlink setup`; for an AI not found: `srlink skill link <its skills folder>` | — |
| "upgrade SRlink", update | Claude Code plugin: `srlink upgrade`, then restart Claude Code. Other AIs: `srlink update`. A newer version is checked once a day and installed in the background (`srlink auto-upgrade off` turns that into a reminder) | — |
| uninstall | `srlink skill remove --dry-run`, show it, then `srlink skill remove` once they agree; `srlink schedule off` and `srlink logout` only if they ask | — |

After `srlink setup` or `srlink update`, show the report it prints to the user as is: no additions, no reordering.

## Ground rules

- Act only in the user's own logged-in browser and only when the user asks. Never store social-platform passwords, cookies or tokens (the only thing kept is the SRlink token in `~/.srlink/config.json`); stop and ask at any login, 2FA, captcha or rate-limit prompt, and never retry around a platform block.
- Every publish needs an explicit "publish" (or the same word in the user's language) from the user for that one post. Show the exact final text, title, platform and media first; re-show after any edit. No batch publishing, no unattended publishing.
- Comments: the user decides and posts each one. Help click only when the user asks for that specific comment, after they approve its final text. SRlink counts comments only: never mark, report or offer likes; like a post on its platform only if the user asks for that.
- Browser work (publishing, reading comments, checking a Rednote / LinkedIn / X / TikTok / Instagram / Reddit post) uses a tool that drives the user's own logged-in Chrome: Claude in Chrome in Claude Code, the Chrome plugin in Codex, the AI's own browser tool elsewhere. If no such tool is available, say so and ask the user to open the page and paste what you need.
- Followers see published posts only. A post that is not out yet (scheduled for later, or still under the platform's review: Rednote 审核中, WeChat Channels 审核中, a TikTok or YouTube upload still processing) goes to SRlink as a card only its author sees (owner, 2026-11-27): `srlink share ... --link <platform>=pending`, plus `--review` for a review; the reply gives `#<N>`. Tell the user SRlink will ring their phone to hand in the link when it is out. Never register a post that was rejected or is visible only to its author.
- Do not go looking for a scheduled post's link in the user's browser on your own: SRlink rings the user's phone and they paste it on srlink.app (Hand in a link). Help only when the user asks; then `srlink due --steps` shows how.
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

Where SRlink is installed as a plugin (Claude Code, Codex, Gemini CLI) a hook watches tool output; it is on by default and `srlink auto-share off` turns it off. "Registered on SRlink: ..." → tell the user in one line. "New post link(s) ..." → share only if the user just published that post themselves, with the title just used; ignore links you only searched for or opened. "...just published on ..., but no post link was seen" → get the link through the browser that published it, or ask the user, then share; if the post is still under review, keep it waiting with `--link <platform>=pending --review` instead. "...should be out by now and are not on SRlink yet" (after a tool call, or at session start) → run `srlink due --steps` and follow it. AIs that load only the skill get no hook notes: register every publish yourself as its last step.

## Red lines

- Never publish or comment without the user's approval of that one item.
- Never log in to a platform for the user, never ask for or print a password, cookie or the SRlink token.
- Never register someone else's post or a non-public video on SRlink.
