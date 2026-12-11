// ============================================================
//  project.cjs -- `srlink project`: decide and review team tasks
//  on SRdesk from the user's own AI. The tasks are GitHub issues;
//  SRdesk (desk.siliconroshi.ai, SRDESK_URL overrides) reads and
//  writes them, so nothing is kept here.
//
//    srlink project                       my projects
//    srlink project inbox [p]             what waits for me
//    srlink project tasks [p]             open tasks
//    srlink project propose <n> --to lucy --due 2026-12-20
//    srlink project decide <n> accept|decline [--due D] [--words "..."]
//    srlink project submit <n> --file a.md --file b.png [--note "..."]
//    srlink project review <n> accept|changes [--note "..."]
//    srlink project get <n> [--dir ./review/<n>]
//
//  --project p may be left out when the user is in one project.
//  Text files up to 1 MB go inline (they land in the repo); any
//  other file is PUT first (R2) and sent as its key. Every request
//  goes through srlink's api()/apiBytes(), so it is in the local log.
//
//  Shapes (SRdesk contract 3):
//    Task   { number, title, status, owner, awaiting, due, url }
//    Result { task: Task, comment, slack }
//    Inbox  { me, decide[], review[], redo[], mine[] } of Task
// ============================================================
'use strict';

const fs = require('fs');
const path = require('path');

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

const line = (t) => `  #${t.number} ${t.title}  [${[t.status, t.owner && `owner ${t.owner}`, t.awaiting && `waiting for ${t.awaiting}`, t.due && `due ${t.due}`].filter(Boolean).join(', ')}]`;

function inboxText(b) {
  const groups = [...WAITING, ['mine', 'working on']].filter(([k]) => b[k]?.length);
  if (!groups.length) return `SRdesk > ${b.me}: nothing waits for you.`;
  return [`SRdesk > ${b.me}:`, ...groups.flatMap(([k, label]) => [`${label}:`, ...b[k].map(line)])].join('\n');
}

const said = (r) => [`SRdesk > ${String(r.comment || '').replace(/\*\*/g, '')}`, `  issue now: ${line(r.task).trim()}`, r.slack && `  Slack: ${r.slack}`].filter(Boolean).join('\n');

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
  if (cmd === 'propose') return said(await call(srlink, 'POST', route, { to: f.to, due: f.due }));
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
  if (cmd === 'inbox') return inboxText(await call(srlink, 'GET', `/api/projects/${await pick(srlink, f, f._[1])}/inbox`));
  if (cmd === 'tasks') return (await call(srlink, 'GET', `/api/projects/${await pick(srlink, f, f._[1])}/tasks`)).map(line).join('\n') || 'SRdesk > no open tasks.';
  if (['propose', 'decide', 'submit', 'review', 'get'].includes(cmd)) return task(srlink, cmd, f);
  throw new Error(`SRdesk > unknown command: project ${cmd}. Run "srlink help project".`);
}

/* "1 to decide, 2 to review", or '' when nothing waits. */
function waiting(b) {
  return WAITING.filter(([k]) => b[k]?.length).map(([k, label]) => `${b[k].length} ${label}`).join(', ');
}

/* Session start: one line per project with something waiting, at
 * most every 6 hours. Offline, logged out or no project: []. */
async function reminder(srlink, now = Date.now()) {
  const cfg = srlink.loadConfig();
  if (!cfg.token || (cfg.projectRemindedAt && now - Date.parse(cfg.projectRemindedAt) < EVERY_MS)) return [];
  const mine = await call(srlink, 'GET', '/api/projects').catch(() => []);
  const boxes = await Promise.all(mine.map((m) => call(srlink, 'GET', `/api/projects/${encodeURIComponent(m.project)}/inbox`).catch(() => ({}))));
  const hint = (p) => `srlink project inbox${mine.length > 1 ? ` ${p}` : ''}`;
  const lines = mine.map((m, i) => [m.project, waiting(boxes[i])]).filter(([, w]) => w).map(([p, w]) => `SRdesk: ${p} has ${w} (${hint(p)})`);
  if (lines.length) srlink.saveConfig({ ...srlink.loadConfig(), projectRemindedAt: new Date(now).toISOString() });
  return lines;
}

module.exports = { run, reminder, inboxText, EVERY_MS, SMALL };
