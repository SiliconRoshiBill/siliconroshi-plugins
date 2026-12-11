// ============================================================
//  project.cjs -- `srlink project`: decide and review team tasks
//  on SRdesk from the user's own AI. The tasks are GitHub issues;
//  the project brain (goal, milestones, AGENTS.md, agents/<me>.md,
//  shared skills, session notes) lives in the project repo. SRdesk
//  (desk.siliconroshi.ai, SRDESK_URL overrides) reads and writes
//  both, so nothing is kept here.
//
//    srlink project                       my projects
//    srlink project brief [p]             goal, milestones, team and my instructions, skills
//    srlink project skill <name> [p]      one shared skill
//    srlink project note "<text>" --topic <t> [p]   save a session note in history/sessions/
//    srlink project inbox [p]             what waits for me
//    srlink project tasks [p]             open tasks
//    srlink project pool [p]              open tasks nobody holds, which anyone may claim
//    srlink project claim <n> [--due D]   take a task from the pool
//    srlink project unclaim <n> [--note "..."]   put my task back in the pool
//    srlink project approach <n> --text "..." | --file a.md   how I will do it (3 KB at most)
//    srlink project propose <n> --to lucy --due 2026-12-20 [--milestone "M1 ..."]
//    srlink project decide <n> accept|decline [--due D] [--words "..."]
//    srlink project submit <n> --file a.md --file b.png [--note "..."]
//    srlink project review <n> accept|changes [--note "..."]
//    srlink project get <n> [--dir ./review/<n>]
//    srlink project discussion <n>        what people said on it (issue + Slack thread)
//    srlink project remember "<lesson>" [p]   teach my SR Secretary one line (private)
//    srlink project memory [p]            what I taught it, numbered
//    srlink project forget <n> [p]        remove line n
//    srlink project employees [p]         agent kinds and employees
//    srlink project hire --file employee.md [p]   hire my own employee
//    srlink project fire <name> [p]       fire one (its owner or the coordinator)
//
//  --project p may be left out when the user is in one project.
//  Text files up to 1 MB go inline (they land in the repo); any
//  other file is PUT first (R2) and sent as its key. Every request
//  goes through srlink's api()/apiBytes(), so it is in the local log.
//
//  Shapes (SRdesk contracts 3, 5, 6, 11 and 13):
//    Task   { number, title, status, owner, awaiting, due, milestone, points,
//             suggested, sprint, approach, url }   (approach: posted since the latest
//             claim; suggested: the PM agent's points, until the coordinator confirms)
//    Result { task: Task, comment, slack }
//    Inbox  { me, decide[], review[], redo[], mine[] } of Task
//    Brief  { project, me, goal, agents, mine, memory: { heading, lines }, pm, employees,
//             skills: [{ name, description, path }], milestones: [{ title, due, open, closed }] }
//    Memory { lines: [{ n, text }] }   (Contract 13: only the caller's own, never shared)
//    Discussion { task: Task, comments: [{ who, at, text }], slack }  (oldest first, last 50)
//    Employees { kinds, defaults, employees: [{ name, display, kind, owner, serves, scope }], left_out }
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');

const SMALL = 1024 * 1024;
const EVERY_MS = 6 * 3600 * 1000;
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.zip': 'application/zip' };
const WAITING = [['decide', 'to decide'], ['review', 'to review'], ['redo', 'to redo']];
/* SRdesk refuses to take in a task of this many points with no Approach. */
const APPROACH_FROM_POINTS = 3;
const APPROACH_MAX = 3 * 1024;
const EMPLOYEE_MAX = 4 * 1024;

const base = () => String(process.env.SRDESK_URL || 'https://desk.siliconroshi.ai').replace(/\/$/, '');
const fail = (status, error) => new Error(`SRdesk > ${status} ${error || ''}`.trimEnd());

async function call(srlink, method, route, body) {
  const r = await srlink.api(method, route, body, srlink.authed(), base());
  if (!r.ok) throw fail(r.status, r.data.error);
  return r.data;
}

async function bytes(srlink, method, route, file) {
  const r = await srlink.apiBytes(method, route, file, srlink.authed(), base());
  if (!r.ok) throw fail(r.status, r.data.error);
  return r.data;
}

/* --project, else the one project the user is in. */
async function pick(srlink, f, given) {
  const named = typeof f.project === 'string' ? f.project : given;
  if (named) return encodeURIComponent(named);
  const mine = await call(srlink, 'GET', '/api/projects');
  if (mine.length === 1) return encodeURIComponent(mine[0].project);
  if (!mine.length) throw new Error('SRdesk > you are not in any project yet.');
  throw new Error(`SRdesk > you are in ${mine.length} projects; add --project ${mine.map((m) => m.project).join('|')}`);
}

const needsApproach = (t) => t.status === 'doing' && t.points >= APPROACH_FROM_POINTS && !t.approach;

const line = (t) => `  #${t.number} ${t.title}  [${[
  t.status,
  t.owner && `owner ${t.owner}`,
  t.awaiting && `waiting for ${t.awaiting}`,
  t.due && `due ${t.due}`,
  t.points && `${t.points} point${t.points === 1 ? '' : 's'}`,
  !t.points && t.suggested && `${t.suggested} points suggested`,
  t.milestone && `milestone ${t.milestone}`,
  t.sprint && `sprint ${t.sprint}`,
  needsApproach(t) && 'approach: missing',
].filter(Boolean).join(', ')}]`;

function poolText(tasks) {
  if (!tasks.length) return 'SRdesk > the pool is empty: every open task has someone.';
  return ['SRdesk > open to claim (srlink project claim <n>):', ...tasks.map(line)].join('\n');
}

function inboxText(b) {
  const groups = [...WAITING, ['mine', 'working on']].filter(([k]) => b[k]?.length);
  if (!groups.length) return `SRdesk > ${b.me}: nothing waits for you.`;
  return [`SRdesk > ${b.me}:`, ...groups.flatMap(([k, label]) => [`${label}:`, ...b[k].map(line)])].join('\n');
}

const memoryLines = (lines) => (lines.length ? lines.map((l) => `  ${l.n}. ${l.text}`) : ['(nothing yet: srlink project remember "<lesson>")']);

/* The person's private lessons, right after their agent card. An older SRdesk sends none. */
const memorySection = (m) => (m ? [`== ${m.heading} ==`, ...memoryLines(m.lines), ''] : []);

/* Which agent kind the AI acts as (ROLES.md): agents/<kind>.md in this skill */
const KIND_LINE = 'You act as this person\'s SR Secretary (kind sr-secretary, agents/sr-secretary.md in the SRlink skill). In a captain job you act as the project\'s PM agent (kind pm, agents/pm.md), following the PM agent card below.';

const employeeLine = (e) => `  ${e.name}: ${e.display}, kind ${e.kind}, serves ${e.serves}, may touch ${e.scope.join(', ') || 'nothing'}`;

/* The PM agent's card and the person's own employees; an older SRdesk sends neither */
function agentsSection(b) {
  const pm = b.pm === undefined ? [] : ['== PM agent (agents/pm.md) ==', String(b.pm || '').trim() || 'none: the repo has no agents/pm.md', ''];
  const mine = b.employees?.length ? ['== Your employees ==', ...b.employees.map(employeeLine), ''] : [];
  return [...pm, ...mine];
}

/* The brief, written for the AI to read before team work. */
function briefText(b) {
  const section = (title, text) => [`== ${title} ==`, String(text || '').trim() || '(empty)', ''];
  const milestones = (b.milestones || []).map((m) => `  ${m.title}  [${[m.due && `due ${m.due}`, `${m.open} open`, `${m.closed} closed`].filter(Boolean).join(', ')}]`);
  const skills = (b.skills || []).map((s) => `  ${s.name}: ${s.description || ''}  (${s.path})`);
  const mine = `Your agent (agents/${b.me}.md)`;
  return [
    `SRdesk > ${b.project} brief for ${b.me}. Follow it in this project's work.`,
    KIND_LINE,
    '',
    ...section('Goal (PROJECT.md)', b.goal),
    '== Open milestones ==', ...(milestones.length ? milestones : ['(none)']), '',
    ...section('Every agent (AGENTS.md)', b.agents),
    ...(b.mine ? section(mine, b.mine) : [`== ${mine} ==`, `none: the repo has no agents/${b.me}.md`, '']),
    ...memorySection(b.memory),
    ...agentsSection(b),
    '== Shared skills ==', ...(skills.length ? skills : ['(none)']),
    ...(skills.length ? [`Read one before using it: srlink project skill <name> ${b.project}`] : []),
  ].join('\n');
}

async function skill(srlink, f) {
  const name = f._[1];
  if (!name) throw new Error('SRdesk > which skill? srlink project skill <name> (srlink project brief lists them)');
  const p = await pick(srlink, f, f._[2]);
  return (await bytes(srlink, 'GET', `/api/projects/${p}/skills/${encodeURIComponent(name)}`)).toString('utf8');
}

async function note(srlink, f) {
  const text = f._[1];
  if (!text || typeof f.topic !== 'string') throw new Error('SRdesk > srlink project note "<text>" --topic <topic>');
  const p = await pick(srlink, f, f._[2]);
  const r = await call(srlink, 'POST', `/api/projects/${p}/notes`, { topic: f.topic, text });
  return `SRdesk > saved ${r.path}\n  ${r.url}`;
}

/* Private memory (Contract 13): one route each, the caller's own file only. */
async function remember(srlink, f) {
  const text = f._[1];
  if (typeof text !== 'string' || !text.trim()) throw new Error('SRdesk > srlink project remember "<lesson>" (one line)');
  const p = await pick(srlink, f, f._[2]);
  const r = await call(srlink, 'POST', `/api/projects/${p}/memory`, { text });
  return `SRdesk > remembered as line ${r.n} of ${r.lines} (private: only you see it).`;
}

async function memory(srlink, f) {
  const { lines } = await call(srlink, 'GET', `/api/projects/${await pick(srlink, f, f._[1])}/memory`);
  return [`SRdesk > what you taught your SR Secretary (private, ${lines.length} of 200 lines):`, ...memoryLines(lines)].join('\n');
}

async function forget(srlink, f) {
  const n = f._[1];
  if (!/^\d+$/.test(String(n))) throw new Error('SRdesk > which line? srlink project forget <n> (srlink project memory numbers them)');
  const r = await call(srlink, 'DELETE', `/api/projects/${await pick(srlink, f, f._[2])}/memory/${n}`);
  return `SRdesk > forgot line ${r.removed}; ${r.lines} left.`;
}

/* Employees (ROLES.md): a person's own named agents with a goal */
async function employees(srlink, f) {
  const r = await call(srlink, 'GET', `/api/projects/${await pick(srlink, f, f._[1])}/employees`);
  const own = r.kinds.filter((k) => !r.defaults.includes(k));
  return [
    `SRdesk > agent kinds: ${r.defaults.join(', ')} (default)${own.length ? `, ${own.join(', ')}` : ''}`,
    ...(r.employees.length ? ['employees:', ...r.employees.map((e) => `${employeeLine(e)}, works for ${e.owner}`)] : ['no employees yet (srlink project hire --file employee.md)']),
    ...(r.left_out?.length ? ['left out (fix the file):', ...r.left_out.map((x) => `  ${x.path}: ${x.why}`)] : []),
  ].join('\n');
}

async function hire(srlink, f) {
  if (f.file.length !== 1) throw new Error('SRdesk > srlink project hire --file employee.md (one file: the employee and its kind)');
  const text = fs.readFileSync(f.file[0], 'utf8');
  if (Buffer.byteLength(text) > EMPLOYEE_MAX) throw new Error(`SRdesk > the employee file is over ${EMPLOYEE_MAX} bytes; keep it short.`);
  const r = await call(srlink, 'POST', `/api/projects/${await pick(srlink, f, f._[1])}/employees`, { text });
  return r.committed
    ? `SRdesk > hired ${r.display} (${r.name}, kind ${r.kind}); it works for you now.\n  ${r.files.join('\n  ')}`
    : `SRdesk > ${r.display} waits for the coordinator's yes (it serves the project or posts in Slack).\n  ${r.pull}${r.slack ? `\n  Slack: ${r.slack}` : ''}`;
}

async function fire(srlink, f) {
  const name = f._[1];
  if (!name) throw new Error('SRdesk > which employee? srlink project fire <name> (srlink project employees lists them)');
  const r = await call(srlink, 'DELETE', `/api/projects/${await pick(srlink, f, f._[2])}/employees/${encodeURIComponent(name)}`);
  return `SRdesk > fired ${r.fired}${r.kind_removed ? `; kind ${r.kind_removed} removed` : ''}.`;
}

const said = (r) => [`SRdesk > ${String(r.comment || '').replace(/\*\*/g, '')}`, `  issue now: ${line(r.task).trim()}`, r.slack && `  Slack: ${r.slack}`].filter(Boolean).join('\n');

/* --text or one --file, trimmed. Over 3 KB is refused here, before anything is sent. */
function approachText(f) {
  if (Number(typeof f.text === 'string') + f.file.length !== 1) throw new Error('SRdesk > give the approach once: srlink project approach <n> --text "..." or --file approach.md');
  const text = (typeof f.text === 'string' ? f.text : fs.readFileSync(f.file[0], 'utf8')).trim();
  const size = Buffer.byteLength(text);
  if (!text) throw new Error('SRdesk > the approach is empty: options (free first), cost in money and time, the pick, and the steps.');
  if (size > APPROACH_MAX) throw new Error(`SRdesk > the approach is ${size} bytes; SRdesk takes ${APPROACH_MAX} (3 KB) at most. Shorten it and send again.`);
  return text;
}

/* The body each move sends. submit reads its files after the project is known. */
const BODY = {
  propose: (f) => ({ to: f.to, due: f.due, milestone: f.milestone }),
  decide: (f) => ({ answer: f._[2], due: f.due, words: f.words }),
  review: (f) => ({ verdict: f._[2], note: f.note }),
  claim: (f) => ({ due: f.due }),
  unclaim: (f) => ({ note: f.note }),
  approach: (f) => ({ text: approachText(f) }),
  estimate: (f) => ({ points: Number(f._[2]) }),
};
const TASK_COMMANDS = [...Object.keys(BODY), 'submit', 'get', 'discussion'];

/* Valid UTF-8 with no NUL byte counts as text. */
const isText = (data) => !data.includes(0) && Buffer.from(data.toString('utf8')).equals(data);

/* Small text inline; everything else uploaded first. `notes` gets one line per upload. */
async function prepare(srlink, p, n, files, notes) {
  const out = [];
  for (const file of files) {
    const data = fs.readFileSync(file);
    const name = path.basename(file);
    if (data.length <= SMALL && isText(data)) { out.push({ name, text: data.toString('utf8') }); continue; }
    const type = TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream';
    const up = await bytes(srlink, 'PUT', `/api/projects/${p}/files/${n}/${encodeURIComponent(name)}`, { bytes: data, type });
    notes.push(`  uploaded ${name} (${up.bytes} bytes)`);
    out.push({ name, key: up.key, bytes: up.bytes });
  }
  return out;
}

async function get(srlink, p, n, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const list = await call(srlink, 'GET', `/api/projects/${p}/tasks/${n}/files`);
  const all = [...(list.r2 || []), ...(list.repo || [])];
  for (const o of all) {
    const data = await bytes(srlink, 'GET', `/api/projects/${p}/files/${n}/${encodeURIComponent(o.name)}`);
    fs.writeFileSync(path.join(dir, path.basename(o.name)), data);
  }
  return all.length ? `SRdesk > saved to ${dir}: ${all.map((o) => `${o.name} (${o.bytes} bytes)`).join(', ')}` : `SRdesk > task #${n} has no files yet.`;
}

/* "YYYY-MM-DD HH:MM" in the user's own time zone */
const pad = (x) => String(x).padStart(2, '0');
const stamp = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/* One paragraph -> lines of at most `width`; a longer word stays whole */
function wrap(text, width) {
  const out = [];
  let cur = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (cur && cur.length + 1 + word.length > width) { out.push(cur); cur = word; } else cur = cur ? `${cur} ${word}` : word;
  }
  return [...out, cur];
}

const WIDTH = 100;
const INDENT = '    ';

function entryText(e) {
  const head = `${stamp(e.at)} ${e.who}: `;
  const lines = String(e.text || '').trim().split('\n').flatMap((p) => wrap(p, WIDTH - INDENT.length));
  return [`${head}${lines[0] || ''}`, ...lines.slice(1).map((l) => (l ? `${INDENT}${l}` : ''))].join('\n');
}

function discussionText(d) {
  const said = d.comments.length ? d.comments.map(entryText) : ['nothing said yet.'];
  const slack = String(d.slack || '').startsWith('failed') ? [`(Slack not read: ${d.slack})`] : [];
  return [`SRdesk > ${line(d.task).trim()}`, ...said, ...slack].join('\n');
}

async function projects(srlink) {
  const mine = await call(srlink, 'GET', '/api/projects');
  if (!mine.length) return 'SRdesk > you are not in any project yet.';
  return ['SRdesk > your projects:', ...mine.map((m) => `  ${m.project}  (${m.repo}, you are ${m.me})`)].join('\n');
}

async function task(srlink, cmd, f) {
  const n = f._[1];
  if (!/^\d+$/.test(String(n))) throw new Error(`SRdesk > which task? Give its number: srlink project ${cmd} <n> ...`);
  const body = BODY[cmd]?.(f);
  const p = await pick(srlink, f);
  const route = `/api/projects/${p}/tasks/${n}/${cmd}`;
  if (cmd === 'get') return get(srlink, p, n, typeof f.dir === 'string' ? f.dir : path.join('review', n));
  if (cmd === 'discussion') return discussionText(await call(srlink, 'GET', `/api/projects/${p}/tasks/${n}/discussion`));
  if (body) return said(await call(srlink, 'POST', route, body));
  const notes = [];
  const files = await prepare(srlink, p, n, f.file, notes);
  return [...notes, said(await call(srlink, 'POST', route, { note: f.note, files }))].join('\n');
}

async function run(srlink, args) {
  const f = srlink.flags(args);
  const cmd = f._[0];
  if (!cmd) return projects(srlink);
  if (cmd === 'brief') return briefText(await call(srlink, 'GET', `/api/projects/${await pick(srlink, f, f._[1])}/brief`));
  if (cmd === 'skill') return skill(srlink, f);
  if (cmd === 'note') return note(srlink, f);
  if (cmd === 'remember') return remember(srlink, f);
  if (cmd === 'memory') return memory(srlink, f);
  if (cmd === 'forget') return forget(srlink, f);
  if (cmd === 'employees') return employees(srlink, f);
  if (cmd === 'hire') return hire(srlink, f);
  if (cmd === 'fire') return fire(srlink, f);
  if (cmd === 'inbox') return inboxText(await call(srlink, 'GET', `/api/projects/${await pick(srlink, f, f._[1])}/inbox`));
  if (cmd === 'tasks') return (await call(srlink, 'GET', `/api/projects/${await pick(srlink, f, f._[1])}/tasks`)).map(line).join('\n') || 'SRdesk > no open tasks.';
  if (cmd === 'pool') return poolText(await call(srlink, 'GET', `/api/projects/${await pick(srlink, f, f._[1])}/pool`));
  if (TASK_COMMANDS.includes(cmd)) return task(srlink, cmd, f);
  throw new Error(`SRdesk > unknown command: project ${cmd}. Run "srlink help project".`);
}

/* "1 to decide, 2 to review", or '' when nothing waits. */
function waiting(b) {
  return WAITING.filter(([k]) => b[k]?.length).map(([k, label]) => `${b[k].length} ${label}`).join(', ');
}

/* Session start, at most every 6 hours: one line per project that
 * points to the brief, with what waits for the user when anything
 * does. Offline, logged out or no project: []. */
async function reminder(srlink, now = Date.now()) {
  const cfg = srlink.loadConfig();
  if (!cfg.token || (cfg.projectRemindedAt && now - Date.parse(cfg.projectRemindedAt) < EVERY_MS)) return [];
  const mine = await call(srlink, 'GET', '/api/projects').catch(() => []);
  const boxes = await Promise.all(mine.map((m) => call(srlink, 'GET', `/api/projects/${encodeURIComponent(m.project)}/inbox`).catch(() => ({}))));
  const hint = (cmd, p) => `srlink project ${cmd}${mine.length > 1 ? ` ${p}` : ''}`;
  const lines = mine.map(({ project: p }, i) => {
    const brief = `brief: run \`${hint('brief', p)}\` before team work`;
    const w = waiting(boxes[i]);
    return w ? `SRdesk: ${p} has ${w} (${hint('inbox', p)}); ${brief}` : `SRdesk: ${p} ${brief}`;
  });
  if (lines.length) srlink.saveConfig({ ...srlink.loadConfig(), projectRemindedAt: new Date(now).toISOString() });
  return lines;
}

module.exports = { run, reminder, inboxText, EVERY_MS, SMALL };
