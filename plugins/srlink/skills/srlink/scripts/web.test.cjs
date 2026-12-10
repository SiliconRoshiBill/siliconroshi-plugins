// ============================================================
//  web.cjs -- the local log page: what it lists, what it refuses.
// ============================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.SRLINK_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-web-'));
process.env.SRLINK_WEB_PORT = String(30000 + Math.floor(Math.random() * 20000));
const web = require('./web.cjs');
const home = process.env.SRLINK_HOME;

const line = (o) => JSON.stringify({ local: 'Dec 10 2026 09:20:36 GMT-0800', method: 'GET', url: 'https://x/api/srlink/feed', status: 200, ms: 5, ...o });
function write(sub, day, lines) {
  fs.mkdirSync(path.join(home, sub), { recursive: true });
  fs.writeFileSync(path.join(home, sub, `${day}.jsonl`), lines.map(line).join('\n') + '\n');
}

write('archive', '2026-11-27', [{ via: 'run-sync', rid: 'old1' }]);
write('archive', '2026-12-10', [{ via: 'stale', rid: 'stale' }]);
write('logs', '2026-12-10', [
  { via: 'srlink share', agent: 'Claude Code', rid: 'a1', method: 'POST', url: 'https://x/api/srlink/posts', sent: { title: 'Reach Home Safe <b>' } },
  { via: 'hook', agent: 'Codex', rid: 'a2', status: 500 },
  { via: 'run-sync', rid: 'a3', error: 'ECONNREFUSED', status: undefined },
]);
fs.writeFileSync(path.join(home, 'logs', 'upgrade.log'), 'not a day file\n');

test('days: newest first, archive fills gaps, logs/ wins for the same day', () => {
  assert.deepEqual(web.days(), [
    { day: '2026-12-10', count: 3, errors: 2 },
    { day: '2026-11-27', count: 1, errors: 0 },
  ]);
});

test('rows: newest line first, with the request path only', () => {
  const { rows } = web.rows('2026-12-10', new URLSearchParams());
  assert.deepEqual(rows.map((r) => r.rid), ['a3', 'a2', 'a1']);
  assert.equal(rows[2].path, '/api/srlink/posts');
  assert.equal(rows[2].agent, 'Claude Code');
});

test('rows: search, errors only, command and AI filters', () => {
  const pick = (q) => web.rows('all', new URLSearchParams(q)).rows.map((r) => r.rid);
  assert.deepEqual(pick('q=reach home'), ['a1']);
  assert.deepEqual(pick('errors=1'), ['a3', 'a2']);
  assert.deepEqual(pick('via=run-sync'), ['a3', 'old1']);
  assert.deepEqual(pick('agent=Codex'), ['a2']);
});

/* A fake request through the real handler. */
function call(url, { host = `127.0.0.1:${web.PORT}`, method = 'GET' } = {}) {
  return new Promise((resolve) => {
    const res = {
      writeHead(code, headers) { this.code = code; this.headers = headers; },
      end(body) { resolve({ code: this.code, headers: this.headers, body: String(body) }); },
    };
    web.handle({ url, method, headers: { host } }, res);
  });
}

test('http: the page and the JSON routes answer on this computer', async () => {
  const page = await call('/');
  assert.equal(page.code, 200);
  assert.match(page.body, /<script>/);
  assert.match(page.headers['content-security-policy'], /default-src 'none'/);
  const entry = JSON.parse((await call('/api/entry/2026-12-10/0')).body);
  assert.equal(entry.sent.title, 'Reach Home Safe <b>');
  assert.equal((await call(`/api/health`, { host: `localhost:${web.PORT}` })).code, 200);
});

test('http: other hosts, writes, bad days and bad lines are refused', async () => {
  assert.equal((await call('/api/days', { host: 'evil.example:12108' })).code, 403);
  assert.equal((await call('/api/days', { method: 'POST' })).code, 405);
  assert.equal((await call('/api/day/..%2F..%2Fetc')).code, 404);
  assert.equal((await call('/api/entry/2026-12-10/99')).code, 404);
  assert.equal((await call('/api/entry/2026-12-10/-1')).code, 404);
});

test('page: log values reach the DOM as text only', () => {
  const html = require('./web-page.cjs').html();
  assert.doesNotMatch(html, /innerHTML|__WORDS__/);
  new Function(html.match(/<script>([\s\S]*)<\/script>/)[1]); // parses
  assert.match(html, /textContent/);
});

test('plist: keeps the copied server alive and starts at login', () => {
  const xml = web.plistXml('/tmp/x/web.cjs');
  assert.match(xml, /<string>\/tmp\/x\/web.cjs<\/string><string>--serve<\/string>/);
  assert.match(xml, /<key>KeepAlive<\/key><true\/>/);
});

test('serve: listens on 127.0.0.1 only', async () => {
  const server = web.serve(Number(process.env.SRLINK_WEB_PORT));
  await new Promise((r) => server.on('listening', r));
  assert.equal(server.address().address, '127.0.0.1');
  const r = await fetch(`http://127.0.0.1:${web.PORT}/api/days`);
  assert.equal((await r.json()).length, 2);
  await new Promise((r2) => server.close(r2));
});
