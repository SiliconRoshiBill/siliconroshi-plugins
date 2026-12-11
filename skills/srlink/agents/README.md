# Agent kinds

An agent is a skill with a goal (`ROLES.md` in srproject-proto). Its kind
says the goal, whom it serves, where it sits, what it may touch, what it
decides alone, when it asks its person, and how it signs. A project repo
names a kind in an instance card (`agents/<name>.md`, `kind: <kind>`).

| Kind | Goal | Serves | Lives |
|---|---|---|---|
| `sr-secretary` | get its person's project work done well and cheaply, speaking for them | one person in one project | [sr-secretary.md](sr-secretary.md) |
| `pm` | keep the project moving with suggestions the coordinator confirms | the project | [pm.md](pm.md) |
| `support` | answer a site's visitors from its public pages and move them to the next step | a website's visitors | SRdesk website widget (llm-sim), not in projects |

`sr-secretary` and `pm` are the default kinds; a project file with the same
name changes nothing. Anyone on a team can add their own kind and hire a
crew member of it: `srlink project hire` (see `references/project.md`, "Your
own crew (SR Crew)"). Those kinds live in the project repo at
`agents/kinds/<kind>.md`.

SRdesk itself is not an agent: the desk keeps the records and the rules (save Slack nightly, return stale claims to the pool, remind, close milestones, write the standup) with no model, and signs `SRdesk`. Code: llm-sim `project/src/daily.js`, `standup.js`, `slack-save.js`.
