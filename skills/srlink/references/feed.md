# SRlink: SRfeed and support

Read when the user wants to read the SRfeed, comment on members' posts, or check who supported their own posts. Commands below are `srlink <command>` = `node <skill folder>/scripts/srlink.cjs <command>`.

SRlink counts comments only: each comment is 1 point in SRscore, and likes are not tracked, marked or reported.

## Comment on members' posts

1. `srlink feed` → the 10 newest posts you have not commented on, with `links`, `drafts`, `mine`.
2. Show the user posts that are not `mine` and not commented, with their drafts as **samples** (owner, 2026-12-04): the user may copy one, but reads the post first and rewrites it in their own words. Each is one or two sentences.
   Posts that are `mine` carry drafts too: a pinned first comment for the author (a question that invites replies, or one tip). Offer them right after a publish; never `mark` your own post.
3. The user writes the comment in their own words; the same pasted AI line from many members looks like a bot to the platform. The user may copy a sample as a start, but never hand it over as the finished comment: remind them to read the post first and change it into their own words; if the user asks, help them say their own idea more clearly, keeping their words. The user opens the post, reads it, and posts the comment themselves. When they say they posted it: `srlink mark <postId> commented --text "<their comment>"` (without --text if they did not share it). Posting it for them in Chrome stays the ground-rule exception (asked for that one comment, its final text in their own words). Never ask the user to report back.
4. `mark <postId> skipped` hides an irrelevant post when the user says to skip it. If the user changes their mind, `mark <postId> commented --off`.

## Monitor my posts (verify support)

Run when the user asks ("check comments", "who supported me"), or daily if they set up a schedule.
1. `srlink mine` → the user's posts of the last 10 days with their links.
2. For each link, open it in Chrome and read each comment: the account name, the time if shown, and the text word for word.
3. Report per link: `srlink observed --url <link> --platform <rednote|youtube|linkedin|x|tiktok|instagram|facebook|reddit> --comment "<name>@<ISO time> :: <comment text>" ...`
4. Tell the user who was verified (`matched`) and how many other commenters there were. Suggest replies to new comments if they want.

Privacy: the server recognises SRlink members by the name under their comment, or by a comment that matches what they took from the SRlink feed; a member's real comment text replaces the draft SRlink kept. Everyone else is kept once per post (name, text, time) so the user can see who else commented on their own public posts. Do not keep comment text or other people's names anywhere else.
