// ============================================================
//  sync.cjs -- register my new YouTube videos on SRlink, in the background.
//
//    node sync.cjs                    everything now: new videos, the session
//                                     scan, missing handles, then what is left
//                                     for the user's browser ("SRlink sync")
//    node sync.cjs --quiet            the background run: the same, no browser list
//    node sync.cjs schedule on [H]    run it every H hours (1-24,
//                                     default 1) on this computer
//    node sync.cjs schedule off|status       (launchd / Task Scheduler / crontab)
//
//  Reads the channel's public RSS feed (no Chrome, no Claude), takes
//  the newest SYNC_MAX videos of the last SYNC_DAYS, and registers
//  each one SRlink has not seen: title, a 3-5 sentence summary from
//  the description, the YouTube publish time. The server ignores a
//  video already registered (or deleted), so resending is safe.
//  Rednote, LinkedIn and X need a logged-in browser: the skill does
//  those when the user asks.
// ============================================================

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { share, handlesCached, loadConfig, saveConfig, DIR } = require('./srlink.cjs');

const SYNC_DAYS = 30;
const SYNC_MAX = 10;
const UA = { 'user-agent': 'Mozilla/5.0 (srlink-sync)' };

/* ------------------------------------------------------------
 *  YouTube: handle -> channel id (cached) -> RSS entries
 * ------------------------------------------------------------ */
async function channelId(handle) {
  const cfg = loadConfig();
  if (cfg.youtubeChannel?.handle === handle) return cfg.youtubeChannel.id;
  const name = String(handle).replace(/^.*youtube\.com\//, '').replace(/^@?/, '@').split(/[/?]/)[0];
  const html = await (await fetch(`https://www.youtube.com/${name}`, { headers: UA })).text();
  const id = (html.match(/"(?:externalId|channelId)":"(UC[\w-]{22})"/) || [])[1];
  if (!id) throw new Error(`could not find the YouTube channel for ${handle}`);
  saveConfig({ ...loadConfig(), youtubeChannel: { handle, id } });
  return id;
}

const XML_ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s) => String(s || '').replace(/&(amp|lt|gt|quot|apos|#\d+);/g, (_, e) =>
  e[0] === '#' ? String.fromCodePoint(Number(e.slice(1))) : XML_ENT[e]);
const tag = (block, name) => unxml((block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1]);

function parseFeed(xml) {
  return (xml.match(/<entry>[\s\S]*?<\/entry>/g) || []).map((e) => ({
    id: tag(e, 'yt:videoId'),
    title: tag(e, 'title').trim(),
    published: tag(e, 'published'),
    description: tag(e, 'media:description'),
  })).filter((v) => v.id && v.title);
}

/* 3-5 sentences from the description: links, hashtags and chapter
 * lines dropped, cut on sentence ends, at most 600 characters. */
function summaryOf(description) {
  const text = String(description).split('\n')
    .filter((l) => !/https?:\/\/|^\s*#|^\s*\d{1,2}:\d{2}/.test(l)).join(' ').replace(/\s+/g, ' ').trim();
  const sentences = text.match(/[^。！？!?.]+[。！？!?.]+/g) || (text ? [text] : []);
  return sentences.slice(0, 5).map((x) => x.trim()).join('').slice(0, 600);
}

/* YouTube titles often end in hashtags (#AI #Shorts); the card does not. */
const cleanTitle = (t) => String(t).replace(/(\s+#\S+)+\s*$/, '').trim();

/* ------------------------------------------------------------
 *  One check: register what is new, remember what was seen
 * ------------------------------------------------------------ */
async function syncYouTube() {
  const handle = (await handlesCached()).youtube;
  if (!handle) return { platform: 'youtube', skipped: 'no YouTube account saved (srlink handles --youtube @name)' };
  const xml = await (await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${await channelId(handle)}`, { headers: UA })).text();
  const since = Date.now() - SYNC_DAYS * 86400000;
  const recent = parseFeed(xml).filter((v) => Date.parse(v.published) >= since).slice(0, SYNC_MAX);
  const seen = new Set(loadConfig().synced?.youtube || []);
  const added = [];
  for (const v of recent.filter((x) => !seen.has(x.id))) {
    try {
      const r = await share({ title: cleanTitle(v.title), summary: summaryOf(v.description), publishAt: v.published,
        links: [{ platform: 'youtube', url: `https://www.youtube.com/watch?v=${v.id}` }] });
      if (!r.existing) added.push({ id: r.id, title: cleanTitle(v.title) });
      seen.add(v.id);
    } catch (e) {
      if (/monthly_limit/.test(e.message)) return { platform: 'youtube', added, stopped: 'monthly share limit reached' };
      throw e;
    }
  }
  const cfg = loadConfig();
  saveConfig({ ...cfg, synced: { ...cfg.synced, youtube: [...seen].slice(-200) }, lastSync: new Date().toISOString() });
  return { platform: 'youtube', checked: recent.length, added };
}

/* ------------------------------------------------------------
 *  schedule on [H] | off | status -- every H hours (1-24) on this
 *  computer; H is kept in the config as scheduleHours. The launcher
 *  finds the newest installed copy each run (Claude Code, Codex or
 *  Gemini CLI), so plugin updates need no re-install.
 * ------------------------------------------------------------ */
const LABEL = 'ai.siliconroshi.srlink-sync';
const PLIST = path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const LAUNCHER = path.join(DIR, 'run-sync.cjs');
const LOG = path.join(DIR, 'sync.log');

const LAUNCHER_SRC = `// Written by \`srlink schedule on\`. Runs the newest installed srlink sync.cjs,
// whichever agent installed it (Claude Code, Codex, Gemini CLI).
const fs = require('fs'), path = require('path'), home = require('os').homedir();
const SCRIPT = 'skills/srlink/scripts/sync.cjs';
const num = (v) => v.split('.').map(Number);
const newer = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const newest = (root) => {
  const v = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => /^\\d+\\.\\d+\\.\\d+$/.test(d)).sort(newer).pop() : null;
  return v ? { version: v, file: path.join(root, v, SCRIPT) } : null;
};
const gemini = path.join(home, '.gemini/extensions/srlink');
const geminiVersion = (() => { try { return JSON.parse(fs.readFileSync(path.join(gemini, 'gemini-extension.json'), 'utf8')).version; } catch { return null; } })();
const found = [
  newest(path.join(home, '.claude/plugins/cache/siliconroshi/srlink')),
  newest(path.join(home, '.codex/plugins/cache/siliconroshi/srlink')),
  geminiVersion && { version: geminiVersion, file: path.join(gemini, SCRIPT) },
].filter((c) => c && fs.existsSync(c.file)).sort((a, b) => newer(a.version, b.version));
/* Task Scheduler has no stdout redirect: --log appends output here instead. */
if (process.argv.includes('--log')) {
  const out = (...a) => fs.appendFileSync(${JSON.stringify(LOG)}, a.join(' ') + '\\n');
  console.log = out; console.error = out;
}
require(found.length ? found.pop().file : ${JSON.stringify(__filename)}).run(['--quiet']);
`;

function plistXml(hours) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>${process.execPath}</string><string>${LAUNCHER}</string></array>
  <key>StartInterval</key><integer>${hours * 3600}</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${LOG}</string>
  <key>StandardErrorPath</key><string>${LOG}</string>
</dict></plist>
`;
}

const CRON_MARK = '# srlink-sync';
const crontab = () => { try { return execFileSync('crontab', ['-l'], { encoding: 'utf8' }); } catch { return ''; } };
const setCrontab = (text) => execFileSync('crontab', ['-'], { input: text });

const every = (h) => (h === 1 ? 'every hour' : `every ${h} hours`);

const TASK = 'SRlink sync';
const schtasks = (args) => execFileSync('schtasks', args, { stdio: 'ignore' });
const succeeds = (fn) => { try { fn(); return true; } catch { return false; } };

/* schtasks: HOURLY takes a modifier 1-23, so 24 hours is DAILY. */
const windowsTaskArgs = (hours) => [
  '/Create', '/F', '/TN', TASK,
  ...(hours === 24 ? ['/SC', 'DAILY'] : ['/SC', 'HOURLY', '/MO', String(hours)]),
  '/TR', `"${process.execPath}" "${LAUNCHER}" --log`,
];

/* One row per operating system: install every H hours, remove, is it there. */
const SCHEDULERS = {
  darwin: {
    off() {
      const uid = String(process.getuid());
      try { execFileSync('launchctl', ['bootout', `gui/${uid}`, PLIST], { stdio: 'ignore' }); } catch { /* not loaded */ }
      fs.rmSync(PLIST, { force: true });
    },
    on(hours) {
      this.off();
      fs.mkdirSync(path.dirname(PLIST), { recursive: true });
      fs.writeFileSync(PLIST, plistXml(hours));
      execFileSync('launchctl', ['bootstrap', `gui/${process.getuid()}`, PLIST]);
    },
    installed: () => fs.existsSync(PLIST),
  },
  /* Cron hour step H: H=1 every hour, H=24 once a day at 00:17. */
  linux: {
    off: () => setCrontab(crontab().split('\n').filter((l) => l && !l.includes(CRON_MARK)).join('\n') + '\n'),
    on(hours) {
      const kept = crontab().split('\n').filter((l) => l && !l.includes(CRON_MARK));
      kept.push(`17 */${hours} * * * "${process.execPath}" "${LAUNCHER}" >> "${LOG}" 2>&1 ${CRON_MARK}`);
      setCrontab(kept.join('\n') + '\n');
    },
    installed: () => crontab().includes(CRON_MARK),
  },
  /* Task Scheduler; /Run starts the first check now, like launchd's RunAtLoad. */
  win32: {
    off: () => succeeds(() => schtasks(['/Delete', '/F', '/TN', TASK])),
    on(hours) {
      schtasks(windowsTaskArgs(hours));
      succeeds(() => schtasks(['/Run', '/TN', TASK]));
    },
    installed: () => succeeds(() => schtasks(['/Query', '/TN', TASK])),
  },
};
const scheduler = () => SCHEDULERS[process.platform];

/* Installs from before 0.1.10 ran hourly without saving scheduleHours. */
const scheduledHours = () => loadConfig().scheduleHours || (scheduler()?.installed() ? 1 : 0);

function schedule(mode, h) {
  const now = scheduledHours();
  if (mode === 'status') return now ? `Background check on, ${every(now)}. Log: ${LOG}` : 'Background check off.';
  if (mode !== 'on' && mode !== 'off') return 'Use: schedule on [hours 1-24] | off | status';
  const sched = scheduler();
  if (!sched) return `The background check runs on macOS, Windows and Linux, not ${process.platform}; run \`node sync.cjs\` yourself.`;
  const hours = h === undefined ? (now || 1) : Number(h);
  if (mode === 'on' && !(Number.isInteger(hours) && hours >= 1 && hours <= 24)) return 'Hours must be a whole number from 1 to 24.';
  if (mode === 'on') {
    fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
    fs.writeFileSync(LAUNCHER, LAUNCHER_SRC);
  }
  if (mode === 'on') sched.on(hours); else sched.off();
  /* scheduleOff remembers a user's own "off", so it is never turned back on for them. */
  const { scheduleHours, scheduleOff, ...rest } = loadConfig();
  saveConfig(mode === 'on' ? { ...rest, scheduleHours: hours } : { ...rest, scheduleOff: true });
  return mode === 'on' ? `Background check on, ${every(hours)}. Log: ${LOG}` : 'Background check off.';
}

/* On by default once logged in (owner, 2026-11-04), like auto-share:
 * login and every session start turn it on, unless the user turned it
 * off. Returns the one line to tell the user, or null if nothing changed. */
function ensureScheduled() {
  const cfg = loadConfig();
  if (!cfg.token || cfg.scheduleOff || !scheduler() || scheduledHours()) return null;
  try {
    return `${schedule('on', 1)} It checks your YouTube channel for new public videos and registers them on SRlink; \`srlink schedule off\` stops it.`;
  } catch (e) {
    return `Could not start the background check (${e.message}); \`srlink schedule on\` tries again.`;
  }
}

/* ------------------------------------------------------------
 *  One run. The background run (--quiet) logs only what changed.
 *  Asked for by name ("SRlink sync") it does the same steps out
 *  loud, then lists what is left for the user's own browser
 *  (owner, 2026-11-23).
 * ------------------------------------------------------------ */
const stamp = () => new Date().toISOString();

/* A failure in one step must not stop the next. */
async function attempt(name, fn) {
  try { await fn(); } catch (e) {
    console.error(`${stamp()} ${name} failed: ${e.message}`);
    process.exitCode = 1;
  }
}

/* Posts that should be out by now, and feed comments whose writer
 * is unknown: both are found in the user's logged-in browser. */
async function browserWork() {
  const due = await require('./srlink.cjs').dueCommand({ steps: true });
  const comments = await require('./session-start.cjs').commentsToClaim();
  return ['', 'Left for the user\'s own browser:', due, ...comments].join('\n');
}

async function run(argv) {
  const quiet = argv.includes('--quiet');
  const [cmd, arg, hours] = argv.filter((a) => a !== '--quiet');
  if (cmd === 'schedule') return console.log(schedule(arg, hours));
  await attempt('sync', async () => {
    const r = await syncYouTube();
    if (!quiet || r.added?.length || r.stopped) console.log(`${stamp()} ${JSON.stringify(r)}`);
  });
  if (loadConfig().scanSessions) await attempt('scan', async () => {
    const s = await require('./scan.cjs').scan();
    if (!quiet || s.added?.length || s.retryLater) console.log(`${stamp()} scan ${JSON.stringify(s)}`);
  });
  await attempt('match', () => require('./match.cjs').run(quiet ? ['--quiet'] : []));
  if (!quiet) await attempt('browser work', async () => console.log(await browserWork()));
}

module.exports = { LAUNCHER_SRC, windowsTaskArgs, SCHEDULERS, ensureScheduled, parseFeed, summaryOf, cleanTitle, schedule, scheduledHours, plistXml, syncYouTube, browserWork, run };

if (require.main === module) run(process.argv.slice(2));
