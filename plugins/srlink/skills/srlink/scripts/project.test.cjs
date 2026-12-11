// ============================================================
//  project.cjs -- against a fake SRdesk on a random port: what the
//  user reads, what the server receives, which files are uploaded
//  first, the brief the AI reads, and the session-start line.
// ============================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-project-'));
process.env.SRLINK_HOME = home;
const srlink = require('./srlink.cjs');
const project = require('./project.cjs');

const ONE = [{ project: 'reachhomesafe', repo: 'SiliconRoshiBill/reachhomesafe', me: 'lucy' }];
const TASK = { number: 7, title: 'Flyer', status: 'doing', owner: 'lucy', awaiting: null, due: '2026-12-20', url: 'https://github.com/x/y/issues/7' };
const RESULT = { task: TASK, comment: '**lucy** accepted #7', slack: 'https://slack.example/p1' };

let routes = {};
let seen = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    seen.push({ method: req.method, url: req.url, headers: req.headers, body });
    const hit = routes[`${req.method} ${req.url}`] || [404, { error: 'not found' }];
    const [status, reply] = typeof hit === 'function' ? hit(body) : hit;
    if (Buffer.isBuffer(reply)) { res.writeHead(status, { 'content-type': 'application/octet-stream' }); return res.end(reply); }
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(reply));
  });
});

test.before(() => new Promise((ok) => server.listen(0, '127.0.0.1', () => {
  process.env.SRDESK_URL = `http://127.0.0.1:${server.address().port}`;
  ok();
})));
test.after(() => { server.close(); fs.rmSync(home, { recursive: true, force: true }); });
test.beforeEach(() => {
  routes = { 'GET /api/projects': [200, ONE] };
  seen = [];
  srlink.saveConfig({ token: 'srl_test' });
});

const sent = (method, url) => seen.find((r) => r.method === method && r.url === url);
const json = (method, url) => JSON.parse(sent(method, url).body.toString());

test('inbox: the one project is picked, waiting groups read in plain words', async () => {
  routes['GET /api/projects/reachhomesafe/inbox'] = [200, { me: 'lucy', decide: [{ ...TASK, status: 'proposed', awaiting: 'lucy' }], review: [], redo: [], mine: [TASK] }];
  assert.equal(await project.run(srlink, ['inbox']), [
    'SRdesk > lucy:',
    'to decide:',
    '  #7 Flyer  [proposed, owner lucy, waiting for lucy, due 2026-12-20]',
    'working on:',
    '  #7 Flyer  [doing, owner lucy, due 2026-12-20]',
  ].join('\n'));
  assert.equal(sent('GET', '/api/projects/reachhomesafe/inbox').headers.authorization, 'Bearer srl_test');
  routes['GET /api/projects/reachhomesafe/inbox'] = [200, { me: 'lucy', decide: [], review: [], redo: [], mine: [] }];
  assert.equal(await project.run(srlink, ['inbox']), 'SRdesk > lucy: nothing waits for you.');
});

test('inbox and tasks: a task in a milestone says which one', async () => {
  routes['GET /api/projects/reachhomesafe/tasks'] = [200, [{ ...TASK, milestone: 'M1 Formal footing' }, TASK]];
  assert.equal(await project.run(srlink, ['tasks']), [
    '  #7 Flyer  [doing, owner lucy, due 2026-12-20, milestone M1 Formal footing]',
    '  #7 Flyer  [doing, owner lucy, due 2026-12-20]',
  ].join('\n'));
  routes['GET /api/projects/reachhomesafe/inbox'] = [200, { me: 'lucy', decide: [], review: [], redo: [], mine: [{ ...TASK, milestone: 'M1 Formal footing' }] }];
  assert.match(await project.run(srlink, ['inbox']), /working on:\n {2}#7 Flyer {2}\[doing, owner lucy, due 2026-12-20, milestone M1 Formal footing\]$/);
});

const BRIEF = {
  project: 'reachhomesafe',
  me: 'lucy',
  goal: '# Reach Home Safe\nHelp people get home safe.\n',
  agents: 'Write plainly. Never share personal information.',
  mine: 'Lucy writes the flyers.',
  skills: [{ name: 'flyer', description: 'Make a one-page flyer', path: 'skills/flyer/SKILL.md' }],
  milestones: [{ title: 'M1 Formal footing', due: '2026-12-20', open: 3, closed: 2 }, { title: 'M2 Launch', due: null, open: 1, closed: 0 }],
};

test('brief: goal, open milestones, AGENTS.md, my agent file and the skills, in that order', async () => {
  routes['GET /api/projects/reachhomesafe/brief'] = [200, BRIEF];
  assert.equal(await project.run(srlink, ['brief']), [
    'SRdesk > reachhomesafe brief for lucy. Follow it in this project\'s work.',
    '',
    '== Goal (PROJECT.md) ==',
    '# Reach Home Safe\nHelp people get home safe.',
    '',
    '== Open milestones ==',
    '  M1 Formal footing  [due 2026-12-20, 3 open, 2 closed]',
    '  M2 Launch  [1 open, 0 closed]',
    '',
    '== Every agent (AGENTS.md) ==',
    'Write plainly. Never share personal information.',
    '',
    '== Your agent (agents/lucy.md) ==',
    'Lucy writes the flyers.',
    '',
    '== Shared skills ==',
    '  flyer: Make a one-page flyer  (skills/flyer/SKILL.md)',
    'Read one before using it: srlink project skill <name> reachhomesafe',
  ].join('\n'));
});

test('brief: no agent file of my own, no milestones and no skills each get a plain line', async () => {
  routes['GET /api/projects'] = [200, [...ONE, { project: 'srhome', repo: 'a/b', me: 'lucy' }]];
  routes['GET /api/projects/srhome/brief'] = [200, { ...BRIEF, project: 'srhome', mine: null, skills: [], milestones: [] }];
  const out = await project.run(srlink, ['brief', 'srhome']);
  assert.match(out, /== Open milestones ==\n\(none\)\n/);
  assert.match(out, /== Your agent \(agents\/lucy\.md\) ==\nnone: the repo has no agents\/lucy\.md\n/);
  assert.match(out, /== Shared skills ==\n\(none\)$/);
});

test('skill: prints the SKILL.md text as the server sends it', async () => {
  routes['GET /api/projects/reachhomesafe/skills/flyer'] = [200, Buffer.from('---\nname: flyer\n---\n# Flyer\n')];
  assert.equal(await project.run(srlink, ['skill', 'flyer']), '---\nname: flyer\n---\n# Flyer\n');
  await assert.rejects(project.run(srlink, ['skill', 'nope']), { message: 'SRdesk > 404 not found' });
  await assert.rejects(project.run(srlink, ['skill']), /which skill\?/);
});

test('note: topic and text go to SRdesk; the saved path and link come back', async () => {
  routes['POST /api/projects/reachhomesafe/notes'] = [200, { path: 'history/sessions/2026-12-10-lucy-flyer.md', url: 'https://github.com/x/y/blob/main/history/sessions/2026-12-10-lucy-flyer.md' }];
  assert.equal(await project.run(srlink, ['note', 'Chose the blue flyer.', '--topic', 'flyer']), [
    'SRdesk > saved history/sessions/2026-12-10-lucy-flyer.md',
    '  https://github.com/x/y/blob/main/history/sessions/2026-12-10-lucy-flyer.md',
  ].join('\n'));
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/notes'), { topic: 'flyer', text: 'Chose the blue flyer.' });
  seen = [];
  await assert.rejects(project.run(srlink, ['note', 'no topic']), /--topic <topic>/);
  await assert.rejects(project.run(srlink, ['note', '--topic', 'flyer']), /--topic <topic>/);
  assert.equal(seen.length, 0);
});

test('--project: required with two projects; given as a flag or after inbox', async () => {
  routes['GET /api/projects'] = [200, [...ONE, { project: 'srhome', repo: 'a/b', me: 'lucy' }]];
  routes['GET /api/projects/srhome/tasks'] = [200, [TASK]];
  await assert.rejects(project.run(srlink, ['tasks']), /^Error: SRdesk > you are in 2 projects; add --project reachhomesafe\|srhome$/);
  assert.equal(await project.run(srlink, ['tasks', '--project', 'srhome']), '  #7 Flyer  [doing, owner lucy, due 2026-12-20]');
  assert.equal(await project.run(srlink, ['tasks', 'srhome']), '  #7 Flyer  [doing, owner lucy, due 2026-12-20]');
});

test('propose, decide, review: the bodies SRdesk receives and the reply the user reads', async () => {
  for (const cmd of ['propose', 'decide', 'review']) routes[`POST /api/projects/reachhomesafe/tasks/7/${cmd}`] = [200, RESULT];
  const out = await project.run(srlink, ['propose', '7', '--to', 'lucy', '--due', '2026-12-20']);
  assert.equal(out, 'SRdesk > lucy accepted #7\n  issue now: #7 Flyer  [doing, owner lucy, due 2026-12-20]\n  Slack: https://slack.example/p1');
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/7/propose'), { to: 'lucy', due: '2026-12-20' });
  seen = [];
  await project.run(srlink, ['propose', '7', '--to', 'lucy', '--due', '2026-12-20', '--milestone', 'M1 Formal footing']);
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/7/propose'), { to: 'lucy', due: '2026-12-20', milestone: 'M1 Formal footing' });
  await project.run(srlink, ['decide', '7', 'accept', '--words', 'I can do it by Friday']);
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/7/decide'), { answer: 'accept', words: 'I can do it by Friday' });
  await project.run(srlink, ['review', '7', 'changes', '--note', 'bigger title']);
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/7/review'), { verdict: 'changes', note: 'bigger title' });
});

test('submit: small text inline; big or binary files PUT first and sent by key; each PUT is logged', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-files-'));
  const small = path.join(dir, 'plan.md');
  const big = path.join(dir, 'big.txt');
  const png = path.join(dir, 'flyer.png');
  fs.writeFileSync(small, '# Plan\nshort');
  fs.writeFileSync(big, 'a'.repeat(project.SMALL + 1));
  fs.writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]));
  const put = (name) => (body) => [200, { key: `reachhomesafe/work/7/${name}`, bytes: body.length }];
  routes['PUT /api/projects/reachhomesafe/files/7/big.txt'] = put('big.txt');
  routes['PUT /api/projects/reachhomesafe/files/7/flyer.png'] = put('flyer.png');
  routes['POST /api/projects/reachhomesafe/tasks/7/submit'] = [200, RESULT];

  const out = await project.run(srlink, ['submit', '7', '--file', small, '--file', big, '--file', png, '--note', 'first draft']);
  assert.match(out, /^ {2}uploaded big\.txt \(1048577 bytes\)\n {2}uploaded flyer\.png \(6 bytes\)\nSRdesk > lucy accepted #7/);
  const pngPut = sent('PUT', '/api/projects/reachhomesafe/files/7/flyer.png');
  assert.equal(pngPut.headers['content-type'], 'image/png');
  assert.deepEqual([...pngPut.body], [0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]);
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/7/submit'), {
    note: 'first draft',
    files: [
      { name: 'plan.md', text: '# Plan\nshort' },
      { name: 'big.txt', key: 'reachhomesafe/work/7/big.txt', bytes: project.SMALL + 1 },
      { name: 'flyer.png', key: 'reachhomesafe/work/7/flyer.png', bytes: 6 },
    ],
  });
  const logged = fs.readdirSync(path.join(home, 'logs')).flatMap((f) => fs.readFileSync(path.join(home, 'logs', f), 'utf8').split('\n').filter(Boolean)).map(JSON.parse);
  assert.ok(logged.some((l) => l.method === 'PUT' && l.url.endsWith('/files/7/flyer.png') && l.status === 200 && l.sent.bytes === 6));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('get: every listed file is downloaded into --dir', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-get-'));
  routes['GET /api/projects/reachhomesafe/tasks/7/files'] = [200, { r2: [{ name: 'flyer.png', bytes: 3 }], repo: [{ name: 'plan.md', bytes: 2, path: 'work/7-flyer/plan.md' }] }];
  routes['GET /api/projects/reachhomesafe/files/7/flyer.png'] = [200, Buffer.from([1, 0, 2])];
  routes['GET /api/projects/reachhomesafe/files/7/plan.md'] = [200, Buffer.from('hi')];
  assert.equal(await project.run(srlink, ['get', '7', '--dir', dir]), `SRdesk > saved to ${dir}: flyer.png (3 bytes), plan.md (2 bytes)`);
  assert.deepEqual([...fs.readFileSync(path.join(dir, 'flyer.png'))], [1, 0, 2]);
  assert.equal(fs.readFileSync(path.join(dir, 'plan.md'), 'utf8'), 'hi');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('errors: the status and the server error, one line', async () => {
  routes['POST /api/projects/reachhomesafe/tasks/7/decide'] = [409, { error: 'move not allowed' }];
  await assert.rejects(project.run(srlink, ['decide', '7', 'accept']), { message: 'SRdesk > 409 move not allowed' });
  routes['GET /api/projects'] = [403, { error: 'not a member' }];
  await assert.rejects(project.run(srlink, []), { message: 'SRdesk > 403 not a member' });
  await assert.rejects(project.run(srlink, ['decide', 'x']), /which task\?/);
});

test('reminder: one line per project with waiting items and the brief, then quiet for 6 hours', async () => {
  routes['GET /api/projects/reachhomesafe/inbox'] = [200, { me: 'lucy', decide: [TASK], review: [TASK, TASK], redo: [], mine: [TASK] }];
  const now = Date.parse('2026-12-10T12:00:00Z');
  assert.deepEqual(await project.reminder(srlink, now), ['SRdesk: reachhomesafe has 1 to decide, 2 to review (srlink project inbox); brief: run `srlink project brief` before team work']);
  assert.deepEqual(await project.reminder(srlink, now + project.EVERY_MS - 1000), []);
  assert.equal((await project.reminder(srlink, now + project.EVERY_MS + 1000)).length, 1);

  routes['GET /api/projects'] = [200, [...ONE, { project: 'srhome', repo: 'a/b', me: 'lucy' }]];
  routes['GET /api/projects/srhome/inbox'] = [200, { me: 'lucy', decide: [], review: [], redo: [], mine: [TASK] }];
  srlink.saveConfig({ token: 'srl_test' });
  assert.deepEqual(await project.reminder(srlink, now), [
    'SRdesk: reachhomesafe has 1 to decide, 2 to review (srlink project inbox reachhomesafe); brief: run `srlink project brief reachhomesafe` before team work',
    'SRdesk: srhome brief: run `srlink project brief srhome` before team work',
  ]);
});

test('reminder: nothing waiting still points to the brief, once per 6 hours', async () => {
  routes['GET /api/projects/reachhomesafe/inbox'] = [200, { me: 'lucy', decide: [], review: [], redo: [], mine: [TASK] }];
  const now = Date.parse('2026-12-10T12:00:00Z');
  assert.deepEqual(await project.reminder(srlink, now), ['SRdesk: reachhomesafe brief: run `srlink project brief` before team work']);
  assert.deepEqual(await project.reminder(srlink, now + 1000), []);
});

test('reminder: an error, no project, or logged out -> no line and no stamp', async () => {
  routes['GET /api/projects'] = [200, []];
  assert.deepEqual(await project.reminder(srlink), []);
  routes['GET /api/projects'] = [500, { error: 'boom' }];
  assert.deepEqual(await project.reminder(srlink), []);
  assert.equal(srlink.loadConfig().projectRemindedAt, undefined);
  srlink.saveConfig({});
  seen = [];
  assert.deepEqual(await project.reminder(srlink), []);
  assert.equal(seen.length, 0);
});
