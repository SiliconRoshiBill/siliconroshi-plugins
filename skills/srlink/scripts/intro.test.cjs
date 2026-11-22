// ============================================================
//  intro.cjs -- weekly check: when it is due, who is asked, and
//  what --set / --keep leave behind.
// ============================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const intro = require('./intro.cjs');

const NOW = Date.parse('2026-11-22T12:00:00Z');
const back = (ms) => new Date(NOW - ms).toISOString();

function fake(cfg, creator) {
  const calls = [];
  return {
    calls, cfg: () => cfg,
    loadConfig: () => cfg, saveConfig: (c) => { cfg = c; }, authed: () => 't',
    api: async (method, route, body) => { calls.push([method, route, body]); return { ok: true, status: 200, data: { ...creator, ...(body || {}) } }; },
  };
}

test('due: never checked; a week old; not within a day of the last ask', () => {
  assert.equal(intro.due({}, NOW), true);
  assert.equal(intro.due({ introCheckedAt: back(intro.WEEK_MS - 1000) }, NOW), false);
  assert.equal(intro.due({ introCheckedAt: back(intro.WEEK_MS + 1000) }, NOW), true);
  assert.equal(intro.due({ introAskedAt: back(3600 * 1000) }, NOW), false);
});

test('reminder: a creator gets the note once; a follower gets none', async () => {
  const s = fake({}, { intro: 'old words', has_post: true });
  const lines = await intro.reminder(s, '/x/srlink.cjs');
  assert.match(lines.join('\n'), /Current intro: "old words"/);
  assert.match(lines.join('\n'), /intro --keep/);
  assert.deepEqual(await intro.reminder(s, '/x/srlink.cjs'), []);
  assert.deepEqual(await intro.reminder(fake({}, { intro: null, has_post: false }), '/x'), []);
});

test('run: --set saves and stamps; --keep stamps without a request', async () => {
  const s = fake({}, { intro: 'old' });
  assert.deepEqual(await intro.run(s, { set: 'a new intro long enough to be saved here' }), { ok: true, intro: 'a new intro long enough to be saved here' });
  assert.deepEqual(s.calls[0], ['POST', '/api/srlink/creator', { intro: 'a new intro long enough to be saved here' }]);
  assert.ok(s.cfg().introCheckedAt);
  const k = fake({}, {});
  assert.deepEqual(await intro.run(k, { keep: true }), { ok: true, kept: true });
  assert.equal(k.calls.length, 0);
  assert.equal(intro.due(k.cfg()), false);
});
