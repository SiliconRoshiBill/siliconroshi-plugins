// ============================================================
//  sentinel.cjs -- every pack rule's own samples, a cross corpus of
//  look-alikes that must stay quiet, and the engine's behavior:
//  likelihood, entropy, allow list, known values, user overrides,
//  deciding, stats, masking, redaction and reading a log back.
//
//  Secret-looking fixtures are built at run time (expandSample, or
//  'sk' + '-' ...) so no file here looks like it holds a key.
// ============================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sentinel = require('./sentinel.cjs');

const PACK = JSON.parse(fs.readFileSync(path.join(__dirname, 'sentinel-rules.json'), 'utf8'));
const ids = (text, ctx) => sentinel.check(text, ctx).map((h) => h.rule);

test('pack: a name, a version, unique ids, every mode and likelihood known', () => {
  assert.equal(sentinel.loadPack().name, `srsentinel-default@${PACK.version}`);
  assert.match(PACK.version, /^\d+\.\d+\.\d+$/);
  assert.equal(new Set(PACK.rules.map((r) => r.id)).size, PACK.rules.length);
  for (const r of PACK.rules) {
    assert.ok(['shadow', 'warn', 'block'].includes(r.mode), r.id);
    assert.ok(sentinel.LIKELIHOOD.includes(r.likelihood), r.id);
    assert.ok(!r.validator || sentinel.VALIDATORS[r.validator], `${r.id}: unknown validator ${r.validator}`);
    assert.ok(r.samples?.positive?.length && r.samples?.negative?.length, `${r.id}: needs positive and negative samples`);
  }
});

test('pack: the obvious ones block, the rest start in shadow', () => {
  const block = PACK.rules.filter((r) => r.mode === 'block').map((r) => r.id);
  for (const id of ['private-key', 'srlink-token', 'api-key', 'github-token', 'jwt', 'password', 'ssn', 'card']) assert.ok(block.includes(id), id);
  for (const id of ['phone-us', 'email', 'address-us', 'birth-date', 'victim-story']) assert.equal(PACK.rules.find((r) => r.id === id).mode, 'shadow', id);
});

for (const rule of PACK.rules) {
  test(`samples: ${rule.id}`, () => {
    for (const s of rule.samples.positive) assert.ok(ids(sentinel.expandSample(s)).includes(rule.id), `missed ${JSON.stringify(s)}`);
    for (const s of rule.samples.negative) assert.ok(!ids(sentinel.expandSample(s)).includes(rule.id), `fired on ${JSON.stringify(s)}`);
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
  ['password placeholders', 'password: ******** and password=${DB_PASSWORD}'],
  ['low-entropy fake keys', `${'sk'}-${'x'.repeat(30)} and ${'gh'}p_${'a'.repeat(36)}`],
  ['an organization name next to a victim word', 'Reach Home Safe helps victims get home'],
  ['plain prose', 'Dana writes the flyers for the Monday standup.'],
  ['a Stripe test card', 'use the test card 4242 4242 4242 4242 in test mode'],
];

for (const [label, text] of QUIET) {
  test(`quiet: ${label}`, () => assert.deepEqual(ids(text), []));
}

test('context: "example" next to a value lowers it below the threshold', () => {
  assert.deepEqual(ids('her SSN 123-45-6789'), ['ssn']);
  assert.deepEqual(ids('an example SSN: 123-45-6789'), []);
});

test('hits: name the field path and the pack; never the full value', () => {
  const secret = `${'sk'}-${'proj'}-${sentinel.expandSample('{alnum*40}')}`;
  const body = { title: 'ok', files: [{ name: 'a.md', text: 'fine' }, { name: 'b.md', text: `key ${secret}` }], tags: ['x', 'SSN 123-45-6789'] };
  const hits = sentinel.check(body);
  assert.deepEqual(hits.map((h) => [h.rule, h.mode, h.field]), [['api-key', 'block', 'files[1].text'], ['ssn', 'block', 'tags[1]']]);
  assert.equal(hits[0].pack, sentinel.loadPack().name);
  assert.equal(hits[0].masked, `sk…${secret.slice(-2)}`);
  assert.doesNotMatch(JSON.stringify(hits), new RegExp(secret.slice(4, 30)));
  assert.deepEqual(sentinel.check('SSN 123-45-6789', { field: 'url' }).map((h) => h.field), ['url']);
  assert.deepEqual(sentinel.check(undefined), []);
});

test('keyed hash: on the hit when a key is given, stable, and different per key', () => {
  const [a] = sentinel.check('SSN 123-45-6789', { key: 'k1' });
  const [b] = sentinel.check('ssn 123-45-6789!', { key: 'k1' });
  const [c] = sentinel.check('SSN 123-45-6789', { key: 'k2' });
  assert.match(a.hash, /^[0-9a-f]{16}$/);
  assert.equal(a.hash, b.hash);
  assert.notEqual(a.hash, c.hash);
});

test('allow list: listed values and the extra (own) email are never flagged', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sentinel-allow-'));
  const file = path.join(dir, 'sentinel.json');
  fs.writeFileSync(file, JSON.stringify({ allow: ['415-555-0123', '1234 Oak Tree Lane'] }));
  const pack = sentinel.loadPack(undefined, { rules: ['phone-us', 'email', 'address-us'].map((id) => ({ id, mode: 'warn' })) });
  const allow = sentinel.allowList(file, ['Sam@Acme-Mail.com']);
  const text = 'call +1 (415) 555-0123 at 1234 Oak Tree Lane or sam@acme-mail.com; not (415) 555-0199';
  assert.deepEqual(sentinel.check(text, { pack, allow }).map((h) => h.masked), ['(4…99']);
  assert.equal(sentinel.allowList(path.join(dir, 'missing.json')).size, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('known values: a token, a number and a phrase are found by keyed hash only', () => {
  const key = 'local-key';
  const secret = sentinel.expandSample('{alnum*20}');
  const known = [sentinel.knownEntry(secret, key, 'DB_PASSWORD'), sentinel.knownEntry('+1 415 555 0142', key, 'phone'), sentinel.knownEntry('1234 Oak Tree Lane', key, 'home')];
  assert.doesNotMatch(JSON.stringify(known), new RegExp(`${secret}|555|Oak`, 'i'));
  const hits = sentinel.check({ a: `url postgres://u:${secret}@db`, b: 'call (415) 555-0142', c: 'meet at 1234 oak tree lane.' }, { key, known })
    .filter((h) => h.rule === 'known-value');
  assert.deepEqual(hits.map((h) => [h.mode, h.field, h.label]), [['block', 'a', 'DB_PASSWORD'], ['block', 'b', 'phone'], ['block', 'c', 'home']]);
  assert.deepEqual(sentinel.check('call (415) 555-0142', { key: 'other-key', known }).filter((h) => h.rule === 'known-value'), []);
});

test('user rules: change a mode by id, disable by id, add a new rule', () => {
  const pack = sentinel.loadPack(undefined, {
    disable: ['ssn'],
    rules: [{ id: 'phone-us', mode: 'block' }, { id: 'case-number', mode: 'warn', likelihood: 'likely', regex: 'CASE-\\d{6}' }],
  });
  const hits = sentinel.check('SSN 123-45-6789, call (415) 555-0123, CASE-123456', { pack });
  assert.deepEqual(hits.map((h) => `${h.mode}:${h.rule}`), ['block:phone-us', 'warn:case-number']);
});

test('decide: shadow, warn, block; a permitted rule is sent anyway; a baselined value is not asked again', () => {
  const pack = sentinel.loadPack(undefined, { rules: [{ id: 'email', mode: 'warn' }] });
  const hits = sentinel.check('password: hunter22, write jane.roe.home@gmail.com, call (415) 555-0123', { pack, key: 'k' });
  const actions = (opts) => Object.fromEntries(sentinel.decide(hits, opts).map((h) => [h.rule, h.action]));
  assert.deepEqual(actions(), { password: 'blocked', 'phone-us': 'shadowed', email: 'warned' });
  assert.equal(actions({ permitted: new Set(['password']) }).password, 'sent anyway');
  const pw = sentinel.decide(hits, { dest: 'desk.example', key: 'k' }).find((h) => h.rule === 'password');
  const baseline = new Set([pw.fp]);
  assert.equal(actions({ baseline, dest: 'desk.example', key: 'k' }).password, 'baselined');
  assert.equal(actions({ baseline, dest: 'other.example', key: 'k' }).password, 'blocked');
});

test('stats: hits per action, false positives lower precision, a noisy block rule drops', () => {
  const r = (rule, action, why) => ({ rule, mode: 'block', action, ...(why ? { why } : {}) });
  const s = sentinel.stats([...Array(3).fill(r('card', 'sent anyway', 'false-positive')), r('card', 'blocked'), r('card', 'blocked'), r('ssn', 'blocked')]);
  assert.deepEqual([s.card.hits, s.card.blocked, s.card['sent anyway'], s.card['false-positive'], s.card.precision, s.card.demote], [5, 2, 3, 3, 0.4, true]);
  assert.deepEqual([s.ssn.precision, s.ssn.demote], [1, false]);
});

test('redact: every finding masked in a copy; the rest kept', () => {
  const out = sentinel.redact({ title: 'my password is hunter22', n: 7, list: ['SSN 123-45-6789 or info@shelter.org'] });
  assert.deepEqual(out, { title: 'my password is h…2', n: 7, list: ['SSN 12…89 or info@shelter.org'] });
});

test('flatten: every string with its path', () => {
  assert.deepEqual(sentinel.flatten({ a: 'x', b: [{ c: 'y' }, 3], d: null }), [{ path: 'a', value: 'x' }, { path: 'b[0].c', value: 'y' }]);
});

test('scanJsonl: finds what went out in old lines; skips blocked, shadow-only and clean lines', () => {
  const lines = [
    { url: 'https://x/api/srlink/posts', sent: { title: 'SSN 123-45-6789' } },
    { url: 'https://x/api/srlink/feed' },
    { url: 'https://x/api/srlink/posts', sent: { title: 'p…' }, sentinel: [{ rule: 'password', mode: 'block', field: 'title', masked: 'h…2', action: 'blocked' }] },
    'not json',
    { url: 'https://x/api/srlink/posts', sent: { title: 'call (415) 555-0123' } },
    { url: `https://x/api/srlink/posts?key=${'sk'}-proj-${sentinel.expandSample('{alnum*30}')}` },
  ].map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n');
  assert.deepEqual(sentinel.scanJsonl(lines).map((r) => [r.n, r.hits.map((h) => `${h.rule}@${h.field}`).join()]), [[0, 'ssn@title'], [5, 'api-key@url']]);
});

test('isText and entropy', () => {
  assert.equal(sentinel.isText(Buffer.from('中文 text')), true);
  assert.equal(sentinel.isText(Buffer.from([0x89, 0x50, 0x00])), false);
  assert.equal(sentinel.entropy('aaaa'), 0);
  assert.ok(sentinel.entropy(sentinel.expandSample('{alnum*32}')) > 4);
});

test('a 1 MB text without breaks is read in linear time (no rule backtracks)', () => {
  for (const ch of ['a', '1', 'aB1-_.@ ', '王芳家']) {
    const started = Date.now();
    sentinel.check(ch.repeat(Math.ceil(1048576 / ch.length)));
    assert.ok(Date.now() - started < 5000, `${JSON.stringify(ch)} took ${Date.now() - started} ms`);
  }
});
