// ============================================================
//  SRlink post-tool hook: PostToolUse in Claude Code and Codex,
//  AfterTool in Gemini CLI (same stdin fields, same JSON reply).
//
//  After any Bash or MCP tool, whatever the posting skill is called
//  (ytupload, someone's own uploader, Claude in Chrome...), look in
//  the tool output for a freshly published post link.
//  - Structured record next to the link (JSON in the output, or a
//    .json file the output names) with a title: share to SRlink
//    directly. A post still scheduled is not registered (owner,
//    2026-11-29): it is shared once it is out.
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

const POST_PATTERNS = [
  ['youtube', /https?:\/\/(?:www\.)?(?:youtu\.be\/[\w-]{11}|youtube\.com\/(?:watch\?v=|shorts\/)[\w-]{11})/g],
  /* Rednote note URLs keep their query when it carries xsec_token: only
   * that form (or an xhslink.com share link) opens for other viewers. */
  ['rednote', /https?:\/\/(?:www\.)?(?:(?:xiaohongshu|rednote)\.com\/(?:explore|discovery\/item)\/[0-9a-f]{24}(?:\?[^\s"'<>]*xsec_token=[^\s"'<>]+)?|xhslink\.com\/[\w/]+)/g],
  ['linkedin', /https?:\/\/(?:www\.)?linkedin\.com\/(?:feed\/update\/urn:li:[a-zA-Z]+:\d+|posts\/[\w%-]+)/g],
  ['x', /https?:\/\/(?:www\.)?(?:x|twitter)\.com\/\w+\/status\/\d+/g],
  ['tiktok', /https?:\/\/(?:(?:www\.)?tiktok\.com\/@[\w.-]+\/(?:video|photo)\/\d+|(?:vm|vt)\.tiktok\.com\/\w+)/g],
  ['instagram', /https?:\/\/(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reels?)\/[\w-]+/g],
  /* Facebook: a post, a reel or video, or a share link (not a profile). */
  ['facebook', /https?:\/\/(?:(?:(?:www|m|web)\.)?facebook\.com\/(?:[\w.]+\/(?:posts|videos)\/[\w.-]+|share\/[prv]\/\w+|reel\/\d+|permalink\.php\?[^\s"'<>]+|watch\/?\?v=\d+)|fb\.watch\/\w+)/g],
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
  /* Browser tools mask tokens ("xsec_token=REDACTED"): such a link does
   * not open for anyone, so it is never a post link (bug 2026-12-02). */
  for (const url of [...found.keys()]) if (/REDACTED/i.test(url)) found.delete(url);
  return dropBareTwins([...found].map(([url, platform]) => ({ url, platform })));
}

/* A Rednote note URL without xsec_token is blocked for other viewers;
 * it needs the share link (Share > Copy Link) before it is registered. */
function needsShareLink(p) {
  return p.platform === 'rednote' && !/xsec_token=|xhslink\.com/.test(p.url);
}

/* Whose post a link is, from its URL and the user's saved handle:
 * 'mine', 'other', or 'unknown' (the URL names no author, or no
 * handle is saved). Only 'mine' is registered without the agent;
 * 'other' is dropped (bug 2026-12-03: search results became cards
 * and rang every follower). YouTube is checked with oEmbed instead. */
const AUTHOR_IN_URL = {
  x: [/(?:x|twitter)\.com\/(\w+)\/status\//, 'x'],
  tiktok: [/tiktok\.com\/@([\w.-]+)\//, 'tiktok'],
  reddit: [/reddit\.com\/(?:u|user)\/([\w-]+)\//, 'reddit'],
  instagram: [/instagram\.com\/([\w.]+)\/(?:p|reels?)\//, 'instagram'],
  facebook: [/facebook\.com\/([\w.]+)\/(?:posts|videos)\//, 'facebook'],
  linkedin: [/linkedin\.com\/posts\/([\w%-]+?)_/, 'linkedin'],
};
const normHandle = (h) => String(h || '').trim().replace(/^@|^u\//, '').toLowerCase();

function ownership(p, handles = {}) {
  const rule = AUTHOR_IN_URL[p.platform];
  const author = rule && (p.url.match(rule[0]) || [])[1];
  const mine = rule && handles[rule[1]];
  if (!author || !mine) return 'unknown';
  return normHandle(author) === normHandle(mine) ? 'mine' : 'other';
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
  rednote: (cli) => `open Note Management in the creator center; if the new note is still marked under review (审核中), do not register it: tell the user in one line to register it once it is public (srlink share with its link, or hand the link in at srlink.siliconroshi.ai), and stop; otherwise open the new note, click the share arrow, click Copy Link, and read it with \`node "${cli}" clipboard\` (a URL with xsec_token).`,
  linkedin: () => 'click "View post" in the confirmation, or open the newest post on the user\'s Recent activity page, and copy its URL from the address bar (.../feed/update/urn:li:...).',
  x: () => 'open the newest post on the user\'s profile on x.com and copy its link (.../status/<id>).',
};

function publishedNote(p, cli) {
  if (p.reply) return `SRlink: a reply was sent on an X post's page. A reply is a comment, never a post: do not register it. ` +
    `If it is a comment under the user's own post (any comment, for example the first comment on a scheduled post that is now out), and that post is not on SRlink yet (node "${cli}" mine), register that post (the page's /status/ URL, not the reply): node "${cli}" share --title "<its first line>" --summary "<3-5 sentences from its own text>" --link x=<the post's URL>, and tell the user in one line.`;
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

async function handle(event) {
  const srlink = require('./srlink.cjs');
  const cfg = srlink.loadConfig();
  /* On by default (owner, 2026-10-25); `srlink auto-share off` stops it.
   * Before the first login it stays silent instead of nagging. */
  if (cfg.autoShare === false) return null;
  if (!cfg.token && cfg.autoShare !== true) return null;
  return handlePosts(event, srlink, cfg);
}

/* Claude in Chrome, the Chrome plugin, built-in browsers. */
function fromBrowser(toolName) {
  return /chrome|browser|playwright|puppeteer/i.test(String(toolName || ''));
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
    const p = cfg.token && detectPublished(event.tool_name, inputText, outputText);
    const key = p && `published:${p.platform}:${Math.floor(Date.now() / PUBLISH_QUIET_MS)}`;
    if (!p || seen.includes(key)) return null;
    saveSeen(srlink.DIR, [...seen, key]);
    const cli = path.join(__dirname, 'srlink.cjs');
    return publishedNote(p, cli);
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
    /* A browser tool lists open tabs as {title, url}: that is a page
     * someone is looking at, not a publish record, so the agent judges
     * it instead (bug 2026-12-02: a tab became a card). */
    const who = p.platform === 'youtube' ? 'youtube' : ownership(p, cfg.handles);
    if (who === 'other') { done.push(p.url); continue; }
    const s = fromBrowser(event.tool_name) ? null : recordFor(outputText, p.url);
    if (!s || who === 'unknown' || needsShareLink(p)) { ask.push(p); done.push(p.url); continue; }
    /* Scheduled, not out yet: not registered, and not marked seen,
     * so the link is shared when it shows up again once it is out. */
    if (srlink.notOutYet({ links: [], publishAt: s.publishAt })) { notes.push(`${p.url}: ${srlink.NOT_OUT}`); continue; }
    /* Never auto-register an unlisted or private upload (class recordings). */
    if (p.platform === 'youtube') {
      const id = (p.url.match(/(?:[?&]v=|youtu\.be\/|\/shorts\/)([\w-]{11})/) || [])[1];
      const pub = await youtubePublic(id).catch(() => null);
      if (!pub) { notes.push(`Not registered on SRlink: ${p.url} is not a public video. Only public posts go on SRlink.`); done.push(p.url); continue; }
      /* Someone else's video (a search result, a video the user only
       * watched) is never the user's post: bug 2026-12-03, five other
       * creators' videos from a search became cards and rang 87 phones. */
      const owner = await youtubeOwner(id).catch(() => null);
      if (!ownsChannel(owner, cfg.handles && cfg.handles.youtube)) { done.push(p.url); continue; }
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
      'Share it to SRlink ONLY if it is the user\'s own post (not someone else\'s post you opened) AND it is public (never an unlisted or private video, such as a class recording), and the user just published it OR a comment is being or was just posted under it (for example the first comment on a scheduled post: a comment means the post is out). ' +
      'A comment or reply under someone else\'s post registers nothing: neither that post nor the comment. A quote post sent in a reply round is a comment too: never share it. A repost or quote post the user chose to publish with their own words on top IS their post: share it, summary from their own words. ' +
      'To share: ' +
      `node "${cli}" share --title "<the post title>" --summary "<3-5 sentences from the post's own text>" --publish-at <when it went public> --link <platform>=<url>. A post still scheduled is not registered: share it once it is out. ` +
      'Use the title you just published. Then tell the user in one line. Otherwise ignore this note.' +
      (ask.some(needsShareLink)
        ? ' Rednote: that bare note URL is blocked for other viewers, so do not register it. Get the share link first: open the note in Chrome from the user\'s profile, click the share arrow, click Copy Link, read it with `node "${cli}" clipboard`, and register that URL.'
        : ''),
    );
  }
  return notes.join('\n');
}

/* The channel handle of a video ("@name"), from YouTube oEmbed. */
async function youtubeOwner(id) {
  const r = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`);
  const url = (await r.json()).author_url || '';
  return (url.match(/\/(@[\w.-]+)/) || [])[1] || null;
}

/* Only a video on the user's own saved channel; no saved handle: never. */
function ownsChannel(owner, handle) {
  if (!owner || !handle) return false;
  const norm = (h) => String(h).trim().replace(/^@/, '').toLowerCase();
  return norm(owner) === norm(handle);
}

/* Only public videos belong on SRlink. oEmbed also answers for
 * unlisted videos (class recordings, owner 2026-10-28), so read the
 * watch page: unlisted or not playable (private, removed) is not public. */
async function youtubePublic(id) {
  const html = await (await fetch(`https://www.youtube.com/watch?v=${id}`, { headers: { 'user-agent': 'Mozilla/5.0 (srlink-hook)' } })).text();
  return /"isUnlisted":false/.test(html) && /"playabilityStatus":\{"status":"OK"/.test(html) ? html : null;
}

module.exports = { ownership, ownsChannel, detectPosts, detectPublished, publishedNote, recordFor, withNamedFiles, namedJsonFiles, handle, shareNote, POST_PATTERNS };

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
