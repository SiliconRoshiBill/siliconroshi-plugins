// ============================================================
//  srlink — SRlink from any AI with skills (Claude Code, Codex,
//  Gemini CLI, Antigravity, Cursor, Copilot, WorkBuddy, Grok ...).
//
//  Login works like `wrangler login`: the terminal shows a code
//  and a link; you approve in the browser; a token is saved to
//  ~/.srlink/config.json (mode 600). Nothing posts to any social
//  platform from here: comments are written and posted by you.
//
//  Usage:
//    node srlink.cjs login [--url https://test-site] [--lang en] [--name "Bill's MacBook"]
//    node srlink.cjs logout | status
//    node srlink.cjs share --title T [--summary S] [--publish-at WHEN] --link rednote=URL [--link youtube=URL ...]
//      Published posts only (owner, 2026-11-29): a post not out yet
//      (--link P=pending or a future --publish-at) is not registered;
//      share it once it is public. `--into <id>` adds links to a card of mine.
//      --publish-at: ISO with an offset/Z is sent as-is; a bare
//      "2026-11-01T19:00:00" (no offset) is read in YOUR OWN local
//      timezone and converted to an absolute UTC instant before it
//      is sent, so the server never re-interprets it as UTC.
//    node srlink.cjs auto-share on|off            plugin hook registers my new posts (default on)
//    node srlink.cjs feed
//    node srlink.cjs mine                        my posts of the last 10 days (to monitor)
//    node srlink.cjs handles [--rednote NAME --youtube @NAME --linkedin NAME --x NAME --tiktok @NAME --instagram NAME --facebook NAME --reddit u/NAME]
//    node srlink.cjs observed --url URL --platform P [--comment "HANDLE[@ISO] :: TEXT" ...]
//    node srlink.cjs mark <postId> commented|skipped [--off] [--text "the comment"]
//    node srlink.cjs broadcast <words ...> [--to EMAIL] [--send]   say one line to my followers
//                                                (--to: a test to that one follower); without
//                                                --send only shows who would get it
//    node srlink.cjs sync                        sync everything now; lists what is left for the browser
//    node srlink.cjs schedule on [H]|off|status  ...and every H hours (1-24) here
//                                                my posts found in my Claude sessions
//    node srlink.cjs match                       fill readers' missing handles from their comments
//    node srlink.cjs found <postId> <personId> <platform> <handle>   (old name: claim)
//    node srlink.cjs project [brief|skill|note|inbox|tasks|propose|decide|submit|review|get ...]   team projects on SRdesk (project.cjs)
//    node srlink.cjs log [N]                     last N server requests (~/.srlink/logs)
//    node srlink.cjs sentinel [stats | scan [--days 30] | known ...]  what the privacy sentinel caught (sentinel-srlink.cjs)
//    --sentinel-ok <rule> --why false-positive|test-data|send-once   (any command) send although the sentinel would block <rule>
//    node srlink.cjs web [install|uninstall|status]   the whole log in a browser (port 12108, this computer only)
//    node srlink.cjs clipboard                   print the clipboard (macOS, Windows, Linux)
//    node srlink.cjs setup | update              install the skill in every AI here (install.cjs)
//    node srlink.cjs upgrade                     install the newest SRlink plugin now (upgrade.cjs)
//    node srlink.cjs auto-upgrade on|off         daily check installs new versions (default on)
//    node srlink.cjs skill [link <folder> | remove [--dry-run]]
//
//  Server: the one you logged in to (login --url ...), else SRLINK_URL,
//  else https://www.siliconroshi.ai. Log in again to switch.
// ============================================================

const fs = require('fs');
const os = require('os');
const path = require('path');
const log = require('./log.cjs');
const sentinel = require('./sentinel-srlink.cjs');
const agentName = log.agentName;
const { openUrl, clipboard } = require('./platform.cjs');

const DIR = process.env.SRLINK_HOME || path.join(os.homedir(), '.srlink');
const CONFIG = path.join(DIR, 'config.json');
const PRODUCTION = 'https://www.siliconroshi.ai';
const trimUrl = (u) => String(u).replace(/\/$/, '');

const PLATFORM_ALIASES = {
  rednote: 'xiaohongshu', xhs: 'xiaohongshu', xiaohongshu: 'xiaohongshu',
  youtube: 'youtube', yt: 'youtube', linkedin: 'linkedin', x: 'x', twitter: 'x',
  tiktok: 'tiktok', tt: 'tiktok', instagram: 'instagram', ig: 'instagram', insta: 'instagram', facebook: 'facebook', fb: 'facebook', reddit: 'reddit',
};
const platformKey = (p) => PLATFORM_ALIASES[String(p || '').toLowerCase()] || 'other';

const HAS_OFFSET = /[Zz]|[+-]\d{2}:?\d{2}$/;

/* A stored SQLite timestamp has no offset ('YYYY-MM-DD HH:MM:SS')
 * and is always UTC; normalize it to something every Date parses
 * as that same instant, regardless of this machine's timezone. */
function toISO(s) {
  if (!s) return s;
  return HAS_OFFSET.test(s) ? s : `${s.includes('T') ? s : s.replace(' ', 'T')}Z`;
}

/* What the user reads: their own machine's timezone, never UTC
 * (see SKILL.md). `timeZoneName: 'short'` prints EST/PST/... so a
 * time is never ambiguous. */
function localTime(s) {
  const d = new Date(toISO(s));
  if (isNaN(+d)) return s;
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  }).format(d);
}

/* A bare "YYYY-MM-DDTHH:mm:ss" (no offset) is, by spec, parsed as
 * local time by Date() -- i.e. THIS machine's local time, which is
 * the caller's own. Convert it to an absolute UTC instant before it
 * crosses the wire: the server has no notion of the caller's zone
 * and would otherwise read the same bare string as UTC. Anything
 * that already carries an offset/Z is left untouched. */
function toAbsoluteISO(raw) {
  if (!raw) return raw;
  if (HAS_OFFSET.test(raw)) return raw;
  const d = new Date(raw);
  return isNaN(+d) ? raw : d.toISOString();
}

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
  } catch {
    return {};
  }
}

function saveConfig(cfg) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2), { mode: 0o600 });
}

/* Where requests go: the saved login wins, so the hook (which runs with
 * no extra env) follows whatever server you logged in to. */
function serverUrl() {
  return trimUrl(loadConfig().base || process.env.SRLINK_URL || PRODUCTION);
}

/* Plugin version, from whichever manifest ships next to this skill. */
const VERSION = (() => {
  for (const m of ['../../../.claude-plugin/plugin.json', '../../../gemini-extension.json']) {
    try { return require(path.join(__dirname, m)).version; } catch { /* not this layout */ }
  }
  return 'dev';
})();

/* The sentinel (sentinel-srlink.cjs) reads what is about to leave: the
 * destination, the URL and `scan` (the body, or a text file's bytes).
 * A block stops the request here; its log line says so and nothing is
 * sent. Returns what the log line adds: { sentinel, relevance }. */
function screen(entry, base, route, scan) {
  const { hits, relevance, dest } = sentinel.inspect(base, route, scan);
  const meta = { rid: entry.rid, method: entry.method, dest, path: sentinel.scrub(route.split('?')[0]) };
  try {
    const seen = sentinel.guard(hits, meta);
    return { ...(seen.length ? { sentinel: seen } : {}), ...(relevance ? { relevance } : {}) };
  } catch (e) {
    log.record({ ...entry, sentinel: e.hits, ...(relevance ? { relevance } : {}), error: 'blocked by SRlink sentinel' });
    throw e;
  }
}

/* The ONE door to the server: every request is checked by the sentinel,
 * logged (log.cjs, private values masked) and carries a request id +
 * user-agent the server's logs can be searched by. `read` turns the
 * reply into data; `payload` is what goes on the wire. */
async function send(method, route, token, base, { type, payload, sent, read, scan = sent }) {
  const rid = require('crypto').randomUUID().slice(0, 8);
  const c = sentinel.ctx();
  const entry = { rid, method, url: sentinel.scrub(base + route, c), sent: sentinel.scrub(sent, c) };
  Object.assign(entry, screen(entry, base, route, scan));
  const headers = {
    'content-type': type,
    'user-agent': `srlink/${VERSION} (${process.platform}; ${agentName()})`,
    'x-srlink-request-id': rid,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  const started = Date.now();
  try {
    const res = await fetch(base + route, { method, headers, body: payload });
    const data = await read(res);
    log.record({ ...entry, status: res.status, ms: Date.now() - started, got: Buffer.isBuffer(data) ? { bytes: data.length } : sentinel.scrub(data, c) });
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    log.record({ ...entry, ms: Date.now() - started, error: e.cause?.code || e.message });
    throw e;
  }
}

const readJson = (res) => res.json().catch(() => ({}));

function api(method, route, body, token, base = serverUrl()) {
  return send(method, route, token, base, { type: 'application/json', payload: body ? JSON.stringify(body) : undefined, sent: body, read: readJson });
}

/* Raw bytes: a file PUT up (file = { bytes, type }) or GET down. A
 * JSON reply (a result or an error) is parsed; anything else comes
 * back as a Buffer. The log keeps only the sizes; the sentinel reads
 * a text file whole and a binary not at all (its name is in the URL). */
function apiBytes(method, route, file, token, base = serverUrl()) {
  const read = async (res) => ((res.headers.get('content-type') || '').includes('json') ? readJson(res) : Buffer.from(await res.arrayBuffer()));
  const scan = file && sentinel.isText(file.bytes) ? file.bytes.toString('utf8') : undefined;
  return send(method, route, token, base, { type: file?.type || 'application/octet-stream', payload: file?.bytes, sent: file && { bytes: file.bytes.length }, read, scan });
}

function authed() {
  const cfg = loadConfig();
  if (!cfg.token) throw new Error('Not logged in to SRlink. Run: node srlink.cjs login');
  return cfg.token;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(lang, name, url) {
  const base = trimUrl(url || process.env.SRLINK_URL || PRODUCTION);
  sentinel.allowHost(base);
  const start = await api('POST', '/api/srlink/device/start', { lang, client_name: name || `${agentName()} on ${os.hostname()}` }, null, base);
  if (!start.ok) throw new Error(`login start failed: ${start.status} ${JSON.stringify(start.data)}`);
  const s = start.data;
  console.log(`\nOpen this link and approve:\n  ${s.verification_uri_complete}\n\nCode: ${s.user_code}\n`);
  openUrl(s.verification_uri_complete);
  const deadline = Date.now() + s.expires_in * 1000;
  while (Date.now() < deadline) {
    await sleep(s.interval * 1000);
    const poll = await api('POST', '/api/srlink/device/poll', { device_code: s.device_code }, null, base);
    const st = poll.data.status;
    if (st === 'approved') {
      saveConfig({ ...loadConfig(), base, token: poll.data.access_token, saved_at: new Date().toISOString() });
      const scheduled = require('./sync.cjs').ensureScheduled();
      return [`Logged in to ${base}. Token saved to ${CONFIG}`, scheduled].filter(Boolean).join('\n');
    }
    if (st === 'denied') throw new Error('Login denied in the browser.');
    if (st === 'expired') throw new Error('Code expired. Run login again.');
  }
  throw new Error('Timed out waiting for approval. Run login again.');
}

async function logout() {
  const cfg = loadConfig();
  if (cfg.token) await api('POST', '/api/srlink/tokens', { current: true }, cfg.token).catch(() => {});
  const { token, base, saved_at, ...keep } = cfg;
  if (Object.keys(keep).length) saveConfig(keep); else fs.rmSync(CONFIG, { force: true });
  return 'Logged out.';
}

/* The device list on SRlink shows which agent logged in. */

async function status() {
  const cfg = loadConfig();
  if (!cfg.token) return `Not logged in (server would be ${serverUrl()}).`;
  const r = await api('GET', '/api/srlink/feed', null, cfg.token);
  if (r.status === 401) return 'Token no longer valid. Run login again.';
  const hours = require('./sync.cjs').scheduledHours();
  return `Logged in to ${cfg.base} as a ${r.data.member ? 'member' : 'user'}; ${r.data.posts?.length ?? 0} posts in SRfeed; auto-share ${cfg.autoShare === false ? 'off' : 'on'}; background check ${hours ? (hours === 1 ? 'every hour' : `every ${hours} hours`) : 'off'}.`;
}

/* links: [{ platform, url }]; platform names may be aliases (rednote, twitter...).
 * publishAt: when it went public. Published posts only (owner,
 * 2026-11-29). into: add the links to that card of mine. */
async function share({ title, summary, links, publishAt, into }) {
  const body = {
    title: String(title || '').trim().slice(0, 150),
    summary: summary ? String(summary).trim().slice(0, 600) : '',
    links: (links || []).map((l) => ({ platform: platformKey(l.platform), url: l.url })),
    publish_at: toAbsoluteISO(publishAt) || undefined,
    ...(into ? { into: Number(into) } : {}),
  };
  const r = await api('POST', '/api/srlink/posts', body, authed());
  if (!r.ok) throw new Error(`share failed: ${r.status} ${r.data.error || ''}`);
  return r.data;
}

/* ------------------------------------------------------------
 *  Not out yet (owner, 2026-11-29): SRlink keeps no scheduled
 *  cards. A post is registered only once it is public; scheduling
 *  and reminders belong to the tool that posts it.
 * ------------------------------------------------------------ */
const isPending = (l) => /^pending$/i.test(l.url);
const inFuture = (t) => Boolean(t) && Date.parse(toAbsoluteISO(t)) > Date.now();
const notOutYet = ({ links, publishAt }) => links.some(isPending) || inFuture(publishAt);
const NOT_OUT = 'Not registered: SRlink registers a post once it is out. When it is public, run srlink share with its link (or hand the link in at srlink.siliconroshi.ai).';

/* Files an older SRlink kept for posts not out yet: removed so
 * their entries never come back. */
function dropOldWaiting() {
  for (const f of ['waiting.json', 'due.json']) fs.rmSync(path.join(DIR, f), { force: true });
}

async function feed() {
  const r = await api('GET', '/api/srlink/feed', null, authed());
  if (!r.ok) throw new Error(`feed failed: ${r.status} ${r.data.error || ''}`);
  return r.data;
}

async function mine() {
  const d = await feed();
  return d.posts.filter((p) => p.mine).map(({ id, title, links, created_at, posted_at }) => ({ id, title, links, created_at, posted_at }));
}

async function handles(f) {
  const body = {};
  for (const [flag, key] of [['rednote', 'xiaohongshu'], ['youtube', 'youtube'], ['linkedin', 'linkedin'], ['x', 'x'], ['tiktok', 'tiktok'], ['instagram', 'instagram'], ['facebook', 'facebook'], ['reddit', 'reddit']]) {
    if (f[flag] !== undefined) body[key] = f[flag] === true ? '' : f[flag];
  }
  const r = Object.keys(body).length
    ? await api('POST', '/api/srlink/handles', body, authed())
    : await api('GET', '/api/srlink/handles', null, authed());
  if (!r.ok) throw new Error(`handles failed: ${r.status} ${r.data.error || ''}`);
  /* the hook reads them offline to spot the user's own post links */
  saveConfig({ ...loadConfig(), handles: r.data.handles });
  return r.data.handles;
}

/* Which of these links I already registered (deleted posts included). */
async function known(urls) {
  const r = await api('POST', '/api/srlink/known', { urls }, authed());
  if (!r.ok) throw new Error(`known failed: ${r.status} ${r.data.error || ''}`);
  return r.data.known;
}

/* The saved handles, asking the server only when none are cached. */
async function handlesCached() {
  return loadConfig().handles || handles({});
}

/* ------------------------------------------------------------
 * SRlink counts comments only (owner, 2026-11-06): likes cannot be
 * tracked, so the CLI never reports, marks or prints them.
 * ------------------------------------------------------------ */
const LIKES_OFF = 'SRlink counts comments only; likes are not recorded';

/* "<handle>[@<ISO time>][ :: <what they wrote>]" -> one observed
 * comment. The text (owner, 2026-11-30) replaces the draft SRlink
 * kept, so a member's history shows what they really posted. */
function commentItems(comments) {
  return comments.map((c) => {
    const [who, ...said] = String(c).split(' :: ');
    const [handle, at] = who.split(/@(?=\d{4}-)/);
    const text = said.join(' :: ').trim();
    return { handle: handle.trim(), kind: 'comment', at, ...(text ? { text } : {}) };
  });
}

/* Who commented on one of my posts, as read on the platform.
 * The server keeps only matches to SRlink members. */
async function observed(url, platform, comments) {
  const items = commentItems([].concat(comments || []));
  const r = await api('POST', '/api/srlink/observed', { url, platform: platformKey(platform), items }, authed());
  if (!r.ok) throw new Error(`observed failed: ${r.status} ${r.data.error || ''}`);
  return r.data;
}

/* text: with 'commented', the comment the user took, so the hourly
 * match can find it on the platform and fill in the user's handle. */
async function mark(postId, action, on, text) {
  if (action === 'liked') return { ok: true, ignored: LIKES_OFF };
  const r = await api('POST', '/api/srlink/interact', { postId: Number(postId), action, on, ...(text ? { text } : {}) }, authed());
  if (!r.ok) throw new Error(`mark failed: ${r.status} ${r.data.error || ''}`);
  return r.data;
}

/* A message to my followers (owner, 2026-11-30): their phones ring
 * once (the feed does not show it). Without send it only counts who
 * would get it, so the user sees the words and the number first. */
const BROADCAST_ERRORS = {
  empty: 'Nothing to send: write the message after "broadcast".',
  too_long: 'Too long: 200 characters at most.',
  daily_limit: 'Limit reached: one message a day (five tests a day with --to).',
  not_follower: 'That email is not one of your followers.',
};

async function broadcast(words, send, to) {
  const text = [].concat(words || []).join(' ').trim();
  if (!text) throw new Error(BROADCAST_ERRORS.empty);
  if ([...text].length > 200) throw new Error(BROADCAST_ERRORS.too_long);
  const body = { text, ...(to ? { to } : {}), ...(send ? {} : { preview: true }) };
  const r = await api('POST', '/api/srlink/broadcasts', body, authed());
  if (!r.ok) throw new Error(BROADCAST_ERRORS[r.data.error] || `broadcast failed: ${r.status} ${r.data.error || ''}`);
  return send ? { sent: true, text, ...(to ? { test_to: to } : {}), followers: r.data.followers }
    : { sent: false, text, ...(to ? { test_to: to } : {}), followers: r.data.followers, next: 'Show the user the text and the follower count; after they say send, run again with --send.' };
}

/* The plugin hook stays silent unless this is on. */
function autoShare(mode) {
  if (mode !== 'on' && mode !== 'off') {
    return `Auto-share is ${loadConfig().autoShare === false ? 'off' : 'on'}. Use: auto-share on|off`;
  }
  saveConfig({ ...loadConfig(), autoShare: mode === 'on' });
  return `Auto-share ${mode}.`;
}

function flags(argv) {
  const out = { _: [], link: [], comment: [], file: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const key = a.slice(2);
    const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    if (['link', 'comment', 'file'].includes(key)) out[key].push(val); else out[key] = val;
  }
  return out;
}

async function main() {
  const [cmd, ...argv] = process.argv.slice(2);
  const rest = sentinel.takeOk(argv);
  /* help first: no login, no network (help.cjs) */
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') return console.log(require('./help.cjs').help(rest[0]));
  if (rest.includes('--help') || rest.includes('-h')) return console.log(require('./help.cjs').help(cmd));
  const f = flags(rest);
  dropOldWaiting();
  if (cmd === 'login') return console.log(await login(f.lang === 'en' ? 'en' : 'zh', f.name, f.url));
  if (cmd === 'logout') return console.log(await logout());
  if (cmd === 'status') return console.log(await status());
  if (cmd === 'share') {
    const links = f.link.map((s) => ({ platform: s.split('=')[0], url: s.slice(s.indexOf('=') + 1) }));
    const post = { title: f.title, summary: f.summary, links, publishAt: f['publish-at'] };
    if (notOutYet(post)) return console.log(NOT_OUT);
    return console.log(JSON.stringify(await share({ ...post, into: f.into })));
  }
  if (cmd === 'auto-share') return console.log(autoShare(f._[0]));
  if (cmd === 'upgrade') return console.log(require('./upgrade.cjs').now());
  if (cmd === 'auto-upgrade') return console.log(require('./upgrade.cjs').autoUpgrade(f._[0], { loadConfig, saveConfig }));
  /* `posted_at` (when the post went public on its platform; the
   * registration time when unknown) stays as the server sent it;
   * `posted_at_local` is for a human, in THEIR OWN timezone. */
  if (cmd === 'feed') {
    const d = await feed();
    /* `liked` is dropped: the server still sends it (always false). */
    const posts = d.posts.map(({ liked, ...p }) => ({ ...p, posted_at_local: localTime(p.posted_at || p.created_at) }));
    return console.log(JSON.stringify({ ...d, posts }, null, 2));
  }
  if (cmd === 'mine') {
    const posts = (await mine()).map((p) => ({ ...p, posted_at_local: localTime(p.posted_at || p.created_at) }));
    return console.log(JSON.stringify(posts, null, 2));
  }
  if (cmd === 'ask') return console.log(JSON.stringify(await require('./ask.cjs').run(module.exports, f._)));
  if (cmd === 'handles') return console.log(JSON.stringify(await handles(f)));
  if (cmd === 'own-checked') return console.log(JSON.stringify(require('./own-posts.cjs').checked(module.exports)));
  if (cmd === 'project') return console.log(await require('./project.cjs').run(module.exports, rest));
  if (cmd === 'intro') return console.log(JSON.stringify(await require('./intro.cjs').run(module.exports, f)));
  if (cmd === 'observed') return console.log(JSON.stringify(await observed(f.url, f.platform, f.comment)));
  /* Every word is the message; --send anywhere means send. */
  if (cmd === 'broadcast') {
    const i = rest.indexOf('--to');
    const to = i >= 0 ? rest[i + 1] : undefined;
    const words = rest.filter((a, k) => a !== '--send' && (i < 0 || (k !== i && k !== i + 1)));
    return console.log(JSON.stringify(await broadcast(words, rest.includes('--send'), to)));
  }
  if (cmd === 'mark') return console.log(JSON.stringify(await mark(f._[0], f._[1], f.off !== true, typeof f.text === 'string' ? f.text : undefined)));
  if (cmd === 'sync') return require('./sync.cjs').run(rest);
  if (cmd === 'schedule') return require('./sync.cjs').run(['schedule', ...rest]);
  /* Retired 2026-11-27: the server registers new YouTube videos itself. */
  if (cmd === 'scan') return console.log('Nothing to do: the SRlink server registers new YouTube videos by itself now.');
  if (cmd === 'match') return require('./match.cjs').run(rest);
  if (cmd === 'found' || cmd === 'claim') return require('./match.cjs').run(['claim', ...f._]);
  if (cmd === 'log') return console.log(log.tail(Number(f._[0]) || 20));
  if (cmd === 'sentinel') return console.log(sentinel.run(f));
  if (cmd === 'web') { const out = await require('./web.cjs').run(f._); if (out) console.log(out); return; }
  if (cmd === 'clipboard') return console.log(clipboard());
  if (cmd === 'setup' || cmd === 'update') return console.log(require('./install.cjs').run([cmd]));
  if (cmd === 'skill') return console.log(require('./install.cjs').run(rest));
  throw new Error(`unknown command: ${cmd}\nRun "srlink help" for the list of commands.`);
}

module.exports = { api, apiBytes, authed, share, notOutYet, NOT_OUT, dropOldWaiting, feed, known, handles, handlesCached, platformKey, loadConfig, saveConfig, DIR, toISO, localTime, toAbsoluteISO, commentItems, flags, mark, broadcast, LIKES_OFF };

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
