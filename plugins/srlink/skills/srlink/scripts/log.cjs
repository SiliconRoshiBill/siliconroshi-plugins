// ============================================================
//  log.cjs -- every conversation with the SRlink server, on disk.
//
//  Where:  ~/.srlink/logs/YYYY-MM-DD.jsonl   (SRLINK_HOME moves it)
//          Same folder on macOS, Linux and Windows, next to the
//          config and sync.log, so "send me ~/.srlink/logs" is the
//          whole support instruction. Kept forever (about 30 MB a
//          year); `srlink web` shows them in a browser.
//
//  What:   one JSON line per request --
//            ts      UTC instant          local  the user's wall clock
//            rid     request id, also sent as x-srlink-request-id,
//                    so the server's own logs find the same request
//            via     which entry point: "srlink share", "hook", "sync"...
//            agent   which AI ran it: "Claude Code", "Codex"...
//            category what kind of work: account, posts, feed, notify,
//                    project (team tasks), other -- from the route
//            method, url, sent (body), status, ms, got (reply) | error
//          Tokens, device codes and passwords are never written.
//
//  Read:   node srlink.cjs log [N]     last N lines, human-readable
//
//  Logging never breaks the caller: every write is best effort.
// ============================================================

const fs = require('fs');
const path = require('path');

const MAX_FIELD = 1500;
const SECRET = /token|device_code|secret|password|authorization/i;

const logDir = () => path.join(process.env.SRLINK_HOME || path.join(require('os').homedir(), '.srlink'), 'logs');

/* The entry point, from argv alone: "srlink share", "hook", "run-sync". */
function via() {
  const script = path.basename(process.argv[1] || 'node', '.cjs');
  return script === 'srlink' ? `srlink ${process.argv[2] || ''}`.trim() : script;
}

/* Which AI on this computer ran SRlink, from its environment. */
function agentName() {
  if (process.env.CLAUDECODE) return 'Claude Code';
  if (process.env.GEMINI_CLI) return 'Gemini CLI';
  if (Object.keys(process.env).some((k) => k.startsWith('CODEX_'))) return 'Codex';
  return 'SRlink plugin';
}

/* ------------------------------------------------------------
 *  Category: what kind of work a request was, from its route.
 *  First match wins. A caller may pass entry.category itself.
 *  web.cjs uses the same table for lines written before 0.1.60.
 * ------------------------------------------------------------ */
const CATEGORIES = [
  ['project', /^\/api\/(srlink\/)?(project|team|tasks?)(\/|$)/],
  ['account', /^\/api\/srlink\/(device|tokens|handles|login|logout)(\/|$)/],
  ['notify', /^\/api\/(srlink\/broadcasts?|push)(\/|$)/],
  ['posts', /^\/api\/srlink\/(posts|due|to-check)(\/|$)/],
  ['feed', /^\/api\/srlink\/(feed|interact|observed|unmatched|known|claim|following|creator)(\/|$)/],
];

function categoryOf(url) {
  let route = '';
  try { route = new URL(url).pathname; } catch { route = String(url || ''); }
  const hit = CATEGORIES.find(([, re]) => re.test(route));
  return hit ? hit[0] : 'other';
}

/* Deep copy with every secret-looking key blanked. */
function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET.test(k) ? '[redacted]' : redact(v)]));
}

const clip = (v) => {
  if (v === undefined) return undefined;
  const s = JSON.stringify(redact(v));
  return s.length > MAX_FIELD ? `${s.slice(0, MAX_FIELD)}...(${s.length} chars)` : JSON.parse(s);
};

function record(entry) {
  try {
    const dir = logDir();
    const now = new Date();
    const file = path.join(dir, `${now.toISOString().slice(0, 10)}.jsonl`);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const line = { ts: now.toISOString(), local: now.toString().slice(4, 33), via: via(), agent: agentName(), category: categoryOf(entry.url), ...entry, sent: clip(entry.sent), got: clip(entry.got) };
    fs.appendFileSync(file, JSON.stringify(line) + '\n', { mode: 0o600 });
  } catch { /* a log that cannot be written must not stop the request */ }
}

/* Last n lines across the newest files, one readable row each. */
function tail(n = 20) {
  const dir = logDir();
  if (!fs.existsSync(dir)) return `No SRlink log yet (${dir}).`;
  const lines = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort()
    .flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean)).slice(-n);
  const row = (l) => {
    try {
      const e = JSON.parse(l);
      const what = e.error ? `ERROR ${e.error}` : `${e.status} ${e.ms}ms`;
      const show = (v) => (typeof v === 'string' ? v : JSON.stringify(v ?? null));
      return `${e.local}  ${e.via.padEnd(16)} ${e.method || ''} ${e.url || ''}  ${what}  [${e.rid || '-'}]\n    sent ${show(e.sent)}\n    got  ${show(e.got)}`;
    } catch { return l; }
  };
  return [`${dir}`, ...lines.map(row)].join('\n');
}

module.exports = { record, tail, redact, logDir, agentName, categoryOf, CATEGORIES };
