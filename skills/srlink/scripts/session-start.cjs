// ============================================================
//  session-start.cjs -- SessionStart hook: hand Claude the work
//  only a browser can do (Rednote, LinkedIn, X):
//    - waiting posts that should be out by now (hook.cjs dueReminder),
//      so a new session looks for them before its first tool call;
//    - (the session scan is gone: the server registers YouTube, 2026-11-27)
//    - feed comments on the user's posts whose writer has no handle
//      there yet: find who wrote it under the post, then claim.
//  At most one reminder every 6 hours, at most 10 items of each.
//  Once a week it also asks for a fresh draft of a creator's intro
//  (intro.cjs).
//  Every 3 hours it also asks Claude to look for posts the user
//  published by hand on LinkedIn / X (own-posts.cjs).
//  Also turns the background check on for a logged-in user who never
//  had it (sync.cjs ensureScheduled), refreshes the skill copy other
//  AIs link to (install.cjs), and once a day looks for a newer SRlink
//  (upgrade.cjs). Silent when there is nothing.
// ============================================================

const path = require('path');
const srlink = require('./srlink.cjs');
const { loadConfig, saveConfig, api, authed } = srlink;

const EVERY_MS = 6 * 3600 * 1000;
const MAX = 10;

/* Feed comments on my posts whose writer has no handle on a browser-only platform. */
async function unmatchedForBrowser() {
  const r = await api('GET', '/api/srlink/unmatched', null, authed()).catch(() => null);
  if (!r?.ok) return [];
  return r.data.unmatched.flatMap((u) => u.missing.filter((p) => p !== 'youtube')
    .map((platform) => ({ ...u, platform, url: u.links.find((l) => l.platform === platform).url }))).slice(0, MAX);
}

async function note() {
  try { require('./install.cjs').refresh(); } catch { /* other AIs keep the old copy */ }
  const upgrade = await require('./upgrade.cjs').check(srlink).catch(() => null);
  if (!loadConfig().token) return upgrade;
  const scheduled = require('./sync.cjs').ensureScheduled();
  const due = await require('./hook.cjs').dueReminder(srlink).catch(() => null);
  const intro = await require('./intro.cjs').reminder(srlink, path.join(__dirname, 'srlink.cjs')).catch(() => []);
  let own = [];
  own = await require('./own-posts.cjs').reminder(srlink, path.join(__dirname, 'srlink.cjs')).catch(() => []);
  const first = [upgrade, scheduled && `SRlink: ${scheduled} Tell the user in one line.`, due].filter(Boolean);
  const lines = [...first, ...await reminders(), ...intro, ...own];
  return lines.length ? lines.join('\n') : null;
}

async function reminders() {
  const cfg = loadConfig();
  if (cfg.lastScanReminder && Date.now() - Date.parse(cfg.lastScanReminder) < EVERY_MS) return [];
  const lines = await commentsToClaim();
  if (lines.length) saveConfig({ ...cfg, lastScanReminder: new Date().toISOString() });
  return lines;
}

/* Asked for by name ("SRlink sync", sync.cjs): no 6-hour wait. */
async function commentsToClaim() {
  const comments = await unmatchedForBrowser();
  return comments.length ? commentsNote(comments, path.join(__dirname, 'srlink.cjs')) : [];
}

function commentsNote(comments, cli) {
  return [
    `SRlink: ${comments.length} comment(s) on the user's posts were taken from the SRlink feed by members whose account on that platform is unknown. Tell the user in one line, then for each open the post in Chrome, find the comment that reads like the text below (the member may have edited it), and if found run`,
    `  node "${cli}" claim <post_id> <person_id> <platform> <the commenter's account name as shown>`,
    ...comments.map((c) => `- post ${c.post_id} person ${c.person_id} ${c.platform} ${c.url}\n  comment: ${c.comment_text}`),
    'Skip any comment written by the user themselves. Do not claim when unsure.',
  ];
}

if (require.main === module && !require('./upgrade.cjs').handOver(__filename)) {
  note().then((text) => {
    if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } }));
  }).catch(() => { /* a broken hook must never break the session */ }).finally(() => process.exit(0));
}

module.exports = { note, commentsToClaim };
