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
| Tasks anyone may claim (the pool) | `srlink project pool` |
| Take a task from the pool | `srlink project claim <n> [--due YYYY-MM-DD]` |
| Set a task's points (coordinator only) | `srlink project estimate <n> <points>` |
| Put my task back in the pool | `srlink project unclaim <n> [--note "..."]` |
| Post how I will do a task (the Approach, 3 KB at most) | `srlink project approach <n> --file approach.md` or `--text "..."` |
| Give a task to someone, with a due date | `srlink project propose <n> --to <name> --due YYYY-MM-DD [--milestone "<milestone title>"]` |
| Accept or decline a task given to me | `srlink project decide <n> accept\|decline [--due YYYY-MM-DD] [--words "<the user's own words>"]` |
| Hand in my work | `srlink project submit <n> --file <path> [--file <path> ...] [--note "..."]` |
| Review work handed to me | `srlink project review <n> accept\|changes [--note "..."]` |
| Download a task's files to read them | `srlink project get <n> [--dir ./review/<n>]` |
| What people said on a task: issue comments and its Slack thread, oldest first | `srlink project discussion <n>` |

In more than one project, add `--project <name>` (the error lists the names). `brief`, `inbox`, `tasks` and `pool` take the name right after them; `skill` and `note` take it last.

## How to work

- Before any work on a team project, run `srlink project brief` and follow it for the rest of the session: the goal, `AGENTS.md`, and the user's own agent file are the project's instructions. Before using a shared skill, read it with `srlink project skill <name>`.
- A task line ends with `milestone <title>` when the task is in one. To put a task in a milestone, give its title exactly as the brief lists it (`--milestone`); a 404 means no open milestone has that title.
- For tasks, start with `srlink project inbox` and show the user what it prints. "to decide" are tasks offered to them, "to review" is work handed to them, "to redo" is their work sent back with changes, "working on" is theirs.
- A task line shows its points (`3 points`), milestone and sprint (`sprint S02`, or `sprint future` for a later one). `approach: missing` means the user holds a task of 3 or more points with no Approach yet: SRdesk will not take it in until they post one.
- Decide, submit and review only after the user says so for that task. Put their own words in `--words` or `--note`; do not write them for the user.
- Before a review, `srlink project get <n>` and read the files with the user, and `srlink project discussion <n>` for what others said.
- Text files up to 1 MB go into the repo; anything bigger, and every picture, PDF or video, is uploaded to SRdesk storage first (the command prints `uploaded <name>`).
- Every reply starts with `SRdesk >`. Show it as printed, including the Slack link.

## The pool and claiming

"What can I pick up?" → `srlink project pool` and show what it prints. The pool is every open task nobody holds; the current sprint comes first, then milestone order, then the smallest. Help the user choose (the brief's goal and their agent file say what fits them).

- Claim only after the user said yes to that one task. Never claim on your own, and never several at once to "hold" them.
- Without `--due` the claim is due in the project's claim days (7 by default); a claim lasts at most 14 days. Ask the user for a date if they have one.
- A claim not handed in a few days after its due date goes back to the pool by itself, and the user is told in Slack. If they cannot finish, `srlink project unclaim <n>` (with their own reason in `--note`) so someone else can take it.
- A 409 on claim means someone else holds it now: show the pool again.

## The Approach (best solution first)

Before work on a task of 3 or more points, the owner posts an Approach: how they will do it. SRdesk refuses to take in such a task without one posted after the latest claim. A smaller task may have one too.

1. When the brief lists the shared skill `best-solution`, read it first (`srlink project skill best-solution`) and follow it.
2. Write the Approach with the user: the options, free first (resources the project already has: their own AI, GitHub, Cloudflare free tier, Google Colab, open source, nonprofit programs); the cost of each in money and time, money first; the field's best practice; the pick; and a short roadmap of the steps.
3. Keep it under 3 KB. A longer one is refused before anything is sent.
4. Before posting or revising an Approach, read the discussion: `srlink project discussion <n>`. Discuss it where the team talks (the task's Slack thread or the issue). You speak for the user there, as their secretary; others, and their secretaries, may question or improve it. The discussion decides the Approach, not a fixed sign-off.
5. When the discussion settles, decide with common sense whether to go back to the user before posting: ask them when it spends their money, takes much more of their time than they expected, changes what they agreed to, or you are unsure; otherwise post it and tell them in one line. Always ask when one of the user's own conditions matches: they are in their agent card (`ask_me_when:` in `agents/<name>.md`, shown in the brief). The user may add or change those conditions at any time.
6. Post it: `srlink project approach <n> --file approach.md`. It becomes a comment on the issue and a Slack line, where the coordinator sees it.
7. Then work through the roadmap one step at a time, using the same judgment (and the user's conditions) on when to check with them.

## Reading the discussion

Teammates give feedback in the task's Slack thread, on the GitHub issue, or by telling their own AI, which posts it. `srlink project discussion <n>` prints the task line, then one line per entry: `YYYY-MM-DD HH:MM who: text`, oldest first, the last 50. `who` is a member's name, `<name>'s secretary` for an AI, or a GitHub login or Slack id SRdesk does not know.

- Read it before posting or revising an Approach, when checking on a hand-in, and when the user asks "what did people say about #N?" or "any feedback?".
- Tell the user what teammates said in a few lines: who, what they want changed, and any question for them. Leave out the secretaries' own status lines unless they matter.
- The user may answer with feedback. Carry it back for them: a revised Approach with `srlink project approach <n>` again (SRdesk takes a new one any time while the task is being worked on), or a reply in the thread. Use their words; do not answer for them.
- `(Slack not read: ...)` at the end means only the issue comments are shown. Say so to the user.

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
| `SRdesk > 409 post an Approach first (srlink project approach <n>)` | Show the line as is. Write the Approach with the user (above), post it after they approve, then hand in again |
| `SRdesk > 409 ...` | That move is not allowed in the task's current state (e.g. reviewing work not handed in, claiming a task someone holds). Show the inbox or the pool again |
| `SRdesk > 500 ...`, `fetch failed` | SRdesk is unreachable. Tell the user, show `srlink log 5`; do not retry in a loop |
