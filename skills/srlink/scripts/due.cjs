// ============================================================
//  due.cjs -- waiting posts that should be out by now: a scheduled
//  post whose time has passed, or a post under the platform's review
//  (waiting.cjs; LinkedIn, X, Rednote ...). Their link is found in
//  the user's own browser without asking them (owner, 2026-11-19),
//  and only then are they registered on SRlink (owner, 2026-11-22).
//
//    node srlink.cjs due                 the list, as JSON
//    node srlink.cjs due --steps         what the AI does for each one
//    node srlink.cjs due --upcoming      scheduled ones not out yet (ids)
//    node srlink.cjs due --missing <id>  the user cancelled it (or the
//                                        platform rejected it): it stops waiting
//
//  LinkedIn and X post ids carry their publish time, so the page
//  script below lists the user's posts with exact times; the AI
//  picks the one whose text matches the summary, nearest the
//  scheduled time. Not found: nothing is marked; a later look
//  tries again (the wait doubles, up to about an hour), and the server stops listing it after 3 days
//  (owner, 2026-11-19).
// ============================================================

const path = require('path');

const CLI = path.join(__dirname, 'srlink.cjs');
const tag = (p) => (/^w/.test(String(p.id)) ? p.id : `#${p.id}`);   /* w3 waits here; #91 is an older card on SRlink */
const BEFORE_MS = 2 * 86400_000;         /* it may go out early, even a day or two */

/* ------------------------------------------------------------
 *  Where the user's own posts are listed, newest first
 * ------------------------------------------------------------ */
const bare = (h) => String(h || '').replace(/^@/, '').replace(/^u\//, '');
const PROFILE = {
  linkedin: () => 'https://www.linkedin.com/in/me/recent-activity/all/',
  x: (h) => h && `https://x.com/${bare(h)}`,
  tiktok: (h) => h && `https://www.tiktok.com/@${bare(h)}`,
  instagram: (h) => h && `https://www.instagram.com/${bare(h)}/`,
  reddit: (h) => h && `https://www.reddit.com/user/${bare(h)}/submitted/`,
  xiaohongshu: (h) => /^https?:/.test(h || '') ? h : null,
};

/* ------------------------------------------------------------
 *  Page scripts: run in the profile page, return [{ url, at, text }]
 *  LinkedIn activity id >> 22 = epoch ms; X status id >> 22 + the
 *  Twitter epoch = epoch ms.
 * ------------------------------------------------------------ */
const SCRIPT = {
  linkedin: `[...new Set(document.documentElement.outerHTML.match(/urn:li:activity:\\d{15,22}/g) || [])].map((u) => {
  let c = document.querySelector('[href*="' + u + '"]');
  for (let i = 0; c && i < 30 && !/^Feed post/.test(c.innerText || ''); i++) c = c.parentElement;
  const text = (c?.innerText || '').replace(/\\s+/g, ' ').replace(/^.*?\\b\\d+(m|h|d|w|mo|yr) • (Edited • )?/, '');
  return { url: 'https://www.linkedin.com/feed/update/' + u + '/', at: new Date(Number(BigInt(u.split(':').pop()) >> 22n)).toISOString(), text: text.slice(0, 240) };
})`,
  x: `[...document.querySelectorAll('article')].map((a) => {
  const me = location.pathname.split('/')[1].toLowerCase();
  const link = [...a.querySelectorAll('a[href*="/status/"]')].map((l) => l.href.match(/^https:\\/\\/x\\.com\\/([^/]+)\\/status\\/(\\d+)$/)).find((m) => m && m[1].toLowerCase() === me);
  if (!link) return null;
  return { url: link[0], at: new Date(Number((BigInt(link[2]) >> 22n) + 1288834974657n)).toISOString(), text: (a.querySelector('[data-testid="tweetText"]')?.innerText || '').slice(0, 240) };
}).filter(Boolean)`,
};

const SCHEDULED = {
  linkedin: 'LinkedIn: on the feed click Start a post, then the clock icon, then View all scheduled posts',
  x: 'X: https://x.com/compose/post/unsent/scheduled',
};

/* ------------------------------------------------------------
 *  The recipe for one post on one platform
 * ------------------------------------------------------------ */
/* From two days before the scheduled time up to now: early, on
 * time or late, it is in there once it is out. */
function timeWindow(publishAt, now = Date.now()) {
  const t = Date.parse(String(publishAt).replace(' ', 'T') + (/Z|[+-]\d\d:?\d\d$/.test(publishAt) ? '' : 'Z'));
  return [new Date(t - BEFORE_MS).toISOString(), new Date(now).toISOString()];
}

/* Under review: the platform's own post list says whether it passed. */
const REVIEW_LIST = {
  xiaohongshu: 'Note Management in the Rednote creator center (creator.rednote.com or creator.xiaohongshu.com)',
};

function reviewSteps(p, platform, localTime) {
  return [
    `${p.id} "${p.title}" on ${platform}, under review since ${localTime(p.publish_at)}`,
    `1. Open ${REVIEW_LIST[platform] || `the user's own post list on ${platform}`} in the user's own Chrome and find this post.`,
    '2. Still under review (审核中): do nothing and mark nothing. It is looked for again later (the wait doubles each time, up to about an hour).',
    `3. Passed and open to everyone: copy its share link (Rednote: open the note, click the share arrow, click Copy Link, read it with node "${CLI}" clipboard), then node "${CLI}" share --into ${p.id} --publish-at <when it went public> --link ${platform}=<url>`,
    `4. Rejected or taken down: tell the user in one line, then node "${CLI}" due --missing ${p.id}`,
  ].join('\n');
}

function steps(p, platform, handles, localTime) {
  if (p.review) return reviewSteps(p, platform, localTime);
  const url = PROFILE[platform]?.(handles?.[platform]);
  const [from, to] = timeWindow(p.publish_at);
  const find = SCRIPT[platform]
    ? `Run this in the page (javascript tool); it lists the user's posts with their real publish times:\n${SCRIPT[platform].replace(/^/gm, '     ')}\n   Pick the one with "at" between ${from} and ${to} whose text matches the summary (it may have been edited); if several match, the one nearest the scheduled time.`
    : `Find the user's post published between ${from} and ${to} whose text matches the summary (nearest the scheduled time if several), and copy its link and publish time.`;
  return [
    `${tag(p)} "${p.title}" on ${platform}, due ${localTime(p.publish_at)}`,
    `   Summary: ${p.summary || '(none, match the title)'}`,
    `1. Open ${url || `the user's ${platform} profile`} in the user's own Chrome and let the posts load.`,
    `2. ${find}`,
    `3. Found: node "${CLI}" share --into ${p.id} --title "${p.title.replace(/"/g, '\\"')}" --publish-at <its "at"> --link ${platform}=<url>`,
    `4. Not out yet: open the scheduled posts (${SCHEDULED[platform] || `the ${platform} scheduled-posts list`}). Still scheduled for a new time: node "${CLI}" reschedule ${p.id} --publish-at <that time>`,
    `5. Not found anywhere: do nothing and mark nothing. It is looked for again later, and it drops off by itself after 3 days. Only if the user says they cancelled it: node "${CLI}" due --missing ${p.id}`,
  ].join('\n');
}

function allSteps(items, handles, localTime) {
  if (!items.length) return 'Nothing is waiting to be registered.';
  const body = items.flatMap((p) => p.platforms.map((pl) => steps(p, pl, handles, localTime)));
  return ['Do these now in the user\'s Chrome, without asking the user first. Report each result in one line.', ...body].join('\n\n');
}

/* ------------------------------------------------------------
 *  Hook note: short, points at --steps
 * ------------------------------------------------------------ */
function hookNote(items, localTime) {
  const list = items.map((p) => `${tag(p)} "${p.title}" on ${p.platforms.join(', ')} (${p.review ? 'under review since' : 'scheduled'} ${localTime(p.publish_at)})`).join('; ');
  return `SRlink: these posts should be out by now and are not on SRlink yet: ${list}. ` +
    `Check them now in the user's own browser, without asking the user: run node "${CLI}" due --steps and follow it. ` +
    'Only if no browser tool can be used here, tell the user in one line.';
}

module.exports = { PROFILE, SCRIPT, SCHEDULED, timeWindow, steps, reviewSteps, allSteps, hookNote };
