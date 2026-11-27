// ============================================================
//  srlink — SRlink from any AI with skills (Claude Code, Codex,
//  Gemini CLI, Cursor, Copilot, WorkBuddy, Grok ...).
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
//      A post that is not out yet (--link P=pending, a future
//      --publish-at, or --review while the platform reviews it) goes to
//      SRlink as a card only its author sees (owner, 2026-11-27); 15
//      minutes after its time SRlink rings the author's phone to paste
//      the link on srlink.app. `share --into <id> --link P=URL` fills it
//      from here too. Older entries kept on this machine (w<N>) still work.
//      --publish-at: ISO with an offset/Z is sent as-is; a bare
//      "2026-11-01T19:00:00" (no offset) is read in YOUR OWN local
//      timezone and converted to an absolute UTC instant before it
//      is sent, so the server never re-interprets it as UTC.
//    node srlink.cjs auto-share on|off            plugin hook registers my new posts (default on)
//    node srlink.cjs due [--steps | --upcoming | --missing <id>]
//                                                waiting posts that should be out by now (due.cjs)
//    node srlink.cjs reschedule <id> --publish-at WHEN
//                                                a scheduled post moved: its waiting time moves too
//    node srlink.cjs live --link <platform>=<url>  a scheduled post is out: fill the card waiting for it (live.cjs)
//    node srlink.cjs feed
//    node srlink.cjs mine                        my posts of the last 10 days (to monitor)
//    node srlink.cjs handles [--rednote NAME --youtube @NAME --linkedin NAME --x NAME --tiktok @NAME --instagram NAME --reddit u/NAME]
//    node srlink.cjs observed --url URL --platform P [--comment HANDLE[@ISO] ...]
//    node srlink.cjs mark <postId> commented|skipped [--off] [--text "the comment"]
//    node srlink.cjs sync                        sync everything now; lists what is left for the browser
//    node srlink.cjs schedule on [H]|off|status  ...and every H hours (1-24) here
//                                                my posts found in my Claude sessions
//    node srlink.cjs match                       fill readers' missing handles from their comments
//    node srlink.cjs claim <postId> <personId> <platform> <handle>
//    node srlink.cjs log [N]                     last N server requests (~/.srlink/logs)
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
const { openUrl, clipboard } = require('./platform.cjs');
const waiting = require('./waiting.cjs');

const DIR = process.env.SRLINK_HOME || path.join(os.homedir(), '.srlink');
const CONFIG = path.join(DIR, 'config.json');
const PRODUCTION = 'https://www.siliconroshi.ai';
const trimUrl = (u) => String(u).replace(/\/$/, '');

const PLATFORM_ALIASES = {
  rednote: 'xiaohongshu', xhs: 'xiaohongshu', xiaohongshu: 'xiaohongshu',
  youtube: 'youtube', yt: 'youtube', linkedin: 'linkedin', x: 'x', twitter: 'x',
  tiktok: 'tiktok', tt: 'tiktok', instagram: 'instagram', ig: 'instagram', insta: 'instagram', reddit: 'reddit',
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

/* The ONE door to the server: every request is logged (log.cjs) and
 * carries a request id + user-agent the server's logs can be searched by. */
async function api(method, route, body, token, base = serverUrl()) {
  const rid = require('crypto').randomUUID().slice(0, 8);
  const headers = {
    'content-type': 'application/json',
    'user-agent': `srlink/${VERSION} (${process.platform}; ${agentName()})`,
    'x-srlink-request-id': rid,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  const started = Date.now();
  const entry = { rid, method, url: base + route, sent: body };
  try {
    const res = await fetch(base + route, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    log.record({ ...entry, status: res.status, ms: Date.now() - started, got: data });
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    log.record({ ...entry, ms: Date.now() - started, error: e.cause?.code || e.message });
    throw e;
  }
}

function authed() {
  const cfg = loadConfig();
  if (!cfg.token) throw new Error('Not logged in to SRlink. Run: node srlink.cjs login');
  return cfg.token;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(lang, name, url) {
  const base = trimUrl(url || process.env.SRLINK_URL || PRODUCTION);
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
function agentName() {
  if (process.env.CLAUDECODE) return 'Claude Code';
  if (process.env.GEMINI_CLI) return 'Gemini CLI';
  if (Object.keys(process.env).some((k) => k.startsWith('CODEX_'))) return 'Codex';
  return 'SRlink plugin';
}

async function status() {
  const cfg = loadConfig();
  if (!cfg.token) return `Not logged in (server would be ${serverUrl()}).`;
  const r = await api('GET', '/api/srlink/feed', null, cfg.token);
  if (r.status === 401) return 'Token no longer valid. Run login again.';
  const hours = require('./sync.cjs').scheduledHours();
  return `Logged in to ${cfg.base} as a ${r.data.member ? 'member' : 'user'}; ${r.data.posts?.length ?? 0} posts in SRfeed; auto-share ${cfg.autoShare === false ? 'off' : 'on'}; background check ${hours ? (hours === 1 ? 'every hour' : `every ${hours} hours`) : 'off'}.`;
}

/* links: [{ platform, url }]; platform names may be aliases (rednote, twitter...).
 * publishAt: ISO time for scheduled posts; SRfeed shows them from then on. */
/* Published posts only (owner, 2026-11-22). into: add the links to
 * that card of mine. */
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
 *  Not out yet: scheduled, or under the platform's review. It
 *  waits on this machine, never on SRlink (waiting.cjs).
 * ------------------------------------------------------------ */
const isPending = (l) => /^pending$/i.test(l.url);
const keyed = (l) => ({ platform: platformKey(l.platform), url: l.url });
const inFuture = (t) => Boolean(t) && Date.parse(toAbsoluteISO(t)) > Date.now();
const notOutYet = ({ links, publishAt, review }) => Boolean(review) || links.some(isPending) || inFuture(publishAt);

const waitingHint = (p) => `${p.id} waits on this machine, not on SRlink, until it is out` +
  `${p.review ? ' (under review: looked for again after about 5 minutes, then twice as long each time, up to about an hour)' : ''}. ` +
  `Out: srlink share --into ${p.id} --link <platform>=<url>. Time changed: srlink reschedule ${p.id} --publish-at <new time>. ` +
  `Cancelled or rejected: srlink due --missing ${p.id}. If the user schedules posts with their own skill, suggest adding that line to it once.`;

const union = (a, b, key = (x) => x) => [...a, ...b.filter((x) => !a.some((y) => key(y) === key(x)))];

/* A post already waiting for another platform takes this one too. */
function joinTwin(item, links) {
  const platforms = union(item.platforms, links.filter(isPending).map((l) => platformKey(l.platform)));
  const known = union(item.links, links.filter((l) => !isPending(l)).map(keyed), (l) => l.platform);
  waiting.update(item.id, { platforms, links: known });
  return { waiting: item.id, joined: true, platforms, next: waitingHint(waiting.get(item.id)) };
}

function wait({ title, summary, links, publishAt, review }) {
  const same = waiting.twin({ title, publishAt: toAbsoluteISO(publishAt) });
  if (same) return joinTwin(same, links);
  const item = waiting.add({
    title, summary, review,
    platforms: links.filter(isPending).map((l) => platformKey(l.platform)),
    links: links.filter((l) => !isPending(l)).map(keyed),
    publishAt: toAbsoluteISO(publishAt),
  });
  return { waiting: item.id, next: waitingHint(item) };
}

/* Not out yet (owner, 2026-11-27): the card goes to SRlink now,
 * seen only by its author until a real link fills it. A review has
 * no time of its own: it counts as due in 5 minutes. */
const REVIEW_MS = 5 * 60_000;
const serverHint = (r, platforms) => `#${r.id} is on SRlink as a scheduled post only the user sees, until it is out. ` +
  `15 minutes after its time SRlink rings the user's phone to copy the link in the app and paste it on srlink.app (Hand in a link); nothing else to do now. ` +
  `Still in this session once it is out: srlink share --into ${r.id} --link <platform>=<url>. Time changed: srlink reschedule ${r.id} --publish-at <new time>. ` +
  `Cancelled or rejected: srlink due --missing ${r.id}. Tell the user in one line${platforms.length ? ` (waiting for: ${platforms.join(', ')})` : ''}.`;

async function scheduleOnServer(post) {
  const publishAt = inFuture(post.publishAt) ? post.publishAt : new Date(Date.now() + REVIEW_MS).toISOString();
  const r = await share({ title: post.title, summary: post.summary, links: post.links, publishAt });
  return { ...r, scheduled: true, next: serverHint(r, post.links.filter(isPending).map((l) => platformKey(l.platform))) };
}

/* It is out: register it; what got its link leaves the list. */
async function shareWaiting(id, { title, summary, links, publishAt }) {
  if (links.some(isPending)) {   /* one more platform to wait for, nothing out yet */
    joinTwin(waiting.get(id), links.filter(isPending));
    links = links.filter((l) => !isPending(l));
    if (!links.length) { const w = waiting.get(id); return { waiting: id, platforms: w.platforms, next: waitingHint(w) }; }
  }
  const item = waiting.get(id);
  const r = await share({
    title: title || item.title, summary: summary || item.summary, into: item.card,
    links: [...item.links, ...links], publishAt: publishAt || item.publish_at,
  });
  const filled = links.map((l) => platformKey(l.platform));
  const left = item.platforms.filter((pl) => !filled.includes(pl));
  if (left.length) waiting.update(id, { platforms: left, links: [], card: r.id }); else waiting.remove(id);
  return r;
}

/* Every link already known (a scheduled YouTube upload): once its
 * time has passed it is registered without anyone's help. */
async function flushWaiting() {
  for (const p of waiting.out().filter((x) => !waiting.needsBrowser(x))) {
    await shareWaiting(p.id, { links: [] }).catch(() => null);
  }
}

/* Cards an older SRlink left on the server with a link still pending;
 * kept in ~/.srlink/due.json for the hook (owner, 2026-11-17). */
const DUE_FILE = path.join(DIR, 'due.json');
async function due() {
  const r = await api('GET', '/api/srlink/due', null, authed());
  if (!r.ok) throw new Error(`due failed: ${r.status} ${r.data.error || ''}`);
  const out = { checked_at: new Date().toISOString(), due: r.data.due || [] };
  fs.writeFileSync(DUE_FILE, JSON.stringify(out), { mode: 0o600 });
  return out;
}

/* A scheduled post moved on its platform: the card moves with it,
 * so nobody searches for it at the old time (owner, 2026-11-19). */
async function reschedule(id, publishAt) {
  const when = toAbsoluteISO(publishAt);
  if (!/^w?\d+$/.test(String(id)) || !when) throw new Error('usage: reschedule <post id> --publish-at WHEN');
  const moved = `${id} ${Date.parse(when) > Date.now() ? 'now goes' : 'went'} public ${localTime(when)}.`;
  if (waiting.isLocal(id)) { waiting.update(id, { publish_at: when }); return moved; }
  const r = await api('POST', `/api/srlink/posts/${id}/time`, { publish_at: when }, authed());
  if (!r.ok) throw new Error(`reschedule failed: ${r.status} ${r.data.error || ''}`);
  await due().catch(() => null);
  return `#${moved}`;
}

async function upcoming() {
  const r = await api('GET', '/api/srlink/due?upcoming=1', null, authed());
  if (!r.ok) throw new Error(`due failed: ${r.status} ${r.data.error || ''}`);
  return r.data.due || [];
}

/* The user cancelled a scheduled post: its card (still without a
 * link, so nobody has seen it) is deleted on SRlink, for every
 * machine. Only such a card: never a post that is out. */
async function cancel(id) {
  if (waiting.isLocal(id)) { waiting.remove(id); return `${id} is cancelled and no longer waits. Tell the user in one line.`; }
  const open = [...(await due()).due, ...(await upcoming())];
  if (!open.some((p) => String(p.id) === String(id))) throw new Error(`#${id} is not a scheduled post still waiting for its link (see srlink due --upcoming)`);
  const r = await api('DELETE', `/api/srlink/posts/${id}`, null, authed());
  if (!r.ok) throw new Error(`cancel failed: ${r.status} ${r.data.error || ''}`);
  await due().catch(() => null);
  return `#${id} is cancelled and removed from SRlink. Tell the user in one line.`;
}

/* These were just handed out to be looked for: each waits longer
 * before its next look (waiting.cjs), and the AI is told when. */
function nextLook(items) {
  const ready = new Set(waiting.toCheck().map((p) => p.id));   /* the hook already pushed the others back */
  const local = items.filter((p) => waiting.isLocal(p.id)).map((p) => (ready.has(p.id) ? waiting.checked(p.id) : p));
  if (!local.length) return '';
  const soonest = local.map((p) => p.next_check).sort()[0];
  return `\n\nStill waiting after this: look again at ${localTime(soonest)} (${soonest}), not before. If this AI has a scheduler, set one wake-up for that time to run srlink due --steps again; otherwise the hook brings it up then.`;
}

/* live --link P=URL (live.cjs): the post is out and its URL is here;
 * the card waiting for it is found and filled, with its real time. */
async function live(f) {
  const { timeOf, pick } = require('./live.cjs');
  const s = (f.link || [])[0] || '';
  const platform = platformKey(s.split('=')[0]);
  const url = s.slice(s.indexOf('=') + 1);
  if (!platform || !/^https?:\/\//.test(url)) throw new Error('usage: live --link <platform>=<url>');
  await flushWaiting();
  const real = timeOf(platform, url);
  const cards = [...(await due().catch(() => ({ due: [] }))).due, ...await upcoming().catch(() => []), ...waiting.out(), ...waiting.upcoming()];
  const card = pick(cards, platform, real ?? Date.now());
  const when = real ? new Date(real).toISOString() : undefined;
  const links = [{ platform, url }];
  if (!card) return { matched: false, next: `No scheduled post waits for ${platform} near this time. If this is a new post of the user's own, register it with srlink share; if it is someone else's post, do nothing.` };
  const r = waiting.isLocal(card.id)
    ? await shareWaiting(card.id, { title: card.title, links, publishAt: when })
    : await share({ title: card.title, summary: card.summary, into: card.id, links, publishAt: when });
  await due().catch(() => null);
  return { ...r, matched: card.id, title: card.title, next: `Registered on SRlink: "${card.title}" on ${platform}${when ? `, live ${localTime(when)}` : ''}. Tell the user in one line.` };
}

/* due | due --steps | due --upcoming | due --missing <id> (due.cjs) */
async function dueCommand(f) {
  const list = require('./due.cjs');
  if (f.missing) return cancel(f.missing);
  await flushWaiting();
  /* local: only the older entries kept on this machine; scheduled
   * cards on SRlink ring the user's phone instead (2026-11-27). */
  const server = f.local ? [] : f.upcoming ? await upcoming().catch(() => []) : (await due().catch(() => ({ due: [] }))).due;
  const items = [...server, ...(f.upcoming ? waiting.upcoming() : waiting.out())];
  if (f.steps) return list.allSteps(items, await handlesCached().catch(() => ({})), localTime) + nextLook(items);
  return JSON.stringify(items.map((p) => ({ ...p, publish_at_local: localTime(p.publish_at) })), null, 2);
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
  for (const [flag, key] of [['rednote', 'xiaohongshu'], ['youtube', 'youtube'], ['linkedin', 'linkedin'], ['x', 'x'], ['tiktok', 'tiktok'], ['instagram', 'instagram'], ['reddit', 'reddit']]) {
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

/* "<handle>@<ISO time>" -> one observed comment for the server. */
function commentItems(comments) {
  return comments.map((c) => { const [handle, at] = String(c).split(/@(?=\d{4}-)/); return { handle, kind: 'comment', at }; });
}

/* Who commented on one of my posts, as read on the platform.
 * The server keeps only matches to SRlink members. */
async function observed(url, platform, comments) {
  const items = commentItems(comments);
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

/* The plugin hook stays silent unless this is on. */
function autoShare(mode) {
  if (mode !== 'on' && mode !== 'off') {
    return `Auto-share is ${loadConfig().autoShare === false ? 'off' : 'on'}. Use: auto-share on|off`;
  }
  saveConfig({ ...loadConfig(), autoShare: mode === 'on' });
  return `Auto-share ${mode}.`;
}

function flags(argv) {
  const out = { _: [], link: [], comment: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const key = a.slice(2);
    const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    if (key === 'link' || key === 'comment') out[key].push(val); else out[key] = val;
  }
  return out;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const f = flags(rest);
  if (cmd === 'login') return console.log(await login(f.lang === 'en' ? 'en' : 'zh', f.name, f.url));
  if (cmd === 'logout') return console.log(await logout());
  if (cmd === 'status') return console.log(await status());
  if (cmd === 'share') {
    const links = f.link.map((s) => ({ platform: s.split('=')[0], url: s.slice(s.indexOf('=') + 1) }));
    const post = { title: f.title, summary: f.summary, links, publishAt: f['publish-at'], review: f.review === true };
    if (waiting.isLocal(f.into)) return console.log(JSON.stringify(await shareWaiting(f.into, post)));
    if (!f.into && notOutYet(post)) return console.log(JSON.stringify(await scheduleOnServer(post)));
    const r = await share({ ...post, into: f.into });
    if (f.into) await due().catch(() => null);   /* the filled post leaves due.json now */
    return console.log(JSON.stringify(r));
  }
  if (cmd === 'due') return console.log(await dueCommand(f));
  if (cmd === 'live') return console.log(JSON.stringify(await live(f)));
  if (cmd === 'reschedule') return console.log(await reschedule(f._[0], f['publish-at']));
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
  if (cmd === 'handles') return console.log(JSON.stringify(await handles(f)));
  if (cmd === 'own-checked') return console.log(JSON.stringify(require('./own-posts.cjs').checked(module.exports)));
  if (cmd === 'intro') return console.log(JSON.stringify(await require('./intro.cjs').run(module.exports, f)));
  if (cmd === 'observed') return console.log(JSON.stringify(await observed(f.url, f.platform, f.comment)));
  if (cmd === 'mark') return console.log(JSON.stringify(await mark(f._[0], f._[1], f.off !== true, typeof f.text === 'string' ? f.text : undefined)));
  if (cmd === 'sync') return require('./sync.cjs').run(rest);
  if (cmd === 'schedule') return require('./sync.cjs').run(['schedule', ...rest]);
  /* Retired 2026-11-27: the server registers new YouTube videos itself. */
  if (cmd === 'scan') return console.log('Nothing to do: the SRlink server registers new YouTube videos by itself now.');
  if (cmd === 'match') return require('./match.cjs').run(rest);
  if (cmd === 'claim') return require('./match.cjs').run(['claim', ...f._]);
  if (cmd === 'log') return console.log(log.tail(Number(f._[0]) || 20));
  if (cmd === 'clipboard') return console.log(clipboard());
  if (cmd === 'setup' || cmd === 'update') return console.log(require('./install.cjs').run([cmd]));
  if (cmd === 'skill') return console.log(require('./install.cjs').run(rest));
  throw new Error('usage: srlink.cjs login | logout | status | share | due | reschedule | feed | mine | handles | intro | own-checked | observed | mark | auto-share | upgrade | auto-upgrade | sync | schedule | match | claim | log | clipboard | setup | update | skill');
}

module.exports = { api, authed, share, scheduleOnServer, mine, due, dueCommand, nextLook, wait, shareWaiting, flushWaiting, notOutYet, waitingHint, DUE_FILE, feed, known, handles, handlesCached, platformKey, loadConfig, saveConfig, DIR, toISO, localTime, toAbsoluteISO, commentItems, flags, mark, LIKES_OFF };

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
