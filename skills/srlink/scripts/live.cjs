// ============================================================
//  live.cjs -- a scheduled post just went live and its URL is in
//  front of the AI (owner, 2026-11-27: Bill adds a first comment on
//  every LinkedIn and X post right after it goes out, on the post's
//  own page). `srlink live --link <platform>=<url>` finds the card
//  waiting for that platform and fills it; no card id needed.
//
//  Which card: every card still waiting on that platform (SRlink's
//  due and upcoming lists, plus older w<N> entries on this machine),
//  the one whose time is nearest the post's real time. LinkedIn
//  activity ids and X status ids carry the time (id >> 22 = ms; X
//  adds its epoch). A card more than WINDOW_DAYS away is not it.
// ============================================================

const WINDOW_DAYS = 3;
const X_EPOCH = 1288834974657n;

/* The post's own publish time from its id, or null. */
function timeOf(platform, url) {
  const li = String(url).match(/activity[:-](\d{15,})/);
  if (platform === 'linkedin' && li) return Number(BigInt(li[1]) >> 22n);
  const x = String(url).match(/\/status(?:es)?\/(\d{15,})/);
  if (platform === 'x' && x) return Number((BigInt(x[1]) >> 22n) + X_EPOCH);
  return null;
}

const at = (s) => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${String(s).replace(' ', 'T')}Z`);

/* The waiting card for this platform nearest `when`, or null. */
function pick(cards, platform, when) {
  const near = cards
    .filter((c) => (c.platforms || []).includes(platform) && Math.abs(at(c.publish_at) - when) <= WINDOW_DAYS * 86400_000)
    .sort((a, b) => Math.abs(at(a.publish_at) - when) - Math.abs(at(b.publish_at) - when));
  return near[0] || null;
}

module.exports = { timeOf, pick, at, WINDOW_DAYS };
