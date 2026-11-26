// ============================================================
//  waiting.cjs -- posts that are not out yet, kept on THIS machine
//  only (owner, 2026-11-22): SRlink holds published posts, nothing
//  else. A post waits here when it is
//    - scheduled on its platform (goes out at publish_at), or
//    - under the platform's review (out as soon as it passes).
//  Once it is out and its link opens, `share --into w<N>` registers
//  it on SRlink and it leaves this list.
//
//  ~/.srlink/waiting.json = { seq, items: [{ id: "w3", title,
//    summary, platforms: [still without a link], links: [links
//    already known], publish_at: ISO, review: bool, card: SRlink
//    card id once the first link is registered }] }
//
//  A review is the same thing as a schedule whose time is "now":
//  both are looked for from publish_at on, with the same pacing.
//  Each look that finds nothing doubles the wait (about 5, 10, 20,
//  40 minutes, then about an hour), and every wait is off by a
//  random part, so no check lands on a fixed minute or on the hour
//  (owner, 2026-11-22). Items carry { checks, next_check }.
// ============================================================

const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = process.env.SRLINK_HOME || path.join(os.homedir(), '.srlink');
const FILE = path.join(DIR, 'waiting.json');
const KEEP_MS = 3 * 86400_000;            /* looked for during 3 days, then dropped */
const FIRST_MS = 5 * 60_000;
const MAX_MS = 60 * 60_000;

const isLocal = (id) => /^w\d+$/.test(String(id));
/* Wait after the Nth look that found nothing: doubles up to about
 * an hour, 20% shorter to 20% longer at random. */
const delayMs = (checks, rnd = Math.random()) => Math.round(Math.min(FIRST_MS * 2 ** checks, MAX_MS) * (0.8 + 0.4 * rnd));

/* ------------------------------------------------------------
 *  The file
 * ------------------------------------------------------------ */
function load() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { seq: 0, items: [] }; }
}

function save(db) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(FILE, JSON.stringify(db, null, 1), { mode: 0o600 });
}

/* Items still worth looking for; older ones are dropped for good. */
function items(now = Date.now()) {
  const db = load();
  const live = db.items.filter((p) => now - Date.parse(p.publish_at) < KEEP_MS);
  if (live.length !== db.items.length) save({ ...db, items: live });
  return live;
}

/* ------------------------------------------------------------
 *  Add, change, remove
 * ------------------------------------------------------------ */
function add({ title, summary, platforms, links, publishAt, review }) {
  const db = load();
  const item = {
    id: `w${db.seq + 1}`,
    title: String(title || '').trim().slice(0, 150),
    summary: summary ? String(summary).trim().slice(0, 600) : '',
    platforms: platforms || [],
    links: links || [],
    publish_at: publishAt || new Date().toISOString(),
    review: Boolean(review),
    card: null,
  };
  save({ seq: db.seq + 1, items: [...db.items, item] });
  return item;
}

/* The same post already waiting for another platform (owner,
 * 2026-11-26): LinkedIn and X often carry one post at one time, and
 * a second entry lost LinkedIn. Same title, same minute, no card yet. */
const sameTitle = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
function twin({ title, publishAt }) {
  const at = Date.parse(publishAt || '');
  if (!title || Number.isNaN(at)) return null;
  return load().items.find((p) => !p.card && sameTitle(p.title, title) && Math.abs(Date.parse(p.publish_at) - at) < 60_000) || null;
}

function get(id) {
  const item = load().items.find((p) => p.id === String(id));
  if (!item) throw new Error(`${id} is not waiting here (see srlink due --upcoming)`);
  return item;
}

function update(id, patch) {
  const db = load();
  const item = { ...get(id), ...patch };
  save({ ...db, items: db.items.map((p) => (p.id === item.id ? item : p)) });
  return item;
}

function remove(id) {
  const db = load();
  get(id);
  save({ ...db, items: db.items.filter((p) => p.id !== String(id)) });
}

/* ------------------------------------------------------------
 *  Views
 * ------------------------------------------------------------ */
const out = (now = Date.now()) => items(now).filter((p) => Date.parse(p.publish_at) <= now);
const upcoming = (now = Date.now()) => items(now).filter((p) => Date.parse(p.publish_at) > now);
const needsBrowser = (p) => p.platforms.length > 0;
const toCheck = (now = Date.now()) => out(now).filter((p) => !p.next_check || Date.parse(p.next_check) <= now);

/* It was just looked for: the next look is later than the last one. */
function checked(id, now = Date.now()) {
  const checks = get(id).checks || 0;
  return update(id, { checks: checks + 1, next_check: new Date(now + delayMs(checks)).toISOString() });
}

module.exports = { FILE, isLocal, delayMs, add, twin, get, update, remove, items, out, upcoming, needsBrowser, toCheck, checked, FIRST_MS, MAX_MS };
