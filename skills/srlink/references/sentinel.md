# SRlink: the privacy sentinel

Read when the user asks whether anything private left their computer, when a command prints a `SRlink sentinel >` line, or when the session-start note says `SRlink sentinel: ...`. Commands below are `srlink <command>` = `node <skill folder>/scripts/srlink.cjs <command>`.

Every request SRlink and SRdesk make is read on the user's own computer before it is sent: where it goes, the address, the body, every text file a hand-in uploads, and the names of pictures and other binary files. It uses no network. Its rules are a versioned pack (`sentinel-rules.json`, from the open-source srsentinel project).

## Layers, cheapest first

| Layer | What it does |
|---|---|
| 1 destination | Only SRlink's server and SRdesk (plus `send_to` in `~/.srlink/sentinel/config.json`) may receive anything. Any other host is blocked |
| 2 known values | The user's own secrets and identity, kept only as keyed hashes in `~/.srlink/sentinel/known.json`. A match is blocked |
| 3 rule pack | Keys, tokens, passwords, SSNs, Luhn-valid cards and routing+account pairs block. Phones, emails, addresses, dates of birth, ID numbers and a victim's story next to a name start in shadow (written down only) until they prove precise |
| 4 relevance | Off unless turned on. Asks the user's own AI CLI whether long text sent to a project is about that project; an unrelated or private part is a warning |

Modes: **shadow** (written down only), **warn** (sent, the user is told), **block** (not sent). Public hotlines (911, 988, 1-800 numbers), info@ / help@ / contact@ addresses of organizations, the user's own SRlink email and anything in `~/.srlink/sentinel.json` `{"allow": [...]}` are never flagged.

## What happens

- **Blocked**: nothing is sent and the command exits 1:
  ```
  SRlink sentinel > blocked: password in title ("h…2", masked)
  Nothing was sent. Show the user these lines. Only if the user says it is safe to send, run the same command again with --sentinel-ok password --why false-positive|test-data|send-once
  ```
  Show the user the lines as printed. Usually the fix is to take the value out and run the command again. Only after the user says it is safe, rerun with `--sentinel-ok <rule> --why <reason>` and pick the reason with them:
  - `false-positive`: it is not private. The same value to the same place is not stopped again, and the rule's precision drops.
  - `test-data`: made-up data. Also not stopped again.
  - `send-once`: real, and the user wants it sent this one time.
- **Warning**: the request was sent. Tell the user in one line, as printed. If it should not have gone out, help them remove it where it was posted.
- Every hit is written down with masked text, a keyed hash, the rule id and the pack version, on the request's log line and in `~/.srlink/sentinel/YYYY-MM-DD.jsonl`. The value itself is never written anywhere.

## Commands

| What | Command |
|---|---|
| Hits today and in the last 7 days, the last few masked | `srlink sentinel` |
| Per rule: hits, blocks, bypasses, false positives, precision | `srlink sentinel stats` |
| What already went out (before the sentinel, or found by a newer rule) | `srlink sentinel scan [--days 30]` |
| Protect a value of the user's own (phone, home address, a password) | `srlink sentinel known add "<value>" --label phone` (only after the user asks; never print the value back) |
| Protect every secret in a .env file | `srlink sentinel known env <path to .env>` |
| See a hit's request on the log page | `srlink web`, tick "Sentinel only" (red-marked rows) or search the id in brackets |

Raise or lower a rule, or turn one off, in `~/.srlink/sentinel/rules.json`: `{"rules": [{"id": "phone-us", "mode": "warn"}], "disable": ["victim-story"]}`. A block rule with many false positives drops to warn by itself (`srlink sentinel stats` lists it).

Relevance (layer 4), only if the user asks for it: `~/.srlink/sentinel/config.json` `{"relevance": {"cmd": "claude -p", "min_chars": 200}}`. It runs only for long text sent to a project whose brief was read (`srlink project brief`), answers are cached, and it only warns.

After `srlink sentinel scan` lists something, show the user each row. If a value is real, help them remove it where it was posted (the SRlink card, the task, the note) and change any password or key it shows.

## Session start

When anything was blocked or warned since the last session, one line: `SRlink sentinel: 1 blocked, 2 warnings since yesterday (srlink sentinel)`. Tell the user in one line and offer `srlink sentinel`.

## Limits

Encoded, split or reworded private data can get past pattern rules. The real boundary is layer 1: SRlink sends only to its own server and SRdesk.
