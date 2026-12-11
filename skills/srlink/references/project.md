# SRlink: team tasks on SRdesk (`srlink project`)

Read before the first `srlink project` command. Commands below are `srlink <command>` = `node <skill folder>/scripts/srlink.cjs <command>`.

A team's tasks are the GitHub issues of its project repo. SRdesk (`desk.siliconroshi.ai`) reads and writes them for the user, posts in the team's Slack thread, and keeps big files. The user's SRlink login is who they are; SRdesk finds them in the project's team list.

## Commands

| What | Command |
|---|---|
| My projects | `srlink project` |
| What waits for me | `srlink project inbox` |
| Open tasks | `srlink project tasks` |
| Give a task to someone, with a due date | `srlink project propose <n> --to <name> --due YYYY-MM-DD` |
| Accept or decline a task given to me | `srlink project decide <n> accept\|decline [--due YYYY-MM-DD] [--words "<the user's own words>"]` |
| Hand in my work | `srlink project submit <n> --file <path> [--file <path> ...] [--note "..."]` |
| Review work handed to me | `srlink project review <n> accept\|changes [--note "..."]` |
| Download a task's files to read them | `srlink project get <n> [--dir ./review/<n>]` |

In more than one project, add `--project <name>` (the error lists the names). `inbox` and `tasks` also take the name right after them.

## How to work

- Start with `srlink project inbox` and show the user what it prints. "to decide" are tasks offered to them, "to review" is work handed to them, "to redo" is their work sent back with changes, "working on" is theirs.
- Decide, submit and review only after the user says so for that task. Put their own words in `--words` or `--note`; do not write them for the user.
- Before a review, `srlink project get <n>` and read the files with the user.
- Text files up to 1 MB go into the repo; anything bigger, and every picture, PDF or video, is uploaded to SRdesk storage first (the command prints `uploaded <name>`).
- Every reply starts with `SRdesk >`. Show it as printed, including the Slack link.

## Session start

At most every 6 hours, one line per project with something waiting, e.g. `SRdesk: reachhomesafe has 1 to decide, 2 to review (srlink project inbox)`. Tell the user in one line and offer to open the inbox.

## Errors

| The line says | What to do |
|---|---|
| `SRdesk > 401 ...` | `srlink login`, then repeat once |
| `SRdesk > 403 ...` | The user is not on that project's team. Tell them; the coordinator adds them |
| `SRdesk > 404 ...` | Wrong project or task number: `srlink project tasks` |
| `SRdesk > 409 ...` | That move is not allowed in the task's current state (e.g. reviewing work not handed in). Show the inbox again |
| `SRdesk > 500 ...`, `fetch failed` | SRdesk is unreachable. Tell the user, show `srlink log 5`; do not retry in a loop |
