# SRlink: the privacy sentinel

Read when the user asks whether anything private left their computer, when a command prints a `SRlink sentinel >` line, or when the session-start note says `SRlink sentinel: ...`. Commands below are `srlink <command>` = `node <skill folder>/scripts/srlink.cjs <command>`.

Every request SRlink and SRdesk make is read on the user's own computer before it is sent: the address, the body, every text file a hand-in uploads, and the names of pictures and other binary files. Nothing the sentinel sees leaves the computer; it uses no AI and no network.

## What it looks for

| Level | Rule ids | What |
|---|---|---|
| block | `private-key`, `srlink-token`, `api-key`, `github-token`, `slack-token`, `aws-key`, `stripe-key`, `cloudflare-token`, `jwt` | private keys and tokens |
| block | `password` | `password: x`, `password is x2`, `密码是 x` |
| block | `ssn`, `card`, `bank-account` | US SSN, card numbers that pass the Luhn check, a routing number with an account number |
| warn | `phone`, `email`, `address`, `birth-date`, `id-number` | private-looking phones and emails, street addresses, dates of birth, passport / ID / A-numbers |
| warn | `victim-story` | words like "assaulted", "家暴", "失踪" next to a person's name |

Never flagged: the user's own SRlink email, public hotlines (911, 988, 1-800/888/877/866 numbers), info@ / help@ / contact@ addresses of organizations, and anything listed in `~/.srlink/sentinel.json`:

```json
{ "allow": ["+1 415 555 0123", "123 Main St", "lucy@example.org"] }
```

## What happens

- **Blocked**: nothing is sent and the command exits 1:
  ```
  SRlink sentinel > blocked: password in title ("hu…22", masked)
  Nothing was sent. Show the user these lines. Only if the user says it is safe to send, run the same command again with --sentinel-ok password
  ```
  Show the user the lines as printed. The usual fix is to take the value out (edit the title, the note or the file) and run the command again. Add `--sentinel-ok <rule>` only after the user says it is safe; it lets that rule through for that one command.
- **Warning**: the request was sent. Tell the user in one line, as printed (`SRlink sentinel > warning: phone in summary ("41…23", masked) ...`). If it should not have gone out, help them remove it where it was posted.
- Every hit is kept, masked, on the request's line in the local log and in `~/.srlink/sentinel/YYYY-MM-DD.jsonl`. The full value is never written anywhere.

## Commands

| What | Command |
|---|---|
| Hits today and in the last 7 days, the last few masked | `srlink sentinel` |
| What already went out (before the sentinel, or found by a newer rule) | `srlink sentinel scan [--days 30]` |
| See a hit's request on the log page | `srlink web`, tick "Sentinel only" (red-marked rows) or search the id in brackets |

After `srlink sentinel scan` lists something, show the user each row. If a value is real, help them remove it where it was posted (the SRlink card, the task, the note) and change any password or key it shows.

## Session start

When anything was blocked or warned since the last session, one line: `SRlink sentinel: 1 blocked, 2 warnings since yesterday (srlink sentinel)`. Tell the user in one line and offer `srlink sentinel`.
