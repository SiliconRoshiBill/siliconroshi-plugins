# SRlink: background registration

Read when the user asks to sync their posts, about the background check, the session scan, or missing handles. Commands below are `srlink <command>` = `node <skill folder>/scripts/srlink.cjs <command>`.

## When a post reaches SRlink (tell the user this when they ask)

| What | When |
|---|---|
| A new public YouTube video | By itself every hour, no AI open (the background check) |
| A post published in a session | Right away (the hook, or `srlink share` as the last publish step) |
| A post scheduled on LinkedIn, X, Rednote, TikTok, Instagram, Reddit | After it is out, in the user's own session: the note at session start, or after the first tool call once its time has passed |
| Anything still missing | The user says "SRlink sync" |

A scheduled post has no link until the platform publishes it, and these platforms have no public feed, so its link is read in the user's logged-in browser. That is never done in the background.

## "SRlink sync" (`srlink sync`)

One command for everything, any time the user asks ("SRlink sync", "sync my posts"). It prints what it did, then what is left for the browser. Do that part too, in the user's Chrome, without asking again:

1. YouTube: registers the newest (up to 10, last 30 days) public videos SRlink has not seen: title without hashtags, a 3-5 sentence summary from the description, the YouTube publish time. A video already registered, or one the user deleted on SRlink, is never registered again.
2. The session scan, if it is on (below).
3. Missing handles on YouTube comments (below).
4. "Left for the user's own browser": the steps for every waiting post that should be out (the same text as `srlink due --steps`), and the feed comments whose writer is unknown on a browser-only platform. Follow them. "Nothing is waiting to be registered." and no comment list means there is nothing to do: say so in one line.

If the user wants older posts that were never scheduled through SRlink: open their profile in Chrome, take the newest posts, and register the ones not in `srlink mine` with `srlink share` (Rednote: the Copy Link share URL, see section 2).

## The background check

- `srlink schedule on [H]` runs steps 1 to 3 every H hours (1-24, default 1) with no AI open; `srlink schedule status` shows it, `srlink schedule off` stops it for good. It never opens a browser.
- Session scan (`srlink scan on`): each background run also reads this computer's Claude Code session files changed since the last run (the first run: the past 24 hours) for YouTube links (local only; nothing but the links leaves). A video is checked with YouTube's public oEmbed: the user's own, published in the last 30 days -> registered. Other platforms' links are not collected and old posts are not backfilled: a Rednote / LinkedIn / X post reaches SRlink when it is published in a session (the hook, see [publish](publish.md)), or by Submit manually on srlink.app.
- Scheduled posts' links are filled only inside the user's own AI session (the note at session start or after a tool call, or "SRlink sync"; then `srlink due --steps`), never by a background job: the user sees everything done in their browser (owner, 2026-11-19). A note that a session did not act on is not lost: the post comes up again after its wait, in whichever session is open.
- A session open for days keeps the SRlink it started with; its hooks run the newest version installed next to it, so it still gets these notes after an upgrade.
- Missing handles (`srlink match`, also in each background run): when a member comments on the user's post through the SRlink feed, SRlink keeps that comment's text. If the member has no account name on that platform, YouTube comments are read without a browser, the matching comment's writer is reported (`srlink claim <postId> <personId> <platform> <handle>`), and the member's handle is filled in and the comment marked verified. Rednote / LinkedIn / X / TikTok / Instagram / Reddit ones are handed to Claude at session start to find in Chrome. The server refuses a handle someone already uses; never claim the user's own account for a member.
- Intro (`srlink intro`): nobody types an intro by hand. Once a week, at session start, a creator's AI is handed the current intro and drafts a new one from `srlink mine`. Same in substance: `srlink intro --keep`, say nothing. Changed, or none yet: show the user old and new, then `srlink intro --set "<text>"` (30-1000 characters) or `--keep`. Followers are never asked.
- Posts published by hand (owner, 2026-11-24): LinkedIn and X have no public feed, so every 3 hours, at session start, Claude is asked to open the user's own activity page in their Chrome (this session only, never a background job) and register their own public posts from the last 48 hours that `srlink mine` lacks; then `srlink own-checked`. Platforms: a saved handle, or one the user already has posts from on SRlink.
- Session-start reminders (posts that should be out, comments to claim, the weekly intro) arrive only in AIs with the plugin. Elsewhere, when the user asks, run `srlink sync` yourself and do what it lists.
