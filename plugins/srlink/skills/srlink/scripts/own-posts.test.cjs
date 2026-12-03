// ============================================================
//  own-posts.cjs -- when the hand-posted check is due, which pages
//  it names, and that it is not asked twice in a row.
// ============================================================

const test = require('node:test');
const assert = require('node:assert/strict');
const own = require('./own-posts.cjs');

const NOW = Date.parse('2026-11-24T18:00:00Z');
const back = (ms) => new Date(NOW - ms).toISOString();

function fake(cfg) {
  return { cfg: () => cfg, loadConfig: () => cfg, saveConfig: (c) => { cfg = c; }, mine: async () => cfg.mine || [] };
}

test('due: never checked; three hours after a check; not within an hour of asking', () => {
  assert.equal(own.due({}, NOW), true);
  assert.equal(own.due({ ownPostsCheckedAt: back(own.CHECK_MS - 1000) }, NOW), false);
  assert.equal(own.due({ ownPostsCheckedAt: back(own.CHECK_MS + 1000) }, NOW), true);
  assert.equal(own.due({ ownPostsAskedAt: back(60 * 1000) }, NOW), false);
});

test('pages: only platforms with a handle; X uses the handle; Rednote uses Note Management', () => {
  assert.deepEqual(own.pages({ linkedin: 'bill', x: '@SiliconRoshi', youtube: '@x', xiaohongshu: 'g19017228' }), [
    ['linkedin', 'https://www.linkedin.com/in/me/recent-activity/all/'],
    ['x', 'https://x.com/SiliconRoshi'],
    ['xiaohongshu', 'https://creator.xiaohongshu.com/new/note-manager'],
  ]);
  assert.deepEqual(own.pages({}), []);
});

test('reminder: once, then quiet; nothing without a login or a platform', async () => {
  const s = fake({ token: 't', handles: { youtube: 'x' }, mine: [{ links: [{ platform: 'linkedin', url: 'u' }] }] });
  const lines = await own.reminder(s, '/x/srlink.cjs', NOW);
  assert.match(lines.join('\n'), /recent-activity/);
  assert.match(lines.join('\n'), /own-checked/);
  assert.deepEqual(await own.reminder(s, '/x/srlink.cjs', NOW + 1000), []);
  assert.deepEqual(await own.reminder(fake({ handles: { linkedin: 'b' } }), '/x', NOW), []);
  assert.deepEqual(await own.reminder(fake({ token: 't', handles: {} }), '/x', NOW), []);
  own.checked(s);
  assert.ok(s.cfg().ownPostsCheckedAt);
});

test('note: without a browser tool, ask for links instead of skipping; Rednote share link rules', () => {
  const text = own.noteText(own.pages({ x: 'daisy', xiaohongshu: 'g1' }), '/x/srlink.cjs').join('\n');
  assert.doesNotMatch(text, /skip silently;|otherwise skip/);
  assert.match(text, /Did you post on X \/ Rednote recently\? Paste the link/);
  assert.match(text, /share arrow, Copy Link/);
  assert.match(text, /--publish-at/);
});
