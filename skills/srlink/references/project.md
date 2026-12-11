# SRlink: team projects on SRdesk (`srlink project`)

Read before the first `srlink project` command. Commands below are `srlink <command>` = `node <skill folder>/scripts/srlink.cjs <command>`.

A team's tasks are the GitHub issues of its project repo. The repo also holds the project brain: `PROJECT.md` (goal), GitHub milestones, `AGENTS.md` (instructions for every agent), `agents/<name>.md` (one person's agent), `skills/<skill>/SKILL.md` (shared skills) and `history/` (Slack days and session notes). SRdesk (`desk.siliconroshi.ai`) reads and writes all of it for the user, posts in the team's Slack thread, and keeps big files. The user's SRlink login is who they are; SRdesk finds them in the project's team list.

## Commands

| What | Command |
|---|---|
| My projects | `srlink project` |
| The project brief: goal, open milestones, AGENTS.md, my agent file, shared skills | `srlink project brief` |
| One shared skill | `srlink project skill <name>` |
| Save a note of this session in the repo | `srlink project note "<text>" --topic <topic>` |
| What waits for me | `srlink project inbox` |
| Open tasks | `srlink project tasks` |
| Give a task to someone, with a due date | `srlink project propose <n> --to <name> --due YYYY-MM-DD [--milestone "<milestone title>"]` |
| Accept or decline a task given to me | `srlink project decide <n> accept\|decline [--due YYYY-MM-DD] [--words "<the user's own words>"]` |
| Hand in my work | `srlink project submit <n> --file <path> [--file <path> ...] [--note "..."]` |
| Review work handed to me | `srlink project review <n> accept\|changes [--note "..."]` |
| Download a task's files to read them | `srlink project get <n> [--dir ./review/<n>]` |

In more than one project, add `--project <name>` (the error lists the names). `brief`, `inbox` and `tasks` take the name right after them; `skill` and `note` take it last.

## How to work

- Before any work on a team project, run `srlink project brief` and follow it for the rest of the session: the goal, `AGENTS.md`, and the user's own agent file are the project's instructions. Before using a shared skill, read it with `srlink project skill <name>`.
- A task line ends with `milestone <title>` when the task is in one. To put a task in a milestone, give its title exactly as the brief lists it (`--milestone`); a 404 means no open milestone has that title.
- For tasks, start with `srlink project inbox` and show the user what it prints. "to decide" are tasks offered to them, "to review" is work handed to them, "to redo" is their work sent back with changes, "working on" is theirs.
- Decide, submit and review only after the user says so for that task. Put their own words in `--words` or `--note`; do not write them for the user.
- Before a review, `srlink project get <n>` and read the files with the user.
- Text files up to 1 MB go into the repo; anything bigger, and every picture, PDF or video, is uploaded to SRdesk storage first (the command prints `uploaded <name>`).
- Before the first request of `submit` or `note`, the privacy sentinel reads the note and every file (text whole, pictures and other binaries by name). A `SRlink sentinel > blocked: ...` line means nothing was sent; see [sentinel](sentinel.md).
- Every reply starts with `SRdesk >`. Show it as printed, including the Slack link.

## Session notes

`srlink project note` saves a note in the repo at `history/sessions/<date>-<name>-<topic>.md`, where the whole team can read it. It prints the saved path and link.

- Write the note as a short summary of decisions and results from this session (20 KB at most).
- Never include personal information: no phone numbers, addresses, emails, health, money or family details, and nothing about people outside the team.
- Show the full note text to the user and run the command only after they say yes. Then show the path and link it prints.

## Session start

At most every 6 hours, one line per project. It always points to the brief, and says what waits when anything does:

```
SRdesk: reachhomesafe has 1 to decide, 2 to review (srlink project inbox); brief: run `srlink project brief` before team work
SRdesk: reachhomesafe brief: run `srlink project brief` before team work
```

Run the brief before team work, tell the user about waiting items in one line, and offer to open the inbox.

## Errors

| The line says | What to do |
|---|---|
| `SRdesk > 401 ...` | `srlink login`, then repeat once |
| `SRdesk > 403 ...` | The user is not on that project's team. Tell them; the coordinator adds them |
| `SRdesk > 404 ...` | Wrong project, task number, skill name or milestone title: `srlink project tasks` or `srlink project brief` |
| `SRdesk > 409 ...` | That move is not allowed in the task's current state (e.g. reviewing work not handed in). Show the inbox again |
| `SRdesk > 500 ...`, `fetch failed` | SRdesk is unreachable. Tell the user, show `srlink log 5`; do not retry in a loop |
