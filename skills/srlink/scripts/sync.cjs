// ============================================================
//  sync.cjs -- the background check on this computer.
//
//    node sync.cjs                    everything now: missing handles, then
//                                     what is left for the user's browser
//                                     ("SRlink sync")
//    node sync.cjs --quiet            the background run: the same, no browser list
//    node sync.cjs schedule on [H]    run it every H hours (1-24,
//                                     default 1) on this computer
//    node sync.cjs schedule off|status       (launchd / Task Scheduler / crontab)
//
//  New YouTube videos are registered by the SRlink server itself
//  every 10 minutes, whether this computer is on or not (owner,
//  2026-11-27); this file no longer reads the channel or the
//  session logs. Rednote, LinkedIn and X need a logged-in browser:
//  the skill does those in the user's own session (own-posts.cjs),
//  or asks the user for the link. Any platform can be registered
//  from a pasted link; only YouTube is fully automatic.
// ============================================================

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadConfig, saveConfig, DIR } = require('./srlink.cjs');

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
    return `${schedule('on', 1)} It fills in members' missing account names (new YouTube videos are registered by the SRlink server itself); \`srlink schedule off\` stops it.`;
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

/* Feed comments whose writer is unknown: found in the user's
 * logged-in browser. */
async function browserWork() {
  const comments = await require('./session-start.cjs').commentsToClaim();
  return ['', 'Left for the user\'s own browser:', ...(comments.length ? comments : ['nothing.'])].join('\n');
}

async function run(argv) {
  const quiet = argv.includes('--quiet');
  const [cmd, arg, hours] = argv.filter((a) => a !== '--quiet');
  if (cmd === 'schedule') return console.log(schedule(arg, hours));
  await attempt('match', () => require('./match.cjs').run(quiet ? ['--quiet'] : []));
  if (!quiet) await attempt('browser work', async () => console.log(await browserWork()));
}

module.exports = { LAUNCHER_SRC, windowsTaskArgs, SCHEDULERS, ensureScheduled, schedule, scheduledHours, plistXml, browserWork, run };

if (require.main === module) run(process.argv.slice(2));
