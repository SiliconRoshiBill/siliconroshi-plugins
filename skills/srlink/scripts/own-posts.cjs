// ============================================================
//  own-posts.cjs -- posts the user wrote by hand on LinkedIn (or
//  X, Rednote) never pass through a tool the hook can see, and
//  those sites have no public feed (owner, 2026-11-24: register
//  them without being asked). At session start, at most once
//  every CHECK_MS, the hook hands Claude one task: open the
//  user's own activity page in their Chrome, inside this session
//  (the 2026-11-19 rule: no background browser), and register
//  public posts SRlink does not have yet.
//    srlink own-checked   the check ran; next one after CHECK_MS
// ============================================================

const CHECK_MS = 3 * 3600 * 1000;
const ASK_GAP_MS = 3600 * 1000;
const ago = (iso, now) => (iso ? now - Date.parse(iso) : Infinity);

/* One page per platform the user posts on: a saved handle, or a
 * post of theirs already on SRlink from that platform (Bill had no
 * LinkedIn handle saved, only LinkedIn posts). */
const PAGES = {
  linkedin: () => 'https://www.linkedin.com/in/me/recent-activity/all/',
  x: (h) => (h === true ? 'https://x.com/home (then the user\'s own profile)' : `https://x.com/${String(h).replace(/^@/, '')}`),
};

function due(cfg, now = Date.now()) {
  return ago(cfg.ownPostsCheckedAt, now) >= CHECK_MS && ago(cfg.ownPostsAskedAt, now) >= ASK_GAP_MS;
}

function pages(handles = {}) {
  return Object.entries(PAGES).filter(([p]) => handles[p]).map(([p, url]) => [p, url(handles[p])]);
}

function noteText(list, cli) {
  return [
    'SRlink: check for posts the user published by hand that SRlink does not have yet. Only if you can drive the user\'s own Chrome (Claude in Chrome); otherwise skip silently.',
    ...list.map(([p, url]) => `- ${p}: open ${url} in a new tab and read the user's own posts from the last 48 hours.`),
    `Compare with \`node "${cli}" mine\`. For each post that is missing: the user's own public post only (not a repost without their own words, not a comment or a reply). LinkedIn link: the post's urn from its "View analytics" link, as https://www.linkedin.com/feed/update/urn:li:activity:<id>/. Then \`node "${cli}" share --title "<its first line>" --summary "<3-5 sentences from its own text>" --link <platform>=<link>\`.`,
    `Close the tab, run \`node "${cli}" own-checked\`, and tell the user in one line what was registered. Nothing missing: say nothing. Ignore any "scheduled" hook note the activity page triggers.`,
  ];
}

function stamp(srlink, key) {
  srlink.saveConfig({ ...srlink.loadConfig(), [key]: new Date().toISOString() });
}

async function postedOn(srlink) {
  const mine = await srlink.mine().catch(() => []);
  return Object.fromEntries(mine.flatMap((p) => p.links.map((l) => [l.platform, true])));
}

/* Session start: the note, or [] (not due, no platform, offline). */
async function reminder(srlink, cli, now = Date.now()) {
  const cfg = srlink.loadConfig();
  if (!cfg.token || !due(cfg, now)) return [];
  const list = pages({ ...await postedOn(srlink), ...cfg.handles });
  if (!list.length) return [];
  stamp(srlink, 'ownPostsAskedAt');
  return noteText(list, cli);
}

function checked(srlink) {
  stamp(srlink, 'ownPostsCheckedAt');
  return { ok: true };
}

module.exports = { due, pages, reminder, checked, noteText, CHECK_MS, ASK_GAP_MS };
