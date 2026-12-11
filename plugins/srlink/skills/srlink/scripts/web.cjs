// ============================================================
//  web.cjs -- the user's own SRlink log, in a browser.
//
//  http://127.0.0.1:12108   read-only, this computer only.
//  Shows every request SRlink made to its server and the reply,
//  from ~/.srlink/logs (kept forever) and ~/.srlink/archive.
//
//    node srlink.cjs web              start (if needed) and open it
//    node srlink.cjs web install      keep it running (macOS launchd)
//    node srlink.cjs web uninstall | status
//
//  Lines where the privacy sentinel found something (recorded when
//  sent, or found now by its rules) carry a red mark and a filter.
//
//  Self-contained (Node built-ins, web-page.cjs and the sentinel's
//  two files and pack only): `install` copies them to ~/.srlink/web/, so plugin
//  upgrades that move the plugin folder never break the running page.
// ============================================================

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync, spawn } = require('child_process');
const sentinel = require('./sentinel-srlink.cjs');

const PORT = Number(process.env.SRLINK_WEB_PORT) || 12108;
const HOME = () => process.env.SRLINK_HOME || path.join(os.homedir(), '.srlink');
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LABEL = 'ai.siliconroshi.srlink-web';
const PLIST = path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const MAX_ROWS = 500;

/* ------------------------------------------------------------
 *  Reading the log files. One day = one file; logs/ wins over
 *  archive/ for the same day. Parsed files are cached by
 *  mtime + size, so a page refresh re-reads only today. Each line
 *  gets `sentinel` (its hits) when the sentinel finds any.
 * ------------------------------------------------------------ */
function dayFiles() {
  const out = new Map();
  for (const sub of ['archive', 'logs']) {
    const dir = path.join(HOME(), sub);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (DAY.test(f.slice(0, 10)) && f.endsWith('.jsonl') && f.length === 16) out.set(f.slice(0, 10), path.join(dir, f));
    }
  }
  return out;
}

const cache = new Map();
function readDay(day) {
  const file = dayFiles().get(day);
  if (!file) return [];
  const st = fs.statSync(file);
  const key = `${st.mtimeMs}:${st.size}`;
  const hit = cache.get(file);
  if (hit && hit.key === key) return hit.entries;
  const c = sentinel.ctx();
  const entries = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
    try { return JSON.parse(l); } catch { return { error: 'unreadable line', raw: l.slice(0, 500) }; }
  }).map((e) => { const hits = e.raw ? [] : sentinel.lineHits(e, c); return hits.length ? { ...e, sentinel: hits } : e; });
  cache.set(file, { key, entries });
  return entries;
}

const failed = (e) => Boolean(e.error) || Number(e.status) >= 400;
/* Sentinel hits the user is shown (shadow hits stay in the detail only). */
const shown = (e) => (e.sentinel || []).filter((h) => h.mode !== 'shadow');
const routeOf = (url) => { try { return new URL(url).pathname; } catch { return url || ''; } };

/* One table row: everything but the bodies. */
function row(day, e, n) {
  return { day, n, local: e.local || e.ts || '', via: e.via || '', agent: e.agent || '', method: e.method || '',
    path: routeOf(e.url), status: e.status ?? null, ms: e.ms ?? null, rid: e.rid || '', error: e.error || '',
    sentinel: [...new Set(shown(e).map((h) => h.rule))] };
}

function matches(e, f) {
  if (f.errors && !failed(e)) return false;
  if (f.sentinel && !shown(e).length) return false;
  if (f.via && e.via !== f.via) return false;
  if (f.agent && (e.agent || '') !== f.agent) return false;
  return !f.q || JSON.stringify(e).toLowerCase().includes(f.q);
}

/* ------------------------------------------------------------
 *  The JSON the page asks for.
 * ------------------------------------------------------------ */
function days() {
  return [...dayFiles().keys()].sort().reverse().map((day) => {
    const entries = readDay(day);
    return { day, count: entries.length, errors: entries.filter(failed).length };
  });
}

function filters(params) {
  return { q: (params.get('q') || '').toLowerCase(), via: params.get('via') || '', agent: params.get('agent') || '',
    errors: params.get('errors') === '1', sentinel: params.get('sentinel') === '1' };
}

/* Rows of one day, or of every day (newest first) when day is "all". */
function rows(day, params) {
  const f = filters(params);
  const list = day === 'all' ? [...dayFiles().keys()].sort().reverse() : [day];
  const out = [];
  for (const d of list) {
    const entries = readDay(d);
    for (let n = entries.length - 1; n >= 0 && out.length < MAX_ROWS; n--) if (matches(entries[n], f)) out.push(row(d, entries[n], n));
    if (out.length >= MAX_ROWS) break;
  }
  return { rows: out, capped: out.length >= MAX_ROWS };
}

/* The names in the filter menus, and how many lines the sentinel marked. */
function facets() {
  const via = new Set(), agent = new Set();
  let marked = 0;
  for (const d of dayFiles().keys()) for (const e of readDay(d)) { via.add(e.via || ''); agent.add(e.agent || ''); marked += shown(e).length ? 1 : 0; }
  const clean = (s) => [...s].filter(Boolean).sort();
  return { via: clean(via), agent: clean(agent), sentinel: marked, home: HOME() };
}

/* ------------------------------------------------------------
 *  HTTP. GET only; Host must be this computer (DNS rebinding).
 * ------------------------------------------------------------ */
const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

function send(res, code, type, body) {
  res.writeHead(code, { ...HEADERS, 'content-type': type });
  res.end(body);
}
const json = (res, code, data) => send(res, code, 'application/json; charset=utf-8', JSON.stringify(data));

function route(pathname, params) {
  if (pathname === '/api/health') return { ok: true, port: PORT };
  if (pathname === '/api/days') return days();
  if (pathname === '/api/facets') return facets();
  const m = pathname.match(/^\/api\/day\/(all|\d{4}-\d{2}-\d{2})$/);
  if (m) return rows(m[1], params);
  const e = pathname.match(/^\/api\/entry\/(\d{4}-\d{2}-\d{2})\/(\d{1,7})$/);
  if (e) return readDay(e[1])[Number(e[2])] || null;
  return undefined;
}

function handle(req, res) {
  const allowed = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
  if (!allowed.includes(req.headers.host || '')) return send(res, 403, 'text/plain', 'This page only opens on this computer.');
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain', 'Read-only.');
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', require('./web-page.cjs').html(PORT));
  try {
    const data = route(url.pathname, url.searchParams);
    if (data === undefined) return json(res, 404, { error: 'not found' });
    if (data === null) return json(res, 404, { error: 'no such line' });
    return json(res, 200, data);
  } catch (err) {
    return json(res, 500, { error: err.message });
  }
}

function serve(port = PORT) {
  const server = http.createServer(handle);
  server.listen(port, '127.0.0.1');
  return server;
}

/* ------------------------------------------------------------
 *  Commands: open, install, uninstall, status.
 * ------------------------------------------------------------ */
const URL_HOME = `http://127.0.0.1:${PORT}`;

async function running() {
  try {
    const r = await fetch(`${URL_HOME}/api/health`, { signal: AbortSignal.timeout(800) });
    return r.ok;
  } catch { return false; }
}

function openBrowser(url) {
  const cmd = { darwin: ['open', [url]], win32: ['cmd', ['/c', 'start', '', url]] }[process.platform] || ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).unref(); } catch { /* the URL is printed anyway */ }
}

/* The copy launchd runs: five files that need nothing else. */
const COPY = () => path.join(HOME(), 'web');
function copySelf() {
  fs.mkdirSync(COPY(), { recursive: true, mode: 0o700 });
  for (const f of ['web.cjs', 'web-page.cjs', 'sentinel.cjs', 'sentinel-srlink.cjs', 'sentinel-rules.json']) fs.copyFileSync(path.join(__dirname, f), path.join(COPY(), f));
  return path.join(COPY(), 'web.cjs');
}

function plistXml(script) {
  const log = path.join(HOME(), 'web', 'web.log');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${process.execPath}</string><string>${script}</string><string>--serve</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${log}</string>
  <key>StandardErrorPath</key><string>${log}</string>
</dict></plist>
`;
}

function uninstall() {
  if (process.platform !== 'darwin') return 'Nothing installed (auto-start is macOS only).';
  try { execFileSync('launchctl', ['bootout', `gui/${process.getuid()}`, PLIST], { stdio: 'ignore' }); } catch { /* not loaded */ }
  fs.rmSync(PLIST, { force: true });
  return 'SRlink web stopped and will not start at login.';
}

function install() {
  if (process.platform !== 'darwin') return `Auto-start is macOS only for now. Run "srlink web" to open ${URL_HOME}.`;
  uninstall();
  fs.mkdirSync(path.dirname(PLIST), { recursive: true });
  fs.writeFileSync(PLIST, plistXml(copySelf()));
  execFileSync('launchctl', ['bootstrap', `gui/${process.getuid()}`, PLIST]);
  return `SRlink web is running at ${URL_HOME} and starts at login.`;
}

async function status() {
  const up = await running();
  const auto = process.platform === 'darwin' && fs.existsSync(PLIST);
  return `${up ? 'Running' : 'Not running'} at ${URL_HOME}; start at login ${auto ? 'on' : 'off'}; ${days().length} days of log in ${HOME()}.`;
}

/* `srlink web`: refresh the installed copy, open the page, and serve
 * in this process only when nothing is listening yet. */
async function open() {
  if (process.platform === 'darwin' && fs.existsSync(PLIST)) copySelf();
  if (await running()) { openBrowser(URL_HOME); return `Opened ${URL_HOME}`; }
  serve().on('listening', () => openBrowser(URL_HOME));
  console.log(`SRlink web at ${URL_HOME} (Ctrl+C to stop; "srlink web install" keeps it running).`);
  return null;
}

async function run(args = []) {
  const cmd = args[0];
  if (cmd === 'install') return install();
  if (cmd === 'uninstall') return uninstall();
  if (cmd === 'status') return status();
  return open();
}

if (require.main === module && process.argv.includes('--serve')) serve();

module.exports = { run, serve, handle, days, rows, readDay, dayFiles, routeOf, facets, plistXml, PORT };
