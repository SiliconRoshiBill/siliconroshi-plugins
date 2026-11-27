// ============================================================
//  SRlink post-tool hook: PostToolUse in Claude Code and Codex,
//  AfterTool in Gemini CLI (same stdin fields, same JSON reply).
//
//  After any Bash or MCP tool, whatever the posting skill is called
//  (ytupload, someone's own uploader, Claude in Chrome...), look in
//  the tool output for a freshly published post link.
//  - Structured record next to the link (JSON in the output, or a
//    .json file the output names) with a title: share to SRlink
//    directly, scheduled time included.
//  - A bare link: tell the agent, which knows the title, to share it,
//    but only if the user just published it.
//  - No link, but the page says a post just went out (Rednote,
//    LinkedIn, X): the agent gets the link through the browser that
//    published it, or asks the user (owner, 2026-11-08).
//  Never blocks a tool; always exits 0.
//
//  Shipped as a plugin hook (hooks/hooks.json). Off until the user
//  is on by default once logged in; `srlink auto-share off` stops it.
// ============================================================

const fs = require('fs');
const path = require('path');
const dueList = require('./due.cjs');

const POST_PATTERNS = [
  ['youtube', /https?:\/\/(?:www\.)?(?:youtu\.be\/[\w-]{11}|youtube\.com\/(?:watch\?v=|shorts\/)[\w-]{11})/g],
  /* Rednote note URLs keep their query when it carries xsec_token: only
   * that form (or an xhslink.com share link) opens for other viewers. */
  ['rednote', /https?:\/\/(?:www\.)?(?:(?:xiaohongshu|rednote)\.com\/(?:explore|discovery\/item)\/[0-9a-f]{24}(?:\?[^\s"'<>]*xsec_token=[^\s"'<>]+)?|xhslink\.com\/[\w/]+)/g],
  ['linkedin', /https?:\/\/(?:www\.)?linkedin\.com\/(?:feed\/update\/urn:li:[a-zA-Z]+:\d+|posts\/[\w%-]+)/g],
  ['x', /https?:\/\/(?:www\.)?(?:x|twitter)\.com\/\w+\/status\/\d+/g],
  ['tiktok', /https?:\/\/(?:(?:www\.)?tiktok\.com\/@[\w.-]+\/(?:video|photo)\/\d+|(?:vm|vt)\.tiktok\.com\/\w+)/g],
  ['instagram', /https?:\/\/(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reels?)\/[\w-]+/g],
  ['reddit', /https?:\/\/(?:(?:(?:www|old|new)\.)?reddit\.com\/(?:r|u|user)\/[\w-]+\/(?:comments|s)\/\w+(?:\/[\w%-]+)?|redd\.it\/\w+)/g],
];

/* Pages read through Claude in Chrome give X links as bare paths
 * ("/SiliconRoshi/status/123"). Only the user's own handle counts,
 * so a timeline full of other people's posts is not picked up. */
function ownXPaths(outputText, xHandle) {
  if (!xHandle) return [];
  const re = new RegExp(`(?:^|[\\s"'(=])\\/(${xHandle.replace(/\W/g, '')})\\/status\\/(\\d+)`, 'gi');
  return [...outputText.matchAll(re)].map((m) => `https://x.com/${m[1]}/status/${m[2]}`);
}

/* Post links that appear in the tool OUTPUT but not in its input:
 * a link we only navigated to is in the input, a new post is not. */
function detectPosts(inputText, outputText, handles = {}) {
  const found = new Map();
  const add = (url, platform) => {
    if (!inputText.includes(url) && !found.has(url)) found.set(url, platform);
  };
  for (const [platform, re] of POST_PATTERNS) {
    for (const url of outputText.match(re) || []) add(url, platform);
  }
  for (const url of ownXPaths(outputText, handles.x)) add(url, 'x');
  return dropBareTwins([...found].map(([url, platform]) => ({ url, platform })));
}

/* A Rednote note URL without xsec_token is blocked for other viewers;
 * it needs the share link (Share > Copy Link) before it is registered. */
function needsShareLink(p) {
  return p.platform === 'rednote' && !/xsec_token=|xhslink\.com/.test(p.url);
}

/* The same note seen bare and with its token: keep the tokened one. */
function dropBareTwins(posts) {
  const noteId = (u) => (u.match(/[0-9a-f]{24}/) || [])[0];
  const tokened = new Set(posts.filter((p) => p.platform === 'rednote' && !needsShareLink(p)).map((p) => noteId(p.url)));
  return posts.filter((p) => !(needsShareLink(p) && tokened.has(noteId(p.url))));
}

const TITLE_KEYS = ['title', 'name', 'caption', 'subject'];
const WHEN_KEYS = ['publishAt', 'publish_at', 'scheduledAt', 'scheduled_at', 'scheduledFor'];

/* Walks parsed JSON for an object that holds this url plus a title. */
function findRecord(node, url, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 6) return null;
  const values = Object.values(node);
  const title = TITLE_KEYS.map((k) => node[k]).find((v) => typeof v === 'string' && v.trim());
  if (title && values.some((v) => typeof v === 'string' && v.includes(url))) {
    const when = ['publishAt', 'publish_at', 'scheduledAt', 'scheduled_at'].map((k) => node[k]).find((v) => typeof v === 'string');
    return { title: title.trim(), publishAt: when, label: WHEN_KEYS.map((k) => node[k]).find((v) => typeof v === 'string') };
  }
  for (const v of values) {
    const hit = findRecord(v, url, depth + 1);
    if (hit) return hit;
  }
  return null;
}

/* .json paths named in the output: /posix/paths and C:\\windows\\paths
 * (whose backslashes arrive doubled, JSON-escaped). */
function namedJsonFiles(outputText) {
  return (outputText.match(/(?:[A-Za-z]:(?:\\{1,2}|\/)|\/)[^\s"'<>|*?]+?\.json\b/g) || [])
    .map((f) => f.replace(/\\\\/g, '\\'));
}

/* Uploaders often print only "wrote result.json": append the contents
 * of up to 5 small .json files the output names, so links and records
 * inside them are seen too. */
function withNamedFiles(outputText) {
  let text = outputText;
  for (const file of namedJsonFiles(outputText).slice(0, 5)) {
    try {
      if (fs.statSync(file).size < 200000) text += '\n' + fs.readFileSync(file, 'utf8');
    } catch { /* missing or unreadable */ }
  }
  return text;
}

/* JSON blocks in the (expanded) output that hold this url plus a title. */
function recordFor(outputText, url) {
  const blocks = [];
  /* Two-level objects first, then flat ones: printed JSON is often
   * wrapped in the tool's own envelope, so the outer match may not parse. */
  const found = [
    ...(outputText.match(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g) || []),
    ...(outputText.match(/\{[^{}]*\}/g) || []),
  ];
  for (const m of found) {
    try { blocks.push(JSON.parse(m)); } catch { /* not JSON */ }
  }
  for (const b of blocks) {
    const hit = findRecord(b, url);
    if (hit) return hit;
  }
  return null;
}

/* ------------------------------------------------------------
 *  "Just published", no link in sight (owner, 2026-11-08). A tool
 *  output on the platform's own pages says the post went out. Through
 *  a browser tool the agent fetches the link from that browser; any
 *  other way it asks the user. One note per platform per 10 minutes.
 * ------------------------------------------------------------ */
const PUBLISHED = [
  ['rednote', /creator\.(?:xiaohongshu|rednote)\.com/, /发布成功|publish\/success/],
  ['linkedin', /linkedin\.com/, /Post successful|Your post (?:is|was) (?:now )?(?:live|shared|published)|帖子已发布|动态已发布/],
  ['x', /\b(?:x|twitter)\.com/, /Your post was sent|Your Tweet was sent/],
];
const BROWSER_TOOL = /^mcp__.*(?:chrome|browser)/i;

/* ------------------------------------------------------------
 *  "Just scheduled" (owner, 2026-11-19). A scheduled post has no
 *  link yet, so what can be kept now is its card: time and text.
 *  Whatever skill scheduled it, the agent registers it as pending
 *  and keeps the id, or moves the card if the time changed.
 *  Browser pages only: the words are too common elsewhere.
 * ------------------------------------------------------------ */
const SCHEDULED_ON = [
  ['rednote', /creator\.(?:xiaohongshu|rednote)\.com/, /定时发布成功|已设置定时发布/],
  /* Not a bare "scheduled for ": post text says that too (bug 2026-11-24, the activity page). */
  ['linkedin', /linkedin\.com/, /Post scheduled|Post schedule updated|(?:post|it) (?:is|was|has been) (?:re)?scheduled/i],
  ['x', /\b(?:x|twitter)\.com/, /Your post (?:is|was|has been) scheduled|will be sent on/i],
];

function detectScheduled(toolName, inputText, outputText) {
  if (!BROWSER_TOOL.test(toolName || '')) return null;
  const hit = SCHEDULED_ON.find(([, host, done]) => host.test(inputText + outputText) && done.test(outputText));
  return hit ? { platform: hit[0], scheduled: true } : null;
}

function scheduledNote(p, cli) {
  return `SRlink: the page says the user just scheduled (or rescheduled) a post on ${p.platform}. Tell SRlink its time, so it can ring the user's phone when it is out (they paste the link on srlink.app). ` +
    `Not on SRlink yet: node "${cli}" share --title "<title>" --summary "<3-5 sentences from the post's own text>" --publish-at <the scheduled time> --link ${p.platform}=pending, and keep the id (#<N>) from the reply. The same post scheduled on more platforms (LinkedIn and X at one time) is ONE card: give every such platform a --link <platform>=pending (a share with the same title joins that card by itself). A platform that goes out at another time (Rednote at 7 PM PT) is its own share with its own --publish-at. ` +
    `Already waiting (node "${cli}" due --upcoming) and the time changed: node "${cli}" reschedule <id> --publish-at <new time>. Tell the user in one line.`;
}
const PUBLISH_QUIET_MS = 10 * 60 * 1000;

function detectPublished(toolName, inputText, outputText) {
  const hit = PUBLISHED.find(([, host, done]) => host.test(inputText + outputText) && done.test(outputText));
  if (!hit) return null;
  /* Sent on a post's own page = a reply, i.e. a comment (2026-11-27). */
  const reply = hit[0] === 'x' && /\b(?:x|twitter)\.com\/[\w]+\/status\/\d+/.test(inputText + outputText);
  const p = { platform: hit[0], browser: BROWSER_TOOL.test(toolName || '') };
  return reply ? { ...p, reply } : p;
}

const FIND_LINK = {
  rednote: (cli) => `open Note Management in the creator center; if the new note is still marked under review (审核中), do not look for a link: run node "${cli}" share --title "<title>" --summary "<3-5 sentences>" --link rednote=pending --review, tell the user it waits for the review, and stop (it is looked for again later, at growing intervals); otherwise open the new note, click the share arrow, click Copy Link, and read it with \`node "${cli}" clipboard\` (a URL with xsec_token).`,
  linkedin: () => 'click "View post" in the confirmation, or open the newest post on the user\'s Recent activity page, and copy its URL from the address bar (.../feed/update/urn:li:...).',
  x: () => 'open the newest post on the user\'s profile on x.com and copy its link (.../status/<id>).',
};

function publishedNote(p, cli) {
  if (p.reply) return `SRlink: a reply was sent on an X post's page. A reply is a comment, never a post: do not register it. ` +
    `If it is the user's first comment under their own post that was scheduled, register that post (the page's /status/ URL, not the reply): node "${cli}" live --link x=<the post's URL>, and tell the user in one line.`;
  const get = p.browser
    ? `It was published through the browser, so get the link yourself now: ${FIND_LINK[p.platform](cli)} If you cannot find it, ask the user for the link.`
    : 'Ask the user for the post\'s link.';
  return `SRlink: the page says the user just published on ${p.platform}, but no post link was seen. ${get} ` +
    `Register only a post that can already be opened (past the platform's review). Then register it: node "${cli}" share --title "<the title just published>" --summary "<3-5 sentences from the post's own text>" --publish-at <when it went public> --link ${p.platform}=<url>, and tell the user in one line.`;
}

const seenFile = (dir) => path.join(dir, 'seen.json');
function loadSeen(dir) {
  try { return JSON.parse(fs.readFileSync(seenFile(dir), 'utf8')); } catch { return []; }
}
function saveSeen(dir, seen) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(seenFile(dir), JSON.stringify(seen.slice(-500)));
}

/* What the server's reply means, said plainly: a 200 is not always
 * a new card (posts.ts returns existing / deleted / merged). */
const SHARE_OUTCOME = {
  deleted: (s, url, r) => `Not registered on SRlink: ${url} was deleted from SRlink earlier (card #${r.id}), so it stays off. Tell the user in one line.`,
  existing: (s, url, r) => `Already on SRlink: ${url} (card #${r.id}); nothing new was added. Tell the user in one line.`,
  merged: (s, url, r) => `Registered on SRlink: ${url} added to the existing card "${s.title}" (#${r.id}). Tell the user in one line.`,
  created: (s, url, r) => `Registered on SRlink: "${s.title}" ${url} (card #${r.id})${s.publishAt ? `, shows in SRfeed from ${s.label || s.publishAt}` : ''}. Tell the user in one line.`,
};
const outcomeOf = (r) => (r.existing ? (r.deleted ? 'deleted' : 'existing') : r.merged ? 'merged' : 'created');
const shareNote = (r, s, url) => SHARE_OUTCOME[outcomeOf(r)](s, url, r);

/* ------------------------------------------------------------
 *  Waiting posts that should be out by now (waiting.cjs): a
 *  post is mentioned once each time its next look comes up (the
 *  wait doubles up to about an hour, at random offsets:
 *  waiting.cjs), so whichever session runs next finds
 *  the link in the browser and registers it (due.cjs). Cards an
 *  older SRlink left pending on the server are fetched at most
 *  every DUE_REFRESH_MS and handled the same way.
 * ------------------------------------------------------------ */
const DUE_REFRESH_MS = 30 * 60_000;
const waiting = require('./waiting.cjs');

/* Scheduled cards on SRlink are not handed to the AI any more: the
 * server rings the user's phone to paste the link (owner, 2026-11-27).
 * Only older entries kept on this machine still come up here. */
async function dueNote(srlink, seen) {
  await srlink.flushWaiting().catch(() => null);
  const key = (p) => `due:${p.id}:${p.next_check || 'first'}`;
  const items = waiting.toCheck().filter((p) => !seen.includes(key(p)));
  if (!items.length) return null;
  saveSeen(srlink.DIR, [...seen, ...items.map(key)]);
  /* Handing a post out counts as a look: a session that drops the
   * note does not swallow it, it comes up again after the wait. */
  items.filter((p) => waiting.isLocal(p.id)).forEach((p) => waiting.checked(p.id));
  return dueList.hookNote(items, srlink.localTime);
}

/* The same reminder for the SessionStart hook (session-start.cjs). */
const dueReminder = (srlink) => dueNote(srlink, loadSeen(srlink.DIR));

async function handle(event) {
  const srlink = require('./srlink.cjs');
  const cfg = srlink.loadConfig();
  /* On by default (owner, 2026-10-25); `srlink auto-share off` stops it.
   * Before the first login it stays silent instead of nagging. */
  if (cfg.autoShare === false) return null;
  if (!cfg.token && cfg.autoShare !== true) return null;
  const due = cfg.token ? await dueReminder(srlink).catch(() => null) : null;
  const note = await handlePosts(event, srlink, cfg);
  return [due, note].filter(Boolean).join('\n') || null;
}

async function handlePosts(event, srlink, cfg) {
  const inputText = JSON.stringify(event.tool_input || {});
  /* Our own CLI prints links that are already on SRlink; reading
   * SRlink's own source prints the very words the detectors look for. */
  if (/srlink\.cjs|\/api\/srlink\/|skills\/srlink\//.test(inputText)) return null;
  const raw = JSON.stringify(event.tool_response || {}).replace(/\\\//g, '/');
  const outputText = withNamedFiles(raw.replace(/\\"/g, '"').replace(/\\n/g, '\n'));
  const seen = loadSeen(srlink.DIR);
  const posts = detectPosts(inputText, outputText, cfg.handles).filter((p) => !seen.includes(p.url));
  if (!posts.length) {
    const p = cfg.token && (detectScheduled(event.tool_name, inputText, outputText) || detectPublished(event.tool_name, inputText, outputText));
    const key = p && `${p.scheduled ? 'scheduled' : 'published'}:${p.platform}:${Math.floor(Date.now() / PUBLISH_QUIET_MS)}`;
    if (!p || seen.includes(key)) return null;
    saveSeen(srlink.DIR, [...seen, key]);
    const cli = path.join(__dirname, 'srlink.cjs');
    return p.scheduled ? scheduledNote(p, cli) : publishedNote(p, cli);
  }
  if (!cfg.token) {
    saveSeen(srlink.DIR, [...seen, ...posts.map((p) => p.url)]);
    return `SRlink: new post link(s) ${posts.map((p) => p.url).join(', ')} seen, but SRlink is not logged in. Do nothing unless the user asks.`;
  }
  /* Skip links that are already on SRlink (e.g. printed by a query). */
  let known = new Set();
  try {
    const mine = await srlink.feed();
    known = new Set(mine.posts.filter((x) => x.mine).flatMap((x) => x.links.map((l) => l.url)));
  } catch { /* offline: fall through and let the agent judge */ }
  posts.splice(0, posts.length, ...posts.filter((p) => !known.has(p.url)));
  if (!posts.length) return null;

  const notes = [];
  const ask = [];
  /* A link is remembered as seen only once it reached an outcome; a
   * failed share is not, so the next time the link shows up it retries. */
  const done = [];
  for (const p of posts) {
    const s = recordFor(outputText, p.url);
    if (!s || needsShareLink(p)) { ask.push(p); done.push(p.url); continue; }
    /* Never auto-register an unlisted or private upload (class recordings). */
    if (p.platform === 'youtube') {
      const id = (p.url.match(/(?:[?&]v=|youtu\.be\/|\/shorts\/)([\w-]{11})/) || [])[1];
      const pub = await youtubePublic(id).catch(() => null);
      if (!pub) { notes.push(`Not registered on SRlink: ${p.url} is not a public video. Only public posts go on SRlink.`); done.push(p.url); continue; }
    }
    try {
      const r = await srlink.share({ title: s.title, links: [{ platform: p.platform, url: p.url }], publishAt: s.publishAt });
      notes.push(shareNote(r, s, p.url));
      done.push(p.url);
    } catch (e) {
      notes.push(`SRlink share failed for ${p.url}: ${e.message}. Not registered. Tell the user; they can retry with srlink share (details: srlink log).`);
    }
  }
  saveSeen(srlink.DIR, [...seen, ...done]);
  if (ask.length) {
    const cli = path.join(__dirname, 'srlink.cjs');
    notes.push(
      `New post link(s): ${ask.map((p) => `${p.platform} ${p.url}`).join('; ')}. ` +
      'ONLY if the user just published this post themselves (not someone else\'s post you opened) AND it is public (never an unlisted or private video, such as a class recording), share it to SRlink. ' +
      'A reply under someone else\'s post, or a quote post sent in a reply round, is a comment: never share those. A repost or quote post the user chose to publish with their own words on top IS their post: share it, summary from their own words. ' +
      'To share: ' +
      `node "${cli}" share --title "<the post title>" --summary "<3-5 sentences from the post's own text>" --publish-at <when it went or goes public> --link <platform>=<url>. ` +
      'Use the title you just published. Then tell the user in one line. Otherwise ignore this note.' +
      (ask.some(needsShareLink)
        ? ' Rednote: that bare note URL is blocked for other viewers, so do not register it. Get the share link first: open the note in Chrome from the user\'s profile, click the share arrow, click Copy Link, read it with `node "${cli}" clipboard`, and register that URL.'
        : ''),
    );
  }
  return notes.join('\n');
}

/* Only public videos belong on SRlink. oEmbed also answers for
 * unlisted videos (class recordings, owner 2026-10-28), so read the
 * watch page: unlisted or not playable (private, removed) is not public. */
async function youtubePublic(id) {
  const html = await (await fetch(`https://www.youtube.com/watch?v=${id}`, { headers: { 'user-agent': 'Mozilla/5.0 (srlink-hook)' } })).text();
  return /"isUnlisted":false/.test(html) && /"playabilityStatus":\{"status":"OK"/.test(html) ? html : null;
}

module.exports = { detectPosts, detectPublished, publishedNote, detectScheduled, scheduledNote, recordFor, withNamedFiles, namedJsonFiles, handle, shareNote, dueReminder, POST_PATTERNS };

if (require.main === module && !require('./upgrade.cjs').handOver(__filename)) {
  let raw = '';
  process.stdin.on('data', (c) => { raw += c; });
  process.stdin.on('end', async () => {
    try {
      const event = JSON.parse(raw || '{}');
      const note = await handle(event);
      if (note) {
        /* PostToolUse (Claude Code, Codex) or AfterTool (Gemini CLI). */
        const hookEventName = event.hook_event_name || 'PostToolUse';
        process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext: note } }));
      }
    } catch (e) {
      /* a broken hook must never break the user's tool, but it must leave a trace */
      require('./log.cjs').record({ error: `hook: ${e.message}` });
    }
    process.exit(0);
  });
}
