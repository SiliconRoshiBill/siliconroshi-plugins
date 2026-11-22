// ============================================================
//  intro.cjs -- the creator's intro is written by the AI, not by
//  hand (owner, 2026-11-22). Once a week the session-start hook
//  hands Claude the current intro and asks for a fresh draft from
//  the user's recent posts:
//    same in substance  -> `srlink intro --keep`, nothing is said
//    changed            -> the user sees old and new, then
//                          `srlink intro --set "<text>"` or --keep
//  Followers (no post on SRlink) are never asked.
//    srlink intro                 the current intro and when it was
//                                 last checked
//    srlink intro --set "<text>"  save it (30-1000 characters)
//    srlink intro --keep          the current one stays; next check
//                                 in a week
// ============================================================

const WEEK_MS = 7 * 24 * 3600 * 1000;
const ASK_GAP_MS = 24 * 3600 * 1000;
const ago = (iso, now) => (iso ? now - Date.parse(iso) : Infinity);

/* Time to look again: a week since the last check, and not asked
 * in the past day (a session that ignored the note is not nagged). */
function due(cfg, now = Date.now()) {
  return ago(cfg.introCheckedAt, now) >= WEEK_MS && ago(cfg.introAskedAt, now) >= ASK_GAP_MS;
}

function stamp(srlink, key) {
  srlink.saveConfig({ ...srlink.loadConfig(), [key]: new Date().toISOString() });
}

async function current(srlink) {
  const r = await srlink.api('GET', '/api/srlink/creator', null, srlink.authed());
  if (!r.ok) throw new Error(`intro failed: ${r.status} ${r.data.error || ''}`);
  return r.data;
}

async function set(srlink, text) {
  const r = await srlink.api('POST', '/api/srlink/creator', { intro: String(text) }, srlink.authed());
  if (!r.ok) throw new Error(`intro failed: ${r.status} ${r.data.error || ''}`);
  stamp(srlink, 'introCheckedAt');
  return { ok: true, intro: r.data.intro };
}

function noteText(intro, cli) {
  return [
    'SRlink: weekly intro check (the intro is what AI reads to write comments about this creator; nobody types it by hand).',
    `Current intro: ${intro ? JSON.stringify(intro) : '(none yet)'}`,
    `Run \`node "${cli}" mine\`, read the recent posts, and write a 2-4 sentence intro in the user's own language (30-1000 characters): who they are, what they make, who they want to meet. Use only what the posts and this session show; invent nothing.`,
    `- It says the same thing as the current one: run \`node "${cli}" intro --keep\` and say nothing to the user.`,
    `- It differs in substance, or there is none yet: show the user the old and the new in a few lines and ask. Yes: \`node "${cli}" intro --set "<text>"\`. No: \`node "${cli}" intro --keep\`.`,
  ];
}

/* Session start: the note for Claude, or [] (not due, a follower,
 * offline). Asking is stamped so the next sessions stay quiet. */
async function reminder(srlink, cli) {
  if (!due(srlink.loadConfig())) return [];
  const c = await current(srlink).catch(() => null);
  if (!c) return [];
  stamp(srlink, 'introAskedAt');
  return c.has_post ? noteText(c.intro, cli) : [];
}

async function run(srlink, f) {
  if (typeof f.set === 'string') return set(srlink, f.set);
  if (f.keep === true) { stamp(srlink, 'introCheckedAt'); return { ok: true, kept: true }; }
  const c = await current(srlink);
  return { intro: c.intro || '', checked_at: srlink.loadConfig().introCheckedAt || null };
}

module.exports = { due, reminder, run, noteText, WEEK_MS, ASK_GAP_MS };
