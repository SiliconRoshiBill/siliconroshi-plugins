// ============================================================
//  sentinel.cjs -- each rule fires on a real-looking value and stays
//  quiet on public numbers, role mailboxes and look-alikes; hits name
//  the field and never hold the full value.
//
//  Secret-looking fixtures are built at run time ('sk' + '-' ...) so
//  this file itself never looks like it holds a key.
// ============================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sentinel = require('./sentinel.cjs');

const rules = (text, ctx) => sentinel.check(text, ctx).map((h) => `${h.level}:${h.rule}`);
const A = 'abcdefghijklmnopqrstuvwxyz0123456789';

const POSITIVE = [
  ['block:private-key', ['-----BEGIN ', 'RSA PRIVATE KEY-----\nMIIEow...'].join('')],
  ['block:srlink-token', `my token ${'srl'}_${A.slice(0, 24)}`],
  ['block:api-key', `key ${'sk'}-${'proj'}-${A}`],
  ['block:github-token', `${'gh'}p_${A}AB`],
  ['block:slack-token', `${'xo'}xb-1234567890-abcdef`],
  ['block:aws-key', `${'AK'}IA${'ABCDEFGHIJ234567'}`],
  ['block:stripe-key', `${'sk'}_live_${A.slice(0, 24)}`],
  ['block:cloudflare-token', `CLOUDFLARE_API_TOKEN=${'a'.repeat(20)}${'B'.repeat(20)}`],
  ['block:jwt', `${'ey'}JhbGciOiJIUzI1NiJ9.${'ey'}JzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U`],
  ['block:password', 'my password is hunter22'],
  ['block:password', 'wifi password: correcthorse'],
  ['block:password', '我的密码是abc12345'],
  ['block:ssn', 'SSN 123-45-6789 on file'],
  ['block:ssn', 'social security number: 123456789'],
  ['block:card', 'card 4111 1111 1111 1111 exp 12/29'],
  ['block:bank-account', 'routing number 021000021, account number 123456789012'],
  ['block:bank-account', 'Account #: 99887766 and routing 021000021'],
  ['warn:phone', 'text me at (415) 555-0123.'],
  ['warn:phone', '电话 13812345678'],
  ['warn:email', 'write to lucy.chen@gmail.com'],
  ['warn:address', 'she lives at 1234 Oak Tree Lane'],
  ['warn:address', '住在长安街123号'],
  ['warn:birth-date', 'DOB: 03/14/1990'],
  ['warn:birth-date', 'born on March 14, 1990'],
  ['warn:id-number', 'passport number X12345678'],
  ['warn:id-number', 'his A-number is A123456789'],
  ['warn:id-number', '11010519491231002X'],
  ['warn:victim-story', 'Maria Lopez was assaulted near the station'],
  ['warn:victim-story', '王芳被家暴三年'],
];

for (const [want, text] of POSITIVE) {
  test(`fires: ${want} on ${JSON.stringify(text.slice(0, 40))}`, () => {
    assert.ok(rules(text).includes(want), `got ${rules(text)}`);
  });
}

const QUIET = [
  ['911 and 988', 'In danger call 911; in crisis call or text 988.'],
  ['toll-free hotlines', 'National DV Hotline 1-800-799-7233, also (888) 373-7888 and 877-565-8860.'],
  ['org role mailboxes', 'Questions: info@reachhomesafe.org, help@shelter.org or contact@city.gov'],
  ['example.com and image names', 'see user@example.com and logo@2x.png'],
  ['Luhn-failing 16 digits', 'order 4111 1111 1111 1112 shipped'],
  ['a git sha', 'commit 4b825dc642cb6eb9a060e54bf8d69288fbee4904 and abe982d'],
  ['a UUID', 'request 550e8400-e29b-41d4-a716-446655440000 and 12345678-1234-1234-1234-123456789012'],
  ['ISO dates and times', 'posted 2026-12-10T09:20:36Z, due 2026-12-20, from 2026-11-01 to 2026-11-30'],
  ['post ids in URLs', 'https://www.linkedin.com/feed/update/urn:li:activity:7271234567890123456 https://x.com/a/status/1866123456789012345'],
  ['epoch numbers', 'ts 1733856000 and 1733856000000'],
  ['password prose', 'A password is required. Forgot password? Your password is too short.'],
  ['password placeholder', 'password: ******** and password=${DB_PASSWORD}'],
  ['an organization name next to a victim word', 'Reach Home Safe helps victims get home'],
  ['plain prose', 'Lucy writes the flyers for the Monday standup.'],
];

for (const [label, text] of QUIET) {
  test(`quiet: ${label}`, () => {
    assert.deepEqual(rules(text), []);
  });
}

test('allow list: listed values and the extra (own) email are never flagged', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-allow-'));
  const file = path.join(dir, 'sentinel.json');
  fs.writeFileSync(file, JSON.stringify({ allow: ['415-555-0123', '1234 Oak Tree Lane'] }));
  const allow = sentinel.allowList(file, ['Bill@Example-Org.com']);
  const text = 'call +1 (415) 555-0123 at 1234 Oak Tree Lane or bill@example-org.com; not (415) 555-0199';
  assert.deepEqual(sentinel.check(text, { allow }).map((h) => h.masked), ['(4…99']);
  assert.equal(sentinel.allowList(path.join(dir, 'missing.json')).size, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('check: walks a JSON body and names the field path', () => {
  const body = { title: 'ok', files: [{ name: 'a.md', text: 'fine' }, { name: 'b.md', text: 'SSN 123-45-6789' }], tags: ['x', 'call 415-555-0123'] };
  assert.deepEqual(sentinel.check(body).map((h) => [h.rule, h.field]), [['ssn', 'files[1].text'], ['phone', 'tags[1]']]);
  assert.deepEqual(sentinel.check('SSN 123-45-6789', { field: 'url' }).map((h) => h.field), ['url']);
  assert.deepEqual(sentinel.check('SSN 123-45-6789').map((h) => h.field), ['body']);
  assert.deepEqual(sentinel.check(undefined), []);
});

test('mask: a hit never holds the full value', () => {
  const secret = `${'sk'}-${'proj'}-${A}`;
  const [hit] = sentinel.check({ k: secret });
  assert.equal(hit.masked, 'sk…89');
  assert.doesNotMatch(JSON.stringify(hit), new RegExp(A.slice(4, 20)));
  assert.equal(sentinel.mask('hunter22'), 'h…2');
  assert.equal(sentinel.mask('abc'), 'a…');
});

test('scrub: every finding masked in a copy; the rest and allowed values kept', () => {
  const allow = new Set();
  const out = sentinel.scrub({ title: 'my password is hunter22', n: 7, list: ['call 415-555-0123 or info@shelter.org'] }, allow);
  assert.deepEqual(out, { title: 'my password is h…2', n: 7, list: ['call 41…23 or info@shelter.org'] });
});

test('decide: warn is sent, block is blocked unless permitted', () => {
  const hits = sentinel.check('password: hunter22, call 415-555-0123');
  assert.deepEqual(sentinel.decide(hits).map((h) => h.action), ['blocked', 'warned']);
  assert.deepEqual(sentinel.decide(hits, new Set(['password'])).map((h) => h.action), ['sent anyway', 'warned']);
});

test('scanJsonl: finds what went out in old lines; skips blocked lines and clean ones', () => {
  const lines = [
    { url: 'https://x/api/srlink/posts', sent: { title: 'call 415-555-0123' } },
    { url: 'https://x/api/srlink/feed' },
    { url: 'https://x/api/srlink/posts', sent: { title: 'p…' }, sentinel: [{ rule: 'password', level: 'block', field: 'title', masked: 'h…2', action: 'blocked' }] },
    'not json',
    { url: 'https://x/api/srlink/posts?ssn=123-45-6789' },
  ].map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n');
  assert.deepEqual(sentinel.scanJsonl(lines).map((r) => [r.n, r.hits.map((h) => `${h.rule}@${h.field}`).join()]), [[0, 'phone@title'], [4, 'ssn@url']]);
});

test('isText: UTF-8 text yes, bytes with NUL no', () => {
  assert.equal(sentinel.isText(Buffer.from('中文 text')), true);
  assert.equal(sentinel.isText(Buffer.from([0x89, 0x50, 0x00])), false);
});

test('a 1 MB text without breaks is read in linear time (no rule backtracks)', () => {
  for (const ch of ['a', '1', 'aB1-_.@ ', '王芳家']) {
    const started = Date.now();
    sentinel.check(ch.repeat(Math.ceil(1048576 / ch.length)));
    assert.ok(Date.now() - started < 5000, `${JSON.stringify(ch)} took ${Date.now() - started} ms`);
  }
});
