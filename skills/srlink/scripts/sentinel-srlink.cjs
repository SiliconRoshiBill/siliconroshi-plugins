// ============================================================
//  sentinel-srlink.cjs -- the privacy sentinel (sentinel.cjs and its
//  pack sentinel-rules.json) inside SRlink: what is checked, what is
//  written down, what the user reads. Nothing it sees leaves the
//  computer except through the AI CLI the user configures for layer 4.
//
//  Layers per request (srlink.cjs send()), cheapest first:
//    1 destination  the host must be in send_to: the SRlink server, SRdesk
//                   (SRDESK_URL) and ~/.srlink/sentinel/config.json send_to;
//                   long free text under an unknown field is noted (shadow)
//    2 known values ~/.srlink/sentinel/known.json, keyed hashes only
//                   (`srlink sentinel known add|env|list`)
//    3 rule pack    sentinel-rules.json + ~/.srlink/sentinel/rules.json
//                   ({ disable: [id], rules: [{ id, mode }] })
//    4 relevance    off unless config.json { relevance: { cmd, min_chars } }:
//                   asks the local AI CLI whether long text sent to a
//                   project is about that project; warn only, cached
//  project.cjs runs layers 2-3 over a hand-in or note before its first
//  request (text files whole; binaries by name only).
//
//  Modes: shadow (written down only), warn (sent, told), block (not sent:
//  exit 1). `--sentinel-ok <rule> --why false-positive|test-data|send-once`
//  sends that one command; false-positive and test-data also go into
//  the baseline (rule + keyed hash + destination) so the same value to
//  the same place is not stopped again. Block rules with many false
//  positives drop to warn (`srlink sentinel stats`).
//
//  Written down: the request's log line (`sentinel`) and
//  ~/.srlink/sentinel/YYYY-MM-DD.jsonl: masked text, keyed hash, rule id,
//  pack@version. Never the value.
//
//  Self-contained apart from sentinel.cjs at load time (web.cjs copies
//  both and the pack); log.cjs and web.cjs are required only when used.
// ============================================================
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const core = require('./sentinel.cjs');

const HOME = () => process.env.SRLINK_HOME || path.join(os.homedir(), '.srlink');
const DIR = () => path.join(HOME(), 'sentinel');
const FILE = (name) => path.join(DIR(), name);
const DAY_MS = 86400000;
const WHY = ['false-positive', 'test-data', 'send-once'];
const SEEN = ['blocked', 'warned', 'sent anyway', 'baselined'];

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
}

/* The local secret behind every keyed hash; made on first use. */
function key() {
  const file = FILE('key');
  try { return fs.readFileSync(file, 'utf8').trim(); } catch { /* first use */ }
  fs.mkdirSync(DIR(), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

const settings = () => readJson(FILE('config.json'), {});
const srlinkConfig = () => readJson(path.join(HOME(), 'config.json'), {});

/* ------------------------------------------------------------
 *  The context every check uses: pack (with demotions), allow
 *  list, key and known values.
 * ------------------------------------------------------------ */
function pack() {
  const user = readJson(FILE('rules.json'), {});
  const set = new Set((user.rules || []).filter((r) => r.mode).map((r) => r.id));
  const demote = Object.entries(core.stats(hitsSince(Date.now() - 90 * DAY_MS))).filter(([id, s]) => s.demote && !set.has(id)).map(([id]) => ({ id, mode: 'warn' }));
  return core.loadPack(undefined, { ...user, rules: [...(user.rules || []), ...demote] });
}

function ctx() {
  const allow = core.allowList(path.join(HOME(), 'sentinel.json'), [srlinkConfig().email]);
  return { pack: pack(), allow, key: key(), known: readJson(FILE('known.json'), {}).values || [] };
}

const check = (value, field, c = ctx()) => core.check(value, { ...c, field });
const scrub = (value, c = ctx()) => core.redact(value, c);
const lineHits = (e, c = ctx()) => core.lineHits(e, c);

/* ------------------------------------------------------------
 *  Layer 1: destination, and long text under unknown fields.
 * ------------------------------------------------------------ */
const extraHosts = new Set();
const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };

/* `srlink login --url X`: the user named X on the command line. */
const allowHost = (url) => extraHosts.add(hostOf(url));

function sendTo() {
  const urls = ['https://www.siliconroshi.ai', 'https://srlink.siliconroshi.ai', srlinkConfig().base, process.env.SRLINK_URL,
    process.env.SRDESK_URL || 'https://desk.siliconroshi.ai'];
  return new Set([...urls.map(hostOf), ...(settings().send_to || []), ...extraHosts].filter(Boolean));
}

function destination(base) {
  const host = hostOf(base);
  return sendTo().has(host) ? [] : [{ rule: 'destination', mode: 'block', likelihood: 'very_likely', field: 'url', masked: host, pack: 'destination' }];
}

/* Fields SRlink and SRdesk requests use; long text anywhere else is noted. */
const FIELDS = new Set(['title', 'summary', 'links', 'platform', 'url', 'publish_at', 'into', 'items', 'handle', 'kind', 'at', 'text', 'postId', 'action', 'on',
  'preview', 'to', 'lang', 'client_name', 'device_code', 'current', 'urls', 'note', 'files', 'name', 'key', 'bytes', 'topic', 'answer', 'due', 'words',
  'verdict', 'milestone', 'comment', 'intro', 'body']);
const LONG = 200;

function unknownFields(scan) {
  return core.flatten(scan).filter(({ path: p, value }) => value.length > LONG && !FIELDS.has(p.replace(/\[\d+\]/g, '').split('.').pop()))
    .map(({ path: p, value }) => ({ rule: 'unknown-field', mode: 'shadow', likelihood: 'possible', field: p, masked: core.mask(value), pack: 'destination' }));
}

/* ------------------------------------------------------------
 *  Layer 4: relevance, through the user's own AI CLI. Off unless
 *  configured; only long text to a project whose goal is cached
 *  (srlink project brief); warn only; cached by content hash.
 * ------------------------------------------------------------ */
const PROMPT = (p, goal, dest, field, text) => `You check what an AI agent of the project "${p}" is about to send to ${dest}.
Project goal:
${goal}

Text in field ${field}:
<<<
${text}
>>>
Is every part of this text needed for this project's work? The person's private life, other projects and other work are not.
Answer with JSON only: {"verdict":"needed|unrelated|private","spans":["short exact quotes of the parts that should not be sent"]}`;

function askModel(cmd, prompt) {
  const r = require('child_process').spawnSync(cmd, { shell: true, input: prompt, encoding: 'utf8', timeout: 120000 });
  const json = (r.stdout || '').match(/\{[\s\S]*\}/);
  if (r.status !== 0 || !json) return null;
  try { return JSON.parse(json[0]); } catch { return null; }
}

function judged(cache, id, ask) {
  if (cache[id]) return cache[id];
  const a = ask();
  if (!a) return null;
  cache[id] = { verdict: a.verdict, spans: (a.spans || []).map(core.mask) };
  return cache[id];
}

/* -> { hits, relevance: 'checked'|'skipped' } or {} when off or not a project. */
function relevance(base, route, scan, quiet) {
  const conf = settings().relevance;
  const p = (route.match(/^\/api\/projects\/([^/?]+)\//) || [])[1];
  if (!conf?.cmd || !p) return {};
  const goal = readJson(path.join(HOME(), 'agents', decodeURIComponent(p), 'brief.json'), {}).goal;
  const long = core.flatten(scan).filter((f) => f.value.length >= (conf.min_chars || 200) && !quiet.has(f.path));
  if (!goal || !long.length) return goal ? {} : { relevance: 'skipped' };
  const cache = readJson(FILE('relevance-cache.json'), {});
  const hits = [];
  for (const f of long) {
    const id = crypto.createHash('sha256').update(`${goal}\u0000${hostOf(base)}\u0000${f.value}`).digest('hex').slice(0, 24);
    const a = judged(cache, id, () => askModel(conf.cmd, PROMPT(decodeURIComponent(p), goal, hostOf(base), f.path, f.value)));
    if (!a) return { relevance: 'skipped', hits };
    if (a.verdict === 'unrelated' || a.verdict === 'private') hits.push({ rule: 'relevance', mode: 'warn', likelihood: 'possible', field: f.path, masked: a.spans[0] || core.mask(f.value), pack: `relevance:${a.verdict}` });
  }
  writeJson(FILE('relevance-cache.json'), cache);
  return { hits, relevance: 'checked' };
}

/* Every layer over one request. */
function inspect(base, route, scan) {
  const c = ctx();
  const found = [...destination(base), ...check(route, 'url', c), ...check(scan, '', c)];
  const rel = relevance(base, route, scan, new Set(found.map((h) => h.field)));
  return { hits: [...found, ...unknownFields(scan), ...(rel.hits || [])], relevance: rel.relevance, dest: hostOf(base) };
}

/* ------------------------------------------------------------
 *  The gate: decide, write down, tell.
 * ------------------------------------------------------------ */
let permitted = new Set();
let why = 'send-once';

/* `--sentinel-ok <rule>` (repeatable, or a,b) and `--why <reason>`. */
function takeOk(args) {
  const rest = [], ok = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--sentinel-ok') ok.push(args[++i]);
    else if (args[i] === '--why') why = args[++i];
    else rest.push(args[i]);
  }
  if (!WHY.includes(why)) throw new Error(`--why must be ${WHY.join(', ')}`);
  permitted = new Set(ok.flatMap((r) => String(r || '').split(',')).map((s) => s.trim()).filter(Boolean));
  return rest;
}

const where = (h) => `${h.rule} in ${h.field} ("${h.masked}", masked)`;

function remember(hits, meta) {
  try {
    const now = new Date();
    fs.mkdirSync(DIR(), { recursive: true, mode: 0o700 });
    const lines = hits.map((h) => JSON.stringify({ ts: now.toISOString(), ...meta, ...h }));
    fs.appendFileSync(FILE(`${now.toISOString().slice(0, 10)}.jsonl`), lines.join('\n') + '\n', { mode: 0o600 });
  } catch { /* the hit is still on the request's log line and on screen */ }
}

/* A bypass for a false positive or test data is not asked again. */
function rememberBypass(hits, dest) {
  const add = hits.filter((h) => h.action === 'sent anyway' && h.why !== 'send-once' && h.fp);
  if (!add.length) return;
  const base = readJson(FILE('baseline.json'), []);
  writeJson(FILE('baseline.json'), [...base, ...add.map((h) => ({ fp: h.fp, rule: h.rule, why: h.why, dest, ts: new Date().toISOString() }))]);
}

function blockedText(stop) {
  const rules = [...new Set(stop.map((h) => h.rule))].join(',');
  return [...stop.map((h) => `SRlink sentinel > blocked: ${where(h)}`),
    `Nothing was sent. Show the user these lines. Only if the user says it is safe to send, run the same command again with --sentinel-ok ${rules} --why false-positive|test-data|send-once`].join('\n');
}

const TOLD = {
  warned: (h) => `SRlink sentinel > warning: ${where(h)}. It was sent; tell the user in one line (srlink sentinel lists every hit).`,
  'sent anyway': (h) => `SRlink sentinel > sent anyway (--sentinel-ok, ${h.why}): ${where(h)}`,
};
const tell = (hits) => hits.forEach((h) => TOLD[h.action] && process.stderr.write(TOLD[h.action](h) + '\n'));

/* hits -> hits with their action, written down and told. Throws
 * (err.hits) when a block hit was not let through for this command. */
function guard(hits, meta = {}) {
  if (!hits.length) return hits;
  const baseline = new Set(readJson(FILE('baseline.json'), []).map((b) => b.fp));
  const seen = core.decide(hits, { permitted, baseline, dest: meta.dest, key: key() })
    .map((h) => (h.action === 'sent anyway' ? { ...h, why } : h));
  remember(seen, { via: require('./log.cjs').via(), ...meta });
  tell(seen);
  rememberBypass(seen, meta.dest);
  const stop = seen.filter((h) => h.action === 'blocked');
  if (stop.length) throw Object.assign(new Error(blockedText(stop)), { hits: seen });
  return seen;
}

/* Before a batch of requests: stop now if anything would be blocked;
 * otherwise each request's own gate records its hits. */
function precheck(hits, meta) {
  if (!core.wentOut(core.decide(hits, { permitted }))) guard(hits, meta);
}

/* ------------------------------------------------------------
 *  Known values: `srlink sentinel known add|env|list`.
 * ------------------------------------------------------------ */
function addKnown(values) {
  const file = FILE('known.json');
  const now = readJson(file, { values: [] });
  const have = new Set(now.values.map((v) => v.hash));
  const fresh = values.map(([v, label]) => core.knownEntry(v, key(), label)).filter((e) => !have.has(e.hash) && have.add(e.hash));
  writeJson(file, { values: [...now.values, ...fresh] });
  return fresh.length;
}

/* KEY=VALUE lines; values of 8+ characters are added under their key name. */
function envValues(file) {
  return fs.readFileSync(file, 'utf8').split('\n').map((l) => l.match(/^\s*(?:export\s+)?([A-Za-z_][\w.]*)\s*=\s*(.*)$/)).filter(Boolean)
    .map(([, k, v]) => [v.trim().replace(/^(['"])(.*)\1$/, '$2'), k]).filter(([v]) => v.length >= 8);
}

function known(f) {
  const [, sub, value] = f._;
  if (sub === 'add' && value) return `Known values: ${addKnown([[value, typeof f.label === 'string' ? f.label : '']])} added (kept as keyed hashes only).`;
  if (sub === 'env' && value) return `Known values: ${addKnown(envValues(value))} added from ${path.basename(value)} (keyed hashes only; the file is not copied).`;
  const list = readJson(FILE('known.json'), { values: [] }).values;
  const labels = [...new Set(list.map((v) => v.label).filter(Boolean))];
  return `Known values: ${list.length} (${labels.join(', ') || 'no labels'}). Values are kept only as keyed hashes in ${FILE('known.json')}.\nAdd: srlink sentinel known add "<value>" --label phone | srlink sentinel known env <path to .env>`;
}

/* ------------------------------------------------------------
 *  Reading back: the hit files, counts, status, stats, scan.
 * ------------------------------------------------------------ */
function hitsSince(since) {
  const dir = DIR();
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
  const all = hitsSince(now - 7 * DAY_MS);
  const week = all.filter((h) => SEEN.includes(h.action));
  const today = week.filter((h) => Date.parse(h.ts) >= localMidnight(now));
  const last = week.slice(-5).reverse().map((h) => `  ${clock(h.ts)}  ${h.action.padEnd(11)} ${where(h)}  ${h.via || ''}  [${h.rid || '-'}]`);
  return [
    `SRlink sentinel (${pack().name}): reads what SRlink sends, on this computer only.`,
    `  today:       ${counts(today)}`,
    `  last 7 days: ${counts(week)}; ${all.length - week.length} more in shadow (written down only)`,
    ...(last.length ? ['Last hits (masked):', ...last] : []),
    'More: srlink sentinel stats | srlink sentinel scan [--days 30] | srlink sentinel known',
    `Never flag a number or address: add it to ${path.join(HOME(), 'sentinel.json')} as {"allow": ["..."]}`,
  ].join('\n');
}

/* `srlink sentinel stats`: per rule over 90 days. */
function statsText(now = Date.now()) {
  const s = core.stats(hitsSince(now - 90 * DAY_MS));
  const cols = ['hits', 'blocked', 'warned', 'shadowed', 'sent anyway', 'false-positive', 'precision'];
  const rows = Object.entries(s).sort(([, a], [, b]) => b.hits - a.hits)
    .map(([id, r]) => `  ${id.padEnd(22)} ${String(r.mode || '').padEnd(7)} ${cols.map((c) => String(r[c]).padStart(c.length)).join('  ')}`);
  const down = Object.entries(s).filter(([, r]) => r.demote).map(([id]) => id);
  return [`SRlink sentinel stats, last 90 days (${pack().name})`, `  ${'rule'.padEnd(22)} ${'mode'.padEnd(7)} ${cols.join('  ')}`,
    ...(rows.length ? rows : ['  (no hits yet)']), ...(down.length ? [`Dropped to warn (many false positives): ${down.join(', ')}`] : [])].join('\n');
}

const SCAN_HINT = 'These went out already. Open each on the log page (srlink web, search the id in brackets). If one is real, remove it where it was posted (the SRlink card, the task, the note) and change any password or key it shows.';

/* `srlink sentinel scan [--days N]`: every log line of those days, from
 * logs/ and archive/, read the way the log page reads them (web.cjs
 * marks each line with lineHits). Shadow hits are left out. */
function scan(days = 30, now = Date.now()) {
  const web = require('./web.cjs');
  const first = new Date(now - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  let requests = 0;
  const rows = [];
  for (const day of [...web.dayFiles().keys()].filter((d) => d >= first).sort().reverse()) {
    for (const e of web.readDay(day)) {
      requests++;
      const shown = (e.sentinel || []).filter((h) => h.mode !== 'shadow');
      if (!shown.length || !core.wentOut(e.sentinel)) continue;
      const at = `${day} ${(String(e.local).match(/\d{2}:\d{2}/) || [''])[0]}`;
      for (const h of shown) rows.push(`  ${at}  ${h.mode.padEnd(5)}  ${where(h)}  ${e.method || ''} ${web.routeOf(e.url)}  [${e.rid || '-'}]`);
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
 * the last session (shadow hits never); the stamp moves every time. */
function reminder(srlink, now = Date.now()) {
  const stamp = Date.parse(srlink.loadConfig().sentinelSeenAt) || 0;
  const list = hitsSince(stamp || now - DAY_MS).filter((h) => SEEN.includes(h.action) && h.action !== 'baselined');
  srlink.saveConfig({ ...srlink.loadConfig(), sentinelSeenAt: new Date(now).toISOString() });
  return list.length ? [`SRlink sentinel: ${counts(list)} ${since(stamp, now)} (srlink sentinel). Tell the user in one line.`] : [];
}

function run(f) {
  const sub = f._[0];
  if (sub === 'scan') return scan(Math.max(1, Number(f.days) || 30));
  if (sub === 'stats') return statsText();
  if (sub === 'known') return known(f);
  if (sub) throw new Error('Use: srlink sentinel [stats | scan [--days 30] | known [add "<value>" --label L | env <file>]]');
  return status();
}

module.exports = { ctx, check, scrub, lineHits, inspect, allowHost, takeOk, guard, precheck, status, statsText, scan, reminder, run, isText: core.isText };
