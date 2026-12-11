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
//    srlink project propose <n> --to lucy --due 2026-12-20 [--milestone "M1 ..."]
//    srlink project decide <n> accept|decline [--due D] [--words "..."]
//    srlink project submit <n> --file a.md --file b.png [--note "..."]
//    srlink project review <n> accept|changes [--note "..."]
//    srlink project get <n> [--dir ./review/<n>]
//
//  --project p may be left out when the user is in one project.
//  Text files up to 1 MB go inline (they land in the repo); any
//  other file is PUT first (R2) and sent as its key. Every request
//  goes through srlink's api()/apiBytes(), so it is in the local log
//  and read by the privacy sentinel; submit and note are read whole
//  before the first request (sentinel-srlink.cjs).
//
//  Shapes (SRdesk contracts 3 and 5):
//    Task   { number, title, status, owner, awaiting, due, milestone, url }
//    Result { task: Task, comment, slack }
//    Inbox  { me, decide[], review[], redo[], mine[] } of Task
//    Brief  { project, me, goal, agents, mine, skills: [{ name, description, path }],
//             milestones: [{ title, due, open, closed }] }
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');
const sentinel = require('./sentinel-srlink.cjs');

const SMALL = 1024 * 1024;
const EVERY_MS = 6 * 3600 * 1000;
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.zip': 'application/zip' };
const WAITING = [['decide', 'to decide'], ['review', 'to review'], ['redo', 'to redo']];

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

const line = (t) => `  #${t.number} ${t.title}  [${[t.status, t.owner && `owner ${t.owner}`, t.awaiting && `waiting for ${t.awaiting}`, t.due && `due ${t.due}`, t.milestone && `milestone ${t.milestone}`].filter(Boolean).join(', ')}]`;

function inboxText(b) {
  const groups = [...WAITING, ['mine', 'working on']].filter(([k]) => b[k]?.length);
  if (!groups.length) return `SRdesk > ${b.me}: nothing waits for you.`;
  return [`SRdesk > ${b.me}:`, ...groups.flatMap(([k, label]) => [`${label}:`, ...b[k].map(line)])].join('\n');
}

/* The brief, written for the AI to read before team work. */
function briefText(b) {
  const section = (title, text) => [`== ${title} ==`, String(text || '').trim() || '(empty)', ''];
  const milestones = (b.milestones || []).map((m) => `  ${m.title}  [${[m.due && `due ${m.due}`, `${m.open} open`, `${m.closed} closed`].filter(Boolean).join(', ')}]`);
  const skills = (b.skills || []).map((s) => `  ${s.name}: ${s.description || ''}  (${s.path})`);
  const mine = `Your agent (agents/${b.me}.md)`;
  return [
    `SRdesk > ${b.project} brief for ${b.me}. Follow it in this project's work.`,
    '',
    ...section('Goal (PROJECT.md)', b.goal),
    '== Open milestones ==', ...(milestones.length ? milestones : ['(none)']), '',
    ...section('Every agent (AGENTS.md)', b.agents),
    ...(b.mine ? section(mine, b.mine) : [`== ${mine} ==`, `none: the repo has no agents/${b.me}.md`, '']),
    '== Shared skills ==', ...(skills.length ? skills : ['(none)']),
    ...(skills.length ? [`Read one before using it: srlink project skill <name> ${b.project}`] : []),
  ].join('\n');
}

/* The goal, kept where the sentinel's relevance check reads it
 * (~/.srlink/agents/<project>/brief.json, Contract 10). */
function keepGoal(b) {
  try {
    const dir = path.join(process.env.SRLINK_HOME || path.join(require('os').homedir(), '.srlink'), 'agents', path.basename(String(b.project)));
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'brief.json'), JSON.stringify({ project: b.project, goal: b.goal, at: new Date().toISOString() }), { mode: 0o600 });
  } catch { /* the brief still prints */ }
  return b;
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

const said = (r) => [`SRdesk > ${String(r.comment || '').replace(/\*\*/g, '')}`, `  issue now: ${line(r.task).trim()}`, r.slack && `  Slack: ${r.slack}`].filter(Boolean).join('\n');

const isText = sentinel.isText;

/* The sentinel reads everything a hand-in or a note will send (text
 * files whole, binaries by name) before the first request, so a block
 * in the last file never leaves the first ones uploaded. */
function prescan(cmd, words, files = []) {
  const hits = [...sentinel.check(words, 'note')];
  for (const file of files) {
    const data = fs.readFileSync(file);
    const name = path.basename(file);
    hits.push(...sentinel.check(name, 'file name'), ...(isText(data) ? sentinel.check(data.toString('utf8'), name) : []));
  }
  sentinel.precheck(hits, { method: 'FILES', path: `project ${cmd}` });
}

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

async function projects(srlink) {
  const mine = await call(srlink, 'GET', '/api/projects');
  if (!mine.length) return 'SRdesk > you are not in any project yet.';
  return ['SRdesk > your projects:', ...mine.map((m) => `  ${m.project}  (${m.repo}, you are ${m.me})`)].join('\n');
}

async function task(srlink, cmd, f) {
  const n = f._[1];
  if (!/^\d+$/.test(String(n))) throw new Error(`SRdesk > which task? Give its number: srlink project ${cmd} <n> ...`);
  const p = await pick(srlink, f);
  const route = `/api/projects/${p}/tasks/${n}/${cmd}`;
  if (cmd === 'get') return get(srlink, p, n, typeof f.dir === 'string' ? f.dir : path.join('review', n));
  if (cmd === 'propose') return said(await call(srlink, 'POST', route, { to: f.to, due: f.due, milestone: f.milestone }));
  if (cmd === 'decide') return said(await call(srlink, 'POST', route, { answer: f._[2], due: f.due, words: f.words }));
  if (cmd === 'review') return said(await call(srlink, 'POST', route, { verdict: f._[2], note: f.note }));
  const notes = [];
  const files = await prepare(srlink, p, n, f.file, notes);
  return [...notes, said(await call(srlink, 'POST', route, { note: f.note, files }))].join('\n');
}

async function run(srlink, args) {
  const f = srlink.flags(args);
  const cmd = f._[0];
  if (!cmd) return projects(srlink);
  if (cmd === 'brief') return briefText(keepGoal(await call(srlink, 'GET', `/api/projects/${await pick(srlink, f, f._[1])}/brief`)));
  if (cmd === 'skill') return skill(srlink, f);
  if (cmd === 'note') { prescan('note', f._[1]); return note(srlink, f); }
  if (cmd === 'submit') prescan('submit', f.note, f.file);
  if (cmd === 'inbox') return inboxText(await call(srlink, 'GET', `/api/projects/${await pick(srlink, f, f._[1])}/inbox`));
  if (cmd === 'tasks') return (await call(srlink, 'GET', `/api/projects/${await pick(srlink, f, f._[1])}/tasks`)).map(line).join('\n') || 'SRdesk > no open tasks.';
  if (['propose', 'decide', 'submit', 'review', 'get'].includes(cmd)) return task(srlink, cmd, f);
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
