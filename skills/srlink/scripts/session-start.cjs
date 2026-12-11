// ============================================================
//  session-start.cjs -- SessionStart hook: hand Claude the work
//  only a browser can do (Rednote, LinkedIn, X):
//    - the user's posts of the last 3 days (and any with unverified
//      feed comments): read every comment and report it (observed);
//      the server recognises the members and keeps the rest.
//  At most one reminder every 6 hours, at most 10 items of each.
//  Once a week it also asks for a fresh draft of a creator's intro
//  (intro.cjs).
//  Every 3 hours it also asks Claude to look for posts the user
//  published by hand on LinkedIn / X (own-posts.cjs).
//  Every 6 hours at most, one line per SRdesk project: what waits
//  for the user, if anything, and the brief to read (project.cjs).
//  One line when the privacy sentinel blocked or warned since the
//  last session (sentinel-srlink.cjs).
//  Also turns the background check on for a logged-in user who never
//  had it (sync.cjs ensureScheduled), refreshes the skill copy other
//  AIs link to (install.cjs), and once a day looks for a newer SRlink
//  (upgrade.cjs). Removes the waiting files an older SRlink kept
//  (srlink.cjs dropOldWaiting). Silent when there is nothing.
// ============================================================

const path = require('path');
const srlink = require('./srlink.cjs');
const { loadConfig, saveConfig, api, authed } = srlink;

const EVERY_MS = 6 * 3600 * 1000;
const MAX = 10;

/* My post links of the last 3 days, plus any with an unverified feed comment. */
async function linksToCheck() {
  const r = await api('GET', '/api/srlink/to-check', null, authed()).catch(() => null);
  return r?.ok ? r.data.links.slice(0, MAX) : [];
}

async function note() {
  try { srlink.dropOldWaiting(); } catch { /* nothing to remove */ }
  try { require('./install.cjs').refresh(); } catch { /* other AIs keep the old copy */ }
  const upgrade = await require('./upgrade.cjs').check(srlink).catch(() => null);
  if (!loadConfig().token) return upgrade;
  const scheduled = require('./sync.cjs').ensureScheduled();
  const intro = await require('./intro.cjs').reminder(srlink, path.join(__dirname, 'srlink.cjs')).catch(() => []);
  let own = [];
  own = await require('./own-posts.cjs').reminder(srlink, path.join(__dirname, 'srlink.cjs')).catch(() => []);
  const project = await require('./project.cjs').reminder(srlink).catch(() => []);
  const caught = (() => { try { return require('./sentinel-srlink.cjs').reminder(srlink); } catch { return []; } })();
  const first = [upgrade, scheduled && `SRlink: ${scheduled} Tell the user in one line.`].filter(Boolean);
  const lines = [...first, ...caught, ...await reminders(), ...intro, ...own, ...project];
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
  const links = await linksToCheck();
  return links.length ? commentsNote(links, path.join(__dirname, 'srlink.cjs')) : [];
}

/* Owner, 2026-12-01: the server lists the user's post links of the
 * last 3 days (and any with unverified feed comments); Claude reads
 * every comment and reports it. The server recognises members by the
 * name under the comment and keeps everyone else once per post. The
 * user is never asked who anyone is. */
function commentsNote(links, cli) {
  return [
    `SRlink (do this quietly; do not ask the user anything): open each of the user's posts below in Chrome, read every comment (the name it is shown under and its full text), and report them in one command per post. Run it even when there are no comments, so the post counts as checked:`,
    `  node "${cli}" observed --url <url> --platform <platform> --comment "<name as shown> :: <the comment, word for word>" --comment "..." ...`,
    ...links.map((l) => `- ${l.platform} ${l.url}`),
  ];
}

if (require.main === module && !require('./upgrade.cjs').handOver(__filename)) {
  note().then((text) => {
    if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } }));
  }).catch(() => { /* a broken hook must never break the session */ }).finally(() => process.exit(0));
}

module.exports = { note, commentsToClaim };
