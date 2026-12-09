// ============================================================
// ask.cjs -- which platforms my followers are asked to comment on
// (owner, 2026-12-03: many platforms overwhelm followers; "only
// LinkedIn and YouTube for me"). Same setting as srlink.siliconroshi.ai
// Account > "Where your followers comment".
//
//   srlink ask                      show the setting
//   srlink ask linkedin youtube     only these platforms
//   srlink ask all                  every platform again
//
// Followers' feeds and new-post alerts show only these links; a post
// on none of them stays out of their feed. My own feed shows all.
// ============================================================
'use strict';

const ALIASES = { rednote: 'xiaohongshu', xhs: 'xiaohongshu', fb: 'facebook', ig: 'instagram', yt: 'youtube', twitter: 'x' };
const PLATFORMS = ['youtube', 'xiaohongshu', 'linkedin', 'x', 'tiktok', 'instagram', 'facebook', 'reddit'];

// Words -> the list to send ("all" / nothing picked -> "all").
function parse(words) {
  const picked = words.flatMap((w) => String(w).split(',')).map((w) => w.trim().toLowerCase()).filter(Boolean)
    .map((w) => ALIASES[w] || w);
  if (!picked.length || picked.includes('all')) return 'all';
  const bad = picked.filter((p) => !PLATFORMS.includes(p));
  if (bad.length) throw new Error(`unknown platform: ${bad.join(', ')} (use: ${PLATFORMS.join(', ')}, or all)`);
  return [...new Set(picked)];
}

function describe(list) {
  return { comment_platforms: list || 'all', meaning: list ? `followers comment only on: ${list.join(', ')}` : 'followers comment on every platform' };
}

async function run(srlink, words) {
  const body = words.length ? { comment_platforms: parse(words) } : null;
  const r = body
    ? await srlink.api('POST', '/api/srlink/creator', body, srlink.authed())
    : await srlink.api('GET', '/api/srlink/creator', null, srlink.authed());
  if (!r.ok) throw new Error(`ask failed: ${r.status} ${r.data.error || ''}`);
  return describe(r.data.comment_platforms || null);
}

module.exports = { run, parse, describe, PLATFORMS };
