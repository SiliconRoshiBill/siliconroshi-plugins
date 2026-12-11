// ============================================================
//  project.cjs -- against a fake SRdesk on a random port: what the
//  user reads, what the server receives, which files are uploaded
//  first, the pool, claims and Approaches, the brief the AI reads,
//  and the session-start line.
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
    'You act as this person\'s SR Secretary (kind sr-secretary, agents/sr-secretary.md in the SRlink skill). In a captain job you act as the project\'s PM agent (kind pm, agents/pm.md), following the PM agent card below.',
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

test('brief: my private memory comes right after my agent file; an empty one says how to teach it', async () => {
  const memory = { heading: 'What Lucy taught you (private)', lines: [{ n: 1, text: '2026-12-10 Pick the free tool without asking.' }, { n: 2, text: '2026-12-10 Ask me before anything that costs money.' }] };
  routes['GET /api/projects/reachhomesafe/brief'] = [200, { ...BRIEF, memory }];
  assert.match(await project.run(srlink, ['brief']), /Lucy writes the flyers\.\n\n== What Lucy taught you \(private\) ==\n {2}1\. 2026-12-10 Pick the free tool without asking\.\n {2}2\. 2026-12-10 Ask me before anything that costs money\.\n\n== Shared skills ==/);
  routes['GET /api/projects/reachhomesafe/brief'] = [200, { ...BRIEF, memory: { ...memory, lines: [] } }];
  assert.match(await project.run(srlink, ['brief']), /== What Lucy taught you \(private\) ==\n\(nothing yet: srlink project remember "<lesson>"\)\n/);
});

test('brief: the PM agent card and my own employees come after my memory', async () => {
  const scout = { name: 'scout', display: 'Scout', kind: 'researcher', owner: 'lucy', serves: 'one person', scope: ['project-repo', 'project-files'] };
  routes['GET /api/projects/reachhomesafe/brief'] = [200, { ...BRIEF, pm: '---\nkind: pm\n---\nSize tasks small.', employees: [scout] }];
  assert.match(await project.run(srlink, ['brief']), /Lucy writes the flyers\.\n\n== PM agent \(agents\/pm\.md\) ==\n---\nkind: pm\n---\nSize tasks small\.\n\n== Your employees ==\n {2}scout: Scout, kind researcher, serves one person, may touch project-repo, project-files\n\n== Shared skills ==/);
  routes['GET /api/projects/reachhomesafe/brief'] = [200, { ...BRIEF, pm: null, employees: [] }];
  assert.match(await project.run(srlink, ['brief']), /== PM agent \(agents\/pm\.md\) ==\nnone: the repo has no agents\/pm\.md\n\n== Shared skills ==/);
});

test('employees, hire, fire: the list, one file sent as { text }, a pull request when it needs the coordinator', async () => {
  routes['GET /api/projects/reachhomesafe/employees'] = [200, { kinds: ['researcher', 'sr-secretary', 'pm'], defaults: ['sr-secretary', 'pm'], employees: [{ name: 'scout', display: 'Scout', kind: 'researcher', owner: 'lucy', serves: 'one person', scope: ['project-repo'] }], left_out: [{ path: 'agents/hog.md', why: 'scope billing is outside its owner\'s' }] }];
  assert.equal(await project.run(srlink, ['employees']), [
    'SRdesk > agent kinds: sr-secretary, pm (default), researcher',
    'employees:',
    '  scout: Scout, kind researcher, serves one person, may touch project-repo, works for lucy',
    'left out (fix the file):',
    '  agents/hog.md: scope billing is outside its owner\'s',
  ].join('\n'));

  const file = path.join(home, 'employee.md');
  fs.writeFileSync(file, '---\nname: scout\ngoal: Find sources.\n---\n');
  routes['POST /api/projects/reachhomesafe/employees'] = [200, { name: 'scout', kind: 'scout', display: 'Scout', owner: 'lucy', files: ['agents/kinds/scout.md', 'agents/scout.md'], committed: true }];
  assert.equal(await project.run(srlink, ['hire', '--file', file]), 'SRdesk > hired Scout (scout, kind scout); it works for you now.\n  agents/kinds/scout.md\n  agents/scout.md');
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/employees'), { text: '---\nname: scout\ngoal: Find sources.\n---\n' });
  routes['POST /api/projects/reachhomesafe/employees'] = [200, { name: 'herald', display: 'Herald', committed: false, pull: 'https://github.com/x/y/pull/9', slack: 'https://slack.example/p9' }];
  assert.equal(await project.run(srlink, ['hire', '--file', file]), 'SRdesk > Herald waits for the coordinator\'s yes (it serves the project or posts in Slack).\n  https://github.com/x/y/pull/9\n  Slack: https://slack.example/p9');

  fs.writeFileSync(file, 'x'.repeat(5000));
  seen = [];
  await assert.rejects(project.run(srlink, ['hire', '--file', file]), /over 4096 bytes/);
  assert.equal(seen.length, 0, 'refused before any request');

  routes['DELETE /api/projects/reachhomesafe/employees/scout'] = [200, { fired: 'scout', kind_removed: 'researcher' }];
  assert.equal(await project.run(srlink, ['fire', 'scout']), 'SRdesk > fired scout; kind researcher removed.');
});

test('a task with the PM agent\'s points waiting for the coordinator says so', async () => {
  routes['GET /api/projects/reachhomesafe/tasks'] = [200, [{ ...TASK, status: 'todo', owner: null, due: null, points: null, suggested: 3 }]];
  assert.equal(await project.run(srlink, ['tasks']), '  #7 Flyer  [todo, 3 points suggested]');
});

test('remember, memory, forget: one line to SRdesk, the numbered list back, a line removed', async () => {
  routes['POST /api/projects/reachhomesafe/memory'] = [200, { n: 3, lines: 3 }];
  assert.equal(await project.run(srlink, ['remember', 'Next time just use Google Forms.']), 'SRdesk > remembered as line 3 of 3 (private: only you see it).');
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/memory'), { text: 'Next time just use Google Forms.' });
  routes['GET /api/projects/reachhomesafe/memory'] = [200, { lines: [{ n: 1, text: '2026-12-10 Next time just use Google Forms.' }] }];
  assert.equal(await project.run(srlink, ['memory']), [
    'SRdesk > what you taught your SR Secretary (private, 1 of 200 lines):',
    '  1. 2026-12-10 Next time just use Google Forms.',
  ].join('\n'));
  routes['DELETE /api/projects/reachhomesafe/memory/1'] = [200, { removed: 1, lines: 0 }];
  assert.equal(await project.run(srlink, ['forget', '1']), 'SRdesk > forgot line 1; 0 left.');
  routes['POST /api/projects/reachhomesafe/memory'] = [409, { error: 'memory is full (200 lines): forget or merge old lines first' }];
  await assert.rejects(project.run(srlink, ['remember', 'one more']), { message: 'SRdesk > 409 memory is full (200 lines): forget or merge old lines first' });
  seen = [];
  await assert.rejects(project.run(srlink, ['remember', '  ']), /remember "<lesson>"/);
  await assert.rejects(project.run(srlink, ['forget', 'x']), /which line\?/);
  assert.equal(seen.length, 0);
});

test('memory stays out of the local log: the routes and the brief\'s memory are hidden', async () => {
  routes['POST /api/projects/reachhomesafe/memory'] = [200, { n: 1, lines: 1 }];
  routes['GET /api/projects/reachhomesafe/brief'] = [200, { ...BRIEF, memory: { heading: 'What Lucy taught you (private)', lines: [{ n: 1, text: '2026-12-10 PRIVATE-LESSON' }] } }];
  await project.run(srlink, ['remember', 'PRIVATE-LESSON']);
  await project.run(srlink, ['brief']);
  const dir = path.join(home, 'logs');
  const logged = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
  assert.match(logged, /\/memory","sent":"\[private\]"/);
  assert.doesNotMatch(logged, /PRIVATE-LESSON/);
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

test('inbox and tasks: points, sprint, and "approach: missing" on a doing task of 3+ points with none', async () => {
  routes['GET /api/projects/reachhomesafe/tasks'] = [200, [
    { ...TASK, points: 5, sprint: 'S01', approach: false },
    { ...TASK, points: 3, approach: true },
    { ...TASK, points: 2, approach: false },
    { ...TASK, status: 'todo', owner: null, points: 1, approach: false },
  ]];
  assert.equal(await project.run(srlink, ['tasks']), [
    '  #7 Flyer  [doing, owner lucy, due 2026-12-20, 5 points, sprint S01, approach: missing]',
    '  #7 Flyer  [doing, owner lucy, due 2026-12-20, 3 points]',
    '  #7 Flyer  [doing, owner lucy, due 2026-12-20, 2 points]',
    '  #7 Flyer  [todo, due 2026-12-20, 1 point]',
  ].join('\n'));
  routes['GET /api/projects/reachhomesafe/inbox'] = [200, { me: 'lucy', decide: [], review: [], redo: [], mine: [{ ...TASK, points: 8, approach: false }] }];
  assert.match(await project.run(srlink, ['inbox']), /working on:\n {2}#7 Flyer {2}\[doing, owner lucy, due 2026-12-20, 8 points, approach: missing\]$/);
});

const OPEN = { number: 12, title: 'Volunteer form', status: 'todo', owner: null, awaiting: null, due: null, milestone: 'M1 Formal footing', points: 3, sprint: 'S02', approach: false, url: 'https://github.com/x/y/issues/12' };

test('pool: claimable tasks in the server order with points, milestone and sprint; an empty pool says so', async () => {
  routes['GET /api/projects/reachhomesafe/pool'] = [200, [OPEN, { ...OPEN, number: 15, title: 'Logo', points: null, milestone: null, sprint: 'future' }]];
  assert.equal(await project.run(srlink, ['pool']), [
    'SRdesk > open to claim (srlink project claim <n>):',
    '  #12 Volunteer form  [todo, 3 points, milestone M1 Formal footing, sprint S02]',
    '  #15 Logo  [todo, sprint future]',
  ].join('\n'));
  routes['GET /api/projects'] = [200, [...ONE, { project: 'srhome', repo: 'a/b', me: 'lucy' }]];
  routes['GET /api/projects/srhome/pool'] = [200, []];
  assert.equal(await project.run(srlink, ['pool', 'srhome']), 'SRdesk > the pool is empty: every open task has someone.');
});

test('claim and unclaim: the bodies SRdesk receives and the task line after the move', async () => {
  const claimed = { ...OPEN, status: 'doing', owner: 'lucy', due: '2026-12-18' };
  routes['POST /api/projects/reachhomesafe/tasks/12/claim'] = [200, { task: claimed, comment: '**Lucy\'s reachhomesafe SR Secretary (AI):** Lucy claims it from the pool, due 2026-12-18.', slack: 'https://slack.example/p2' }];
  assert.equal(await project.run(srlink, ['claim', '12', '--due', '2026-12-18']), [
    'SRdesk > Lucy\'s reachhomesafe SR Secretary (AI): Lucy claims it from the pool, due 2026-12-18.',
    '  issue now: #12 Volunteer form  [doing, owner lucy, due 2026-12-18, 3 points, milestone M1 Formal footing, sprint S02, approach: missing]',
    '  Slack: https://slack.example/p2',
  ].join('\n'));
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/12/claim'), { due: '2026-12-18' });
  seen = [];
  await project.run(srlink, ['claim', '12']);
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/12/claim'), {});

  routes['POST /api/projects/reachhomesafe/tasks/12/unclaim'] = [200, { task: OPEN, comment: 'Lucy puts it back in the pool.', slack: null }];
  assert.equal(await project.run(srlink, ['unclaim', '12', '--note', 'no time this week']), 'SRdesk > Lucy puts it back in the pool.\n  issue now: #12 Volunteer form  [todo, 3 points, milestone M1 Formal footing, sprint S02]');
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/12/unclaim'), { note: 'no time this week' });

  routes['POST /api/projects/reachhomesafe/tasks/12/claim'] = [409, { error: 'lucy cannot claim #12 now (status doing, owner daisy, awaiting nobody)' }];
  await assert.rejects(project.run(srlink, ['claim', '12']), { message: 'SRdesk > 409 lucy cannot claim #12 now (status doing, owner daisy, awaiting nobody)' });
});

test('approach: --text or --file, trimmed, sent as { text }; over 3 KB or given twice is refused before any request', async () => {
  const done = { ...OPEN, status: 'doing', owner: 'lucy', due: '2026-12-18', approach: true };
  routes['POST /api/projects/reachhomesafe/tasks/12/approach'] = [200, { task: done, comment: '**Lucy\'s reachhomesafe SR Secretary (AI):** Approach\n\nGoogle Forms, free.', slack: 'https://slack.example/p3' }];
  assert.equal(await project.run(srlink, ['approach', '12', '--text', '  Google Forms, free.\n']), [
    'SRdesk > Lucy\'s reachhomesafe SR Secretary (AI): Approach\n\nGoogle Forms, free.',
    '  issue now: #12 Volunteer form  [doing, owner lucy, due 2026-12-18, 3 points, milestone M1 Formal footing, sprint S02]',
    '  Slack: https://slack.example/p3',
  ].join('\n'));
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/12/approach'), { text: 'Google Forms, free.' });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-approach-'));
  const ok = path.join(dir, 'approach.md');
  const big = path.join(dir, 'big.md');
  const exact = 'é'.repeat(1536);
  fs.writeFileSync(ok, `${exact}\n`);
  fs.writeFileSync(big, `${exact}a`);
  seen = [];
  await project.run(srlink, ['approach', '12', '--file', ok]);
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/12/approach'), { text: exact });

  seen = [];
  await assert.rejects(project.run(srlink, ['approach', '12', '--file', big]), { message: 'SRdesk > the approach is 3073 bytes; SRdesk takes 3072 (3 KB) at most. Shorten it and send again.' });
  await assert.rejects(project.run(srlink, ['approach', '12', '--text', 'a', '--file', ok]), /give the approach once/);
  await assert.rejects(project.run(srlink, ['approach', '12']), /give the approach once/);
  await assert.rejects(project.run(srlink, ['approach', '12', '--text', '   ']), /the approach is empty/);
  assert.equal(seen.length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('submit: a task of 3+ points with no Approach gets the server\'s 409 hint as is', async () => {
  routes['POST /api/projects/reachhomesafe/tasks/12/submit'] = [409, { error: 'post an Approach first (srlink project approach 12)' }];
  await assert.rejects(project.run(srlink, ['submit', '12', '--note', 'done']), { message: 'SRdesk > 409 post an Approach first (srlink project approach 12)' });
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/12/submit'), { note: 'done', files: [] });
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

test('estimate: the coordinator sets points; SRdesk gets a number', async () => {
  routes['POST /api/projects/reachhomesafe/tasks/12/estimate'] = [200, { task: { ...OPEN, points: 5 }, comment: 'Bill estimates 5 points.', slack: null }];
  const out = await project.run(srlink, ['estimate', '12', '5']);
  assert.deepEqual(json('POST', '/api/projects/reachhomesafe/tasks/12/estimate'), { points: 5 });
  assert.match(out, /Bill estimates 5 points\./);
});

test('discussion: the task line, then one line per entry in the user\'s time; long text wraps indented', async () => {
  const long = `${'word '.repeat(30)}end`;
  routes['GET /api/projects/reachhomesafe/tasks/7/discussion'] = [200, { task: TASK, slack: 'read 1 messages', comments: [
    { who: "lucy's SR Secretary", at: '2026-12-02T09:00:00.000Z', text: 'Approach\n\nUse the shelter\'s words.' },
    { who: 'bill', at: '2026-12-02T09:30:00.000Z', text: long },
  ] }];
  const tz = process.env.TZ;
  process.env.TZ = 'UTC';
  const out = await project.run(srlink, ['discussion', '7']);
  process.env.TZ = tz;
  if (tz === undefined) delete process.env.TZ;
  assert.equal(out, [
    'SRdesk > #7 Flyer  [doing, owner lucy, due 2026-12-20]',
    "2026-12-02 09:00 lucy's SR Secretary: Approach",
    '',
    "    Use the shelter's words.",
    `2026-12-02 09:30 bill: ${'word '.repeat(18)}word`,
    `    ${'word '.repeat(11)}end`,
  ].join('\n'));
  assert.equal(sent('GET', '/api/projects/reachhomesafe/tasks/7/discussion').headers.authorization, 'Bearer srl_test');
});

test('discussion: nothing said yet, and a Slack failure is shown', async () => {
  routes['GET /api/projects/reachhomesafe/tasks/7/discussion'] = [200, { task: TASK, comments: [], slack: 'failed: Slack conversations.history: not_in_channel' }];
  assert.equal(await project.run(srlink, ['discussion', '7']), [
    'SRdesk > #7 Flyer  [doing, owner lucy, due 2026-12-20]',
    'nothing said yet.',
    '(Slack not read: failed: Slack conversations.history: not_in_channel)',
  ].join('\n'));
  await assert.rejects(project.run(srlink, ['discussion']), /which task\?/);
});
