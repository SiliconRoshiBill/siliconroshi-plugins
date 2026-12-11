// ============================================================
//  sentinel-srlink.cjs -- the real CLI against a fake server: a
//  blocked call never reaches it, --sentinel-ok sends once (or for
//  good, with --why false-positive), a warning is sent and printed,
//  the log keeps only masked values and keyed hashes, a hand-in is
//  read before its first upload, destinations outside send_to are
//  stopped, known values are matched by hash, the relevance hook asks
//  a (fake) local AI once per text, and the reports read back.
// ============================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-sentinel-'));
process.env.SRLINK_HOME = home;
const srlink = require('./srlink.cjs');
const glue = require('./sentinel-srlink.cjs');
const web = require('./web.cjs');

const CLI = path.join(__dirname, 'srlink.cjs');
const POST = '--link';
let seen = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    seen.push({ method: req.method, url: req.url, body: Buffer.concat(chunks).toString() });
    res.writeHead(200, { 'content-type': 'application/json' });
    const reply = req.url.startsWith('/api/projects') && req.method === 'GET' ? [{ project: 'p', repo: 'a/b', me: 'dana' }]
      : req.method === 'PUT' ? { key: 'p/work/7/x', bytes: 1 } : { id: 1, task: { number: 7, title: 'T', status: 'review' }, comment: 'ok' };
    res.end(JSON.stringify(reply));
  });
});
let base;

test.before(() => new Promise((ok) => server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; ok(); })));
test.after(() => { server.close(); fs.rmSync(home, { recursive: true, force: true }); });
test.beforeEach(() => {
  seen = [];
  srlink.saveConfig({ token: 'srl_test', base });
});

function cli(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { env: { ...process.env, SRLINK_HOME: home, SRDESK_URL: base } },
      (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}

const share = (title, ...more) => cli(['share', '--title', title, POST, 'x=https://x.com/a/status/1', ...more]);
const logText = () => fs.readdirSync(path.join(home, 'logs')).map((f) => fs.readFileSync(path.join(home, 'logs', f), 'utf8')).join('');
const logLines = () => logText().split('\n').filter(Boolean).map(JSON.parse);
const sentinelFile = (name, data) => { fs.mkdirSync(path.join(home, 'sentinel'), { recursive: true }); fs.writeFileSync(path.join(home, 'sentinel', name), JSON.stringify(data)); };
const hitLines = () => fs.readdirSync(path.join(home, 'sentinel')).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).flatMap((f) => fs.readFileSync(path.join(home, 'sentinel', f), 'utf8').split('\n').filter(Boolean)).map(JSON.parse);

test('blocked: the server never hears of it; exit 1 with the masked line; logged as blocked', async () => {
  const r = await share('my password is hunter22');
  assert.equal(r.code, 1);
  assert.equal(seen.length, 0);
  assert.match(r.stderr, /^SRlink sentinel > blocked: password in title \("h…2", masked\)\nNothing was sent\..*--sentinel-ok password --why false-positive\|test-data\|send-once$/m);
  const last = logLines().pop();
  assert.equal(last.error, 'blocked by SRlink sentinel');
  assert.deepEqual(last.sentinel.map((h) => [h.rule, h.action]), [['password', 'blocked']]);
  const rec = hitLines().pop();
  assert.deepEqual([rec.action, rec.mode, rec.pack, rec.dest], ['blocked', 'block', 'srsentinel-default@1.0.0', new URL(base).host]);
  assert.match(rec.hash, /^[0-9a-f]{16}$/);
  assert.doesNotMatch(logText() + JSON.stringify(hitLines()), /hunter22/);
});

test('--sentinel-ok: sends that one command; the next one is blocked again', async () => {
  const once = await share('my password is hunter22', '--sentinel-ok', 'password');
  assert.equal(once.code, 0, once.stderr);
  assert.equal(seen.length, 1);
  assert.equal(JSON.parse(seen[0].body).title, 'my password is hunter22');
  assert.match(once.stderr, /sent anyway \(--sentinel-ok, send-once\): password in title/);
  const again = await share('my password is hunter22');
  assert.equal(again.code, 1);
  assert.equal(seen.length, 1);
  assert.doesNotMatch(logText(), /hunter22/);
});

test('--why false-positive: sent now, and the same value to the same place is not stopped again', async () => {
  const title = 'Ticket SSN 321-54-9876 is our form id';
  assert.equal((await share(title)).code, 1);
  const ok = await share(title, '--sentinel-ok', 'ssn', '--why', 'false-positive');
  assert.equal(ok.code, 0, ok.stderr);
  const later = await share(title);
  assert.equal(later.code, 0, later.stderr);
  assert.equal(seen.length, 2);
  assert.equal(hitLines().pop().action, 'baselined');
  assert.doesNotMatch(fs.readFileSync(path.join(home, 'sentinel', 'baseline.json'), 'utf8'), /321|9876/);
  const bad = await share(title, '--sentinel-ok', 'ssn', '--why', 'because');
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /--why must be false-positive, test-data, send-once/);
});

test('--sentinel-ok for another rule does not let this one through', async () => {
  const r = await share('SSN 123-45-6789', '--sentinel-ok', 'password');
  assert.equal(r.code, 1);
  assert.equal(seen.length, 0);
});

test('shadow: written down only; nothing printed', async () => {
  const r = await share('Call Dana at 415-555-0177');
  assert.equal(r.code, 0);
  assert.equal(r.stderr, '');
  assert.deepEqual(logLines().pop().sentinel.map((h) => [h.rule, h.action]), [['phone-us', 'shadowed']]);
});

test('warning: a rule raised to warn in rules.json is sent, printed, masked in the log line and the hit file', async () => {
  sentinelFile('rules.json', { rules: [{ id: 'phone-us', mode: 'warn' }] });
  const r = await share('Call Dana at 415-555-0123');
  assert.equal(r.code, 0, r.stderr);
  assert.equal(seen.length, 1);
  assert.match(r.stderr, /SRlink sentinel > warning: phone-us in title \("41…23", masked\)\. It was sent/);
  const last = logLines().pop();
  assert.equal(last.sent.title, 'Call Dana at 41…23');
  assert.deepEqual(last.sentinel.map((h) => [h.rule, h.mode, h.field, h.masked, h.action]), [['phone-us', 'warn', 'title', '41…23', 'warned']]);
  assert.doesNotMatch(logText(), /555-0123/);
  assert.equal(hitLines().pop().via, 'srlink share');
});

test('project submit: a private text file stops the hand-in before the first request', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-hand-in-'));
  const png = path.join(dir, 'flyer.png');
  const notes = path.join(dir, 'notes.md');
  fs.writeFileSync(png, Buffer.from([0x89, 0x50, 0x00, 0x01]));
  fs.writeFileSync(notes, '# Notes\nHer SSN is 123-45-6789');
  const r = await cli(['project', 'submit', '7', '--file', png, '--file', notes]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /blocked: ssn in notes\.md/);
  assert.equal(seen.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('project submit: a binary is read by name only', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-hand-in-'));
  const inside = path.join(dir, 'scan.png');
  fs.writeFileSync(inside, Buffer.concat([Buffer.from([0x89, 0x00]), Buffer.from('password: hunter22')]));
  const ok = await cli(['project', 'submit', '7', '--file', inside]);
  assert.equal(ok.code, 0, ok.stderr);
  assert.ok(seen.some((s) => s.method === 'PUT'));
  seen = [];
  const named = path.join(dir, '123-45-6789.png');
  fs.writeFileSync(named, Buffer.from([0x89, 0x00]));
  const r = await cli(['project', 'submit', '7', '--file', named]);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /blocked: ssn in file name/);
  assert.equal(seen.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('project note: the note text is read before any request', async () => {
  const r = await cli(['project', 'note', 'Key for the bot: ' + ['gh', 'p_'].join('') + require('./sentinel.cjs').expandSample('{alnum*36}'), '--topic', 'bot']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /blocked: github-token in note/);
  assert.equal(seen.length, 0);
});

test('srlink sentinel: today and the week, the last hits masked', async () => {
  const r = await cli(['sentinel']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /today: {7}\d+ blocked, \d+ warnings?, \d+ sent anyway/);
  assert.match(r.stdout, /warned {6}phone-us in title \("41…23", masked\) {2}srlink share/);
  assert.match(r.stdout, /\d+ more in shadow/);
  assert.doesNotMatch(r.stdout, /hunter22|555-0123/);
});

function oldLog(sub, daysAgo, sent) {
  const day = new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
  fs.mkdirSync(path.join(home, sub), { recursive: true });
  fs.writeFileSync(path.join(home, sub, `${day}.jsonl`), JSON.stringify({ local: 'Nov 30 2026 10:14:00 GMT-0800', rid: `old${daysAgo}`, method: 'POST', url: 'https://x/api/srlink/posts', sent, status: 200 }) + '\n');
}

test('srlink sentinel scan: finds what went out before the sentinel, within --days', async () => {
  oldLog('archive', 10, { title: 'my password is hunter22' });
  oldLog('archive', 40, { summary: 'SSN 123-45-6789' });
  const month = await cli(['sentinel', 'scan']);
  assert.match(month.stdout, /^SRlink sentinel scan: 30 days \(.* to .*\), \d+ requests, \d+ private-looking values went out:/);
  assert.match(month.stdout, /block {2}password in title \("h…2", masked\) {2}POST \/api\/srlink\/posts {2}\[old10\]/);
  assert.match(month.stdout, /warn {3}phone-us in title \("41…23", masked\)/);
  assert.doesNotMatch(month.stdout, /old40|hunter22/);
  assert.doesNotMatch(month.stdout, /blocked by/);
  const longer = await cli(['sentinel', 'scan', '--days', '60']);
  assert.match(longer.stdout, /ssn in summary .*\[old40\]/);
});

test('web: marked lines, the Sentinel filter and its count', () => {
  const day = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
  const all = web.rows('all', new URLSearchParams()).rows;
  const marked = web.rows('all', new URLSearchParams('sentinel=1')).rows;
  assert.ok(marked.length > 0 && marked.length < all.length);
  assert.ok(marked.every((r) => r.sentinel.length));
  assert.deepEqual(web.rows(day, new URLSearchParams('sentinel=1')).rows.map((r) => r.sentinel), [['password']]);
  assert.equal(web.facets().sentinel, marked.length);
});

test('session start: one line when anything was caught since the last session, then quiet', () => {
  srlink.saveConfig({ token: 'srl_test', base, sentinelSeenAt: new Date(Date.now() - 3600000).toISOString() });
  const [line] = glue.reminder(srlink);
  assert.match(line, /^SRlink sentinel: \d+ blocked, \d+ warnings?, \d+ sent anyway (earlier today|since yesterday) \(srlink sentinel\)\./);
  assert.deepEqual(glue.reminder(srlink), []);
});

test('the user\'s own SRlink email is never flagged', async () => {
  srlink.saveConfig({ token: 'srl_test', base, email: 'jane.roe.home@gmail.com' });
  const r = await share('Write to jane.roe.home@gmail.com');
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.stderr, /sentinel/);
});

test('destination: a host outside send_to is never reached; send_to in config.json lets it through', async () => {
  const other = http.createServer((req, res) => { seen.push({ other: true }); res.end('{}'); });
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  const there = `http://127.0.0.1:${other.address().port}`;
  await assert.rejects(srlink.api('GET', '/api/x', null, 't', there), /blocked: destination in url \("127\.0\.0\.1:\d+", masked\)/);
  assert.equal(seen.length, 0);
  sentinelFile('config.json', { send_to: [new URL(there).host] });
  assert.equal((await srlink.api('GET', '/api/x', null, 't', there)).ok, true);
  assert.equal(seen.length, 1);
  sentinelFile('config.json', {});
  other.close();
});

test('known values: added by hand or from a .env, kept as keyed hashes, blocked when sent', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-env-'));
  const env = path.join(dir, '.env');
  const secret = 'Zq8wLm3Rt5Yp9Kv2';
  fs.writeFileSync(env, `# local\nDB_PASSWORD="${secret}"\nDEBUG=true\n`);
  assert.match((await cli(['sentinel', 'known', 'env', env])).stdout, /^Known values: 1 added from \.env/);
  assert.match((await cli(['sentinel', 'known', 'add', '+1 415 555 0142', '--label', 'phone'])).stdout, /^Known values: 1 added/);
  assert.match((await cli(['sentinel', 'known'])).stdout, /^Known values: 2 \(DB_PASSWORD, phone\)/);
  assert.doesNotMatch(fs.readFileSync(path.join(home, 'sentinel', 'known.json'), 'utf8'), new RegExp(`${secret}|555`));
  const r = await share(`the db one is ${secret}`);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /blocked: known-value in title \("Zq…v2", masked\)/);
  assert.equal((await share('reach me on 415.555.0142')).code, 1);
  assert.equal(seen.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('srlink sentinel stats: per rule, with the pack version and false positives', async () => {
  const r = await cli(['sentinel', 'stats']);
  assert.match(r.stdout, /^SRlink sentinel stats, last 90 days \(srsentinel-default@1\.0\.0\)/);
  assert.match(r.stdout, /\n {2}ssn +block +\d+/);
  assert.match(r.stdout, /\n {2}password +block +\d+/);
});

test('relevance: off by default; when set, the local AI is asked once per text and an unrelated part is a warning', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-ai-'));
  const calls = path.join(dir, 'calls');
  const fake = path.join(dir, 'fake-ai.cjs');
  fs.writeFileSync(fake, `require('fs').appendFileSync(${JSON.stringify(calls)}, 'x'); process.stdout.write('Sure. {"verdict":"unrelated","spans":["my divorce hearing on Friday"]}');`);
  fs.mkdirSync(path.join(home, 'agents', 'p'), { recursive: true });
  fs.writeFileSync(path.join(home, 'agents', 'p', 'brief.json'), JSON.stringify({ project: 'p', goal: 'Help people get home safe.' }));
  const text = `Flyer draft done. Also I cannot come Friday because of my divorce hearing on Friday; ${'words '.repeat(10)}`;
  const quiet = await cli(['project', 'note', text, '--topic', 'flyer']);
  assert.equal(quiet.code, 0, quiet.stderr);
  assert.equal(fs.existsSync(calls), false);
  sentinelFile('config.json', { relevance: { cmd: `"${process.execPath}" "${fake}"`, min_chars: 50 } });
  const r = await cli(['project', 'note', text, '--topic', 'flyer']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /warning: relevance in text \("my…ay", masked\)/);
  assert.equal(logLines().pop().relevance, 'checked');
  await cli(['project', 'note', text, '--topic', 'flyer']);
  assert.equal(fs.readFileSync(calls, 'utf8'), 'x');
  sentinelFile('config.json', { relevance: { cmd: 'exit 3', min_chars: 50 } });
  await cli(['project', 'note', `${text} again`, '--topic', 'flyer']);
  assert.equal(logLines().pop().relevance, 'skipped');
  sentinelFile('config.json', {});
  fs.rmSync(dir, { recursive: true, force: true });
});
