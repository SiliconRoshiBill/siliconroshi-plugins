// ============================================================
//  sentinel-srlink.cjs -- the privacy sentinel (sentinel.cjs) inside
//  SRlink: what is checked, what is written, what the user reads.
//  Nothing the sentinel sees leaves this computer.
//
//  Where it stands:
//    srlink.cjs send()      every SRlink and SRdesk request: the URL,
//                           the body, and text files PUT as bytes
//    project.cjs            every file `project submit|note` is about
//                           to send, before the first request (text
//                           files whole; binaries by name only)
//
//  On a hit:
//    block  not sent; the command exits 1 with
//           `SRlink sentinel > blocked: <rule> in <field> ("ab…yz", masked)`.
//           `--sentinel-ok <rule>` on that one command sends anyway.
//    warn   sent; the warning goes to stderr for the AI to show the user.
//  Each hit is on the request's log line (`sentinel`, masked) and in
//  ~/.srlink/sentinel/YYYY-MM-DD.jsonl. The full value is never stored.
//
//  Never flagged here: the user's own SRlink email (config.json
//  `email`) and ~/.srlink/sentinel.json `{ "allow": [...] }`.
//
//    srlink sentinel                  today's and the week's hits
//    srlink sentinel scan [--days 30] rescan what already went out
//
//  Self-contained apart from sentinel.cjs at load time (web.cjs copies
//  both); log.cjs and web.cjs are required only when used.
// ============================================================
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('./sentinel.cjs');

const HOME = () => process.env.SRLINK_HOME || path.join(os.homedir(), '.srlink');
const hitDir = () => path.join(HOME(), 'sentinel');
const DAY_MS = 86400000;

function allow() {
  let email;
  try { email = JSON.parse(fs.readFileSync(path.join(HOME(), 'config.json'), 'utf8')).email; } catch { /* not logged in */ }
  return core.allowList(path.join(HOME(), 'sentinel.json'), [email]);
}

const check = (value, field) => core.check(value, { field, allow: allow() });
const scrub = (value) => core.scrub(value, allow());
const lineHits = (e, list = allow()) => core.lineHits(e, list);

/* ------------------------------------------------------------
 *  The gate: decide, write down, tell.
 * ------------------------------------------------------------ */
let permitted = new Set();

/* `--sentinel-ok <rule>` (any command, repeatable, or a,b): send once. */
function takeOk(args) {
  const rest = [], ok = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--sentinel-ok') ok.push(args[++i]);
    else rest.push(args[i]);
  }
  permitted = new Set(ok.flatMap((r) => String(r || '').split(',')).map((s) => s.trim()).filter(Boolean));
  return rest;
}

const where = (h) => `${h.rule} in ${h.field} ("${h.masked}", masked)`;

function remember(hits, meta) {
  try {
    const now = new Date();
    fs.mkdirSync(hitDir(), { recursive: true, mode: 0o700 });
    const lines = hits.map((h) => JSON.stringify({ ts: now.toISOString(), ...meta, ...h }));
    fs.appendFileSync(path.join(hitDir(), `${now.toISOString().slice(0, 10)}.jsonl`), lines.join('\n') + '\n', { mode: 0o600 });
  } catch { /* the hit is still on the request's log line and on screen */ }
}

function blockedText(stop) {
  const rules = [...new Set(stop.map((h) => h.rule))].join(',');
  return [...stop.map((h) => `SRlink sentinel > blocked: ${where(h)}`),
    `Nothing was sent. Show the user these lines. Only if the user says it is safe to send, run the same command again with --sentinel-ok ${rules}`].join('\n');
}

const TOLD = {
  warned: (h) => `SRlink sentinel > warning: ${where(h)}. It was sent; tell the user in one line (srlink sentinel lists every hit).`,
  'sent anyway': (h) => `SRlink sentinel > sent anyway (--sentinel-ok): ${where(h)}`,
};
const tell = (hits) => hits.forEach((h) => TOLD[h.action] && process.stderr.write(TOLD[h.action](h) + '\n'));

/* hits -> hits with their action, written down and told. Throws
 * (err.hits) when a block hit was not permitted for this command. */
function guard(hits, meta = {}) {
  if (!hits.length) return hits;
  const seen = core.decide(hits, permitted);
  remember(seen, { via: require('./log.cjs').via(), ...meta });
  tell(seen);
  const stop = seen.filter((h) => h.action === 'blocked');
  if (stop.length) throw Object.assign(new Error(blockedText(stop)), { hits: seen });
  return seen;
}

/* Before a batch of requests: stop now if anything would be blocked;
 * otherwise each request's own gate records its hits. */
function precheck(hits, meta) {
  if (!core.wentOut(core.decide(hits, permitted))) guard(hits, meta);
}

/* ------------------------------------------------------------
 *  Reading back: the hit files and the counts.
 * ------------------------------------------------------------ */
function hitsSince(since) {
  const dir = hitDir();
  if (!fs.existsSync(dir)) return [];
  const first = new Date(since - DAY_MS).toISOString().slice(0, 10);
  return fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f.slice(0, 10) >= first).sort()
    .flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean))
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((h) => h && Date.parse(h.ts) > since);
}

function counts(list) {
  const n = (a) => list.filter((h) => h.action === a).length;
  const parts = [[n('blocked'), 'blocked'], [n('warned'), n('warned') === 1 ? 'warning' : 'warnings'], [n('sent anyway'), 'sent anyway']];
  return parts.filter(([k]) => k).map(([k, w]) => `${k} ${w}`).join(', ') || 'nothing';
}

const localMidnight = (now) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return +d; };
const clock = (ts) => new Date(ts).toLocaleString('sv-SE').slice(5, 16);

/* `srlink sentinel` */
function status(now = Date.now()) {
  const week = hitsSince(now - 7 * DAY_MS);
  const today = week.filter((h) => Date.parse(h.ts) >= localMidnight(now));
  const last = week.slice(-5).reverse().map((h) => `  ${clock(h.ts)}  ${h.action.padEnd(11)} ${where(h)}  ${h.via || ''}  [${h.rid || '-'}]`);
  return [
    'SRlink sentinel: reads what SRlink sends, on this computer only.',
    `  today:       ${counts(today)}`,
    `  last 7 days: ${counts(week)}`,
    ...(last.length ? ['Last hits (masked):', ...last] : []),
    'Rescan everything SRlink already sent: srlink sentinel scan [--days 30]',
    `Never flag a number or address: add it to ${path.join(HOME(), 'sentinel.json')} as {"allow": ["..."]}`,
  ].join('\n');
}

const SCAN_HINT = 'These went out already. Open each on the log page (srlink web, search the id in brackets). If one is real, remove it where it was posted (the SRlink card, the task, the note) and change any password or key it shows.';

/* `srlink sentinel scan [--days N]`: every log line of those days, from
 * logs/ and archive/, read the way the log page reads them (web.cjs
 * marks each line with lineHits). */
function scan(days = 30, now = Date.now()) {
  const web = require('./web.cjs');
  const first = new Date(now - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  const list = [...web.dayFiles().keys()].filter((d) => d >= first).sort().reverse();
  let requests = 0;
  const rows = [];
  for (const day of list) {
    for (const e of web.readDay(day)) {
      requests++;
      if (!e.sentinel || !core.wentOut(e.sentinel)) continue;
      const at = `${day} ${(String(e.local).match(/\d{2}:\d{2}/) || [''])[0]}`;
      for (const h of e.sentinel) rows.push(`  ${at}  ${h.level.padEnd(5)}  ${where(h)}  ${e.method || ''} ${web.routeOf(e.url)}  [${e.rid || '-'}]`);
    }
  }
  const head = `SRlink sentinel scan: ${days} days (${first} to ${new Date(now).toISOString().slice(0, 10)}), ${requests} requests`;
  return rows.length ? [`${head}, ${rows.length} private-looking values went out:`, ...rows, SCAN_HINT].join('\n') : `${head}, nothing private-looking went out.`;
}

function since(stamp, now) {
  if (!stamp) return 'in the last day';
  if (stamp >= localMidnight(now)) return 'earlier today';
  return stamp >= localMidnight(now) - DAY_MS ? 'since yesterday' : `since ${new Date(stamp).toLocaleDateString('sv-SE')}`;
}

/* Session start: one line when anything was blocked or warned since
 * the last session; the stamp moves every time. */
function reminder(srlink, now = Date.now()) {
  const stamp = Date.parse(srlink.loadConfig().sentinelSeenAt) || 0;
  const list = hitsSince(stamp || now - DAY_MS);
  srlink.saveConfig({ ...srlink.loadConfig(), sentinelSeenAt: new Date(now).toISOString() });
  return list.length ? [`SRlink sentinel: ${counts(list)} ${since(stamp, now)} (srlink sentinel). Tell the user in one line.`] : [];
}

function run(f) {
  if (f._[0] === 'scan') return scan(Math.max(1, Number(f.days) || 30));
  if (f._[0]) throw new Error('Use: srlink sentinel | srlink sentinel scan [--days 30]');
  return status();
}

module.exports = { allow, check, scrub, lineHits, takeOk, guard, precheck, status, scan, reminder, run, isText: core.isText };
