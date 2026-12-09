# SRlink: background registration

Read when the user asks to sync their posts, about the background check, or missing handles. Commands below are `srlink <command>` = `node <skill folder>/scripts/srlink.cjs <command>`.

## When a post reaches SRlink (tell the user this when they ask)

| What | When |
|---|---|
| A new public YouTube video, scheduled ones included | By itself within about 10 minutes of going public, from the SRlink server (the user's computer can be off) |
| A post published in a session | Right away (the hook, or `srlink share` as the last publish step) |
| A post written by hand on LinkedIn, X or Rednote | At the next session start (every 3 hours at most) Claude opens the user's own page in their Chrome and registers what is missing. No browser tool: Claude asks the user for the link |
| Any post on any platform | The user pastes its link ("register this on SRlink") or hands it in at srlink.siliconroshi.ai. Only YouTube is fully automatic; never tell a user SRlink "only registers YouTube" |
| A post scheduled on LinkedIn, X, Rednote, TikTok, Instagram, Facebook, Reddit | Once it is out: share it then (when you write the first comment under it), or the user hands the link in at srlink.siliconroshi.ai. SRlink keeps no scheduled cards |
| Anything still missing | The user says "SRlink sync" |

A scheduled post has no link until the platform publishes it, so it is registered only after that. Reminders for scheduled posts belong to the tool that scheduled them. Nothing drives the user's browser in the background.

## "SRlink sync" (`srlink sync`)

One command for everything, any time the user asks ("SRlink sync", "sync my posts"). It prints what it did, then what is left for the browser. Do that part too, in the user's Chrome, without asking again:

1. Missing handles on YouTube comments (below).
2. "Left for the user's own browser": the feed comments whose writer is unknown on a browser-only platform. Follow them. "nothing." means there is nothing to do: say so in one line.

If the user wants older posts that are not on SRlink yet: open their profile in Chrome, take the newest posts, and register the ones not in `srlink mine` with `srlink share` (Rednote: the Copy Link share URL, see section 2).

## The background check

- New YouTube videos (owner, 2026-11-27): the SRlink server reads every creator's public channel feed every 10 minutes and registers videos public in the last 3 days: title without hashtags, a 3-5 sentence summary from the description, the YouTube publish time. The channel is the saved YouTube handle, or, if that is not a channel, the channel of the creator's newest video already on SRlink. A video already registered, or one the user deleted on SRlink, is never registered again. Nothing on this computer does that any more; if a video is missing, check the saved handle (`srlink handles --youtube @<name>`).
- `srlink schedule on [H]` runs step 1 every H hours (1-24, default 1) with no AI open; `srlink schedule status` shows it, `srlink schedule off` stops it for good. It never opens a browser.
- A session open for days keeps the SRlink it started with; its hooks run the newest version installed next to it, so it still gets these notes after an upgrade.
- Missing handles (`srlink match`, also in each background run): when a member comments on the user's post through the SRlink feed, SRlink keeps that comment's text. If it is not verified yet, YouTube comments are read without a browser and the matching comment's writer is reported (`srlink found <postId> <personId> <platform> <handle>`): the comment counts at once and that name becomes the member's name there. At session start Claude is also handed every post the user published in the last 3 days (again after 6 hours) and any with unverified feed comments; it opens each in Chrome, reads every comment (name and full text) and reports them (`srlink observed`, even with none), quietly: never ask the user who anyone is. The server recognises members by the name under the comment, or by comment text that matches what a member took from the feed, and saves that name; everyone else is kept once per post. Members are never asked for their account names. The server refuses a name someone else already uses; never report the user's own account for a member.
- Intro (`srlink intro`): nobody types an intro by hand. Once a week, at session start, a creator's AI is handed the current intro and drafts a new one from `srlink mine`. Same in substance: `srlink intro --keep`, say nothing. Changed, or none yet: show the user old and new, then `srlink intro --set "<text>"` (30-1000 characters) or `--keep`. Followers are never asked.
- Posts published by hand (owner, 2026-11-24): LinkedIn and X have no public feed, so every 3 hours, at session start, Claude is asked to open the user's own activity page in their Chrome (this session only, never a background job) and register their own public posts from the last 48 hours that `srlink mine` lacks; then `srlink own-checked`. Platforms: a saved handle, or one the user already has posts from on SRlink.
- Session-start reminders (feed comments to find, the weekly intro, posts published by hand) arrive only in AIs with the plugin. Elsewhere, when the user asks, run `srlink sync` yourself and do what it lists.
