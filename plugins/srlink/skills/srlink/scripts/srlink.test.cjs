// ============================================================
//  srlink.cjs -- timezone-dependent helpers, and (at the end) the
//  comments-only rule: the CLI never reports or marks likes.
//
//  Run once per machine timezone, as the owner asked:
//    TZ=America/New_York node --test skills/srlink/scripts/srlink.test.cjs
//    TZ=America/Los_Angeles node --test skills/srlink/scripts/srlink.test.cjs
//  (plain `npm test` runs it too, under whatever TZ the shell has.)
//
//  `toAbsoluteISO` and `localTime` both read this process's own
//  timezone (via Date()/Intl's implicit default, which Node sets
//  from TZ at startup) -- the whole point being that a bare local
//  time means something different depending on who runs the CLI.
// ============================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const { toISO, localTime, toAbsoluteISO } = require('./srlink.cjs');

const TZ = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone;

test('toISO: a naive D1 timestamp gets a Z; an offset is left alone', () => {
  assert.equal(toISO('2026-10-26 05:30:00'), '2026-10-26T05:30:00Z');
  assert.equal(toISO('2026-10-26T05:30:00Z'), '2026-10-26T05:30:00Z');
  assert.equal(toISO('2026-10-26T05:30:00-07:00'), '2026-10-26T05:30:00-07:00');
});

test('toAbsoluteISO: an input that already carries an offset/Z is untouched', () => {
  assert.equal(toAbsoluteISO('2026-11-01T19:00:00-07:00'), '2026-11-01T19:00:00-07:00');
  assert.equal(toAbsoluteISO('2026-11-01T19:00:00Z'), '2026-11-01T19:00:00Z');
});

test(`toAbsoluteISO: a bare local time is read in this process's own zone (${TZ})`, () => {
  /* Away from any DST boundary, so -04:00/-07:00 (not -05:00/-08:00)
   * hold for both US zones this script is tested under. */
  const bare = '2026-10-20T19:00:00';
  const absolute = toAbsoluteISO(bare);
  assert.match(absolute, /Z$/);
  if (TZ === 'America/New_York') assert.equal(absolute, '2026-10-20T23:00:00.000Z');
  if (TZ === 'America/Los_Angeles') assert.equal(absolute, '2026-10-21T02:00:00.000Z');
  /* Whatever the zone, converting back must land on 19:00 again --
   * this is the real contract, true for any TZ this runs under. */
  const wallClock = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(absolute));
  assert.equal(wallClock, '19:00');
});

test(`localTime: prints a UTC instant in this process's own zone (${TZ}) with a short zone name`, () => {
  const text = localTime('2026-10-26 05:30:00');
  if (TZ === 'America/New_York') { assert.match(text, /01:30\s*AM/); assert.match(text, /EDT/); }
  if (TZ === 'America/Los_Angeles') { assert.match(text, /10:30\s*PM/); assert.match(text, /PDT/); }
  assert.match(text, /2026/);
});

test('localTime: unparseable input is returned as-is', () => {
  assert.equal(localTime('not-a-date'), 'not-a-date');
});

// ------------------------------------------------------------
//  Likes are off (owner, 2026-11-06): SRlink counts comments only.
// ------------------------------------------------------------
const { commentItems, flags, mark, LIKES_OFF } = require('./srlink.cjs');

test('observed: only comments are reported, with their time when given', () => {
  assert.deepEqual(commentItems(['bo@2026-11-01T10:00:00Z', 'cy']), [
    { handle: 'bo', kind: 'comment', at: '2026-11-01T10:00:00Z' },
    { handle: 'cy', kind: 'comment', at: undefined },
  ]);
  assert.deepEqual(commentItems(['Bo Li@2026-11-01T10:00:00Z :: Love the 3 steps :: really', 'cy :: ']), [
    { handle: 'Bo Li', kind: 'comment', at: '2026-11-01T10:00:00Z', text: 'Love the 3 steps :: really' },
    { handle: 'cy', kind: 'comment', at: undefined },
  ]);
  assert.deepEqual(flags(['--comment', 'bo', '--like', 'cy']).comment, ['bo']);
  assert.equal(Array.isArray(flags(['--like', 'cy']).like), false);
});

test('mark liked: answered locally, nothing sent to the server', async () => {
  assert.deepEqual(await mark(7, 'liked', true), { ok: true, ignored: LIKES_OFF });
});

// ------------------------------------------------------------
//  No scheduled cards (owner, 2026-11-29): only a post that is out
//  is registered; the old waiting files are removed.
// ------------------------------------------------------------
test('share: a future time or a pending link is not out yet', () => {
  const { notOutYet } = require('./srlink.cjs');
  const later = new Date(Date.now() + 3600_000).toISOString();
  const url = [{ platform: 'x', url: 'https://x.com/a/status/1' }];
  assert.equal(notOutYet({ links: url, publishAt: later }), true);
  assert.equal(notOutYet({ links: [{ platform: 'x', url: 'pending' }] }), true);
  assert.equal(notOutYet({ links: url, publishAt: '2026-01-01T00:00:00Z' }), false);
  assert.equal(notOutYet({ links: url }), false);
});

test('share CLI: a scheduled post prints the one line, registers nothing, exits 0; old waiting files go', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const { execFileSync } = require('child_process');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-notout-'));
  for (const f of ['waiting.json', 'due.json']) fs.writeFileSync(path.join(home, f), '{}');
  const out = execFileSync(process.execPath, [path.join(__dirname, 'srlink.cjs'), 'share', '--title', 'T', '--link', 'x=pending'],
    { env: { ...process.env, SRLINK_HOME: home }, encoding: 'utf8' });
  assert.match(out, /^Not registered: SRlink registers a post once it is out\./);
  assert.equal(fs.existsSync(path.join(home, 'waiting.json')) || fs.existsSync(path.join(home, 'due.json')), false);
  fs.rmSync(home, { recursive: true, force: true });
});

test('broadcast: empty or too long never reaches the server', async () => {
  const { broadcast } = require('./srlink.cjs');
  await assert.rejects(broadcast([' '], false), /Nothing to send/);
  await assert.rejects(broadcast(['x'.repeat(201)], true), /200 characters/);
});

test('share: a refused post is reported to /api/srlink/share-fail; not logged in sends nothing', async () => {
  const http = require('http');
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const seen = [];
  const server = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      seen.push({ url: req.url, body: b ? JSON.parse(b) : null });
      res.writeHead(req.url === '/api/srlink/posts' ? 400 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(req.url === '/api/srlink/posts' ? { error: 'bad_links' } : { ok: true }));
    });
  });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-fail-'));
  const { execFileSync } = require('child_process');
  const run = (args) => { try { execFileSync(process.execPath, [path.join(__dirname, 'srlink.cjs'), ...args], { env: { ...process.env, SRLINK_HOME: home }, encoding: 'utf8', stdio: 'pipe' }); } catch { /* exit 1 */ } };
  try {
    run(['share', '--title', 'T', '--link', 'rednote=https://www.xiaohongshu.com/explore/x']);
    assert.equal(seen.length, 0);
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ token: 'srl_test', base }));
    await new Promise((resolve) => {
      require('child_process').execFile(process.execPath, [path.join(__dirname, 'srlink.cjs'), 'share', '--title', 'T', '--link', 'rednote=https://www.xiaohongshu.com/explore/x'],
        { env: { ...process.env, SRLINK_HOME: home, SRLINK_URL: base } }, () => resolve());
    });
    const fail = seen.find((s) => s.url === '/api/srlink/share-fail');
    assert.ok(fail, JSON.stringify(seen));
    assert.equal(fail.body.reason, '400 bad_links');
    assert.equal(fail.body.platform, 'xiaohongshu');
    assert.equal(fail.body.url, 'https://www.xiaohongshu.com/explore/x');
  } finally {
    server.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
