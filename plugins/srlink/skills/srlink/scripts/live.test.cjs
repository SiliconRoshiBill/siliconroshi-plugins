// live.cjs: the card waiting for a post that just went live.
const test = require('node:test');
const assert = require('node:assert/strict');
const { timeOf, pick } = require('./live.cjs');
const { detectPublished, publishedNote } = require('./hook.cjs');

test('post ids carry their publish time', () => {
  assert.equal(new Date(timeOf('linkedin', 'https://www.linkedin.com/feed/update/urn:li:activity:7528836626521739264/')).toISOString(), '2026-11-18T15:08:50.783Z');
  assert.equal(new Date(timeOf('x', 'https://x.com/SiliconRoshi/status/1862000000000000000')).getUTCFullYear(), 2024);
  assert.equal(timeOf('xiaohongshu', 'https://xhslink.com/a/b'), null);
});

test('the card on that platform nearest the real time; Rednote at 7 PM is not the LinkedIn 9 AM one', () => {
  const when = Date.parse('2026-11-27T17:01:00Z');
  const cards = [
    { id: 'w4', title: 'red', platforms: ['xiaohongshu'], publish_at: '2026-11-28T03:00:00Z' },
    { id: 12, title: 'today', platforms: ['linkedin', 'x'], publish_at: '2026-11-27 17:00:00' },
    { id: 9, title: 'yesterday', platforms: ['linkedin'], publish_at: '2026-11-26 17:00:00' },
    { id: 3, title: 'old', platforms: ['linkedin'], publish_at: '2026-11-10 17:00:00' },
  ];
  assert.equal(pick(cards, 'linkedin', when).id, 12);
  assert.equal(pick(cards, 'x', when).id, 12);
  assert.equal(pick(cards, 'xiaohongshu', when).id, 'w4');
  assert.equal(pick([cards[3]], 'linkedin', when), null);
});

test('hook: an X reply on a post page is a comment, pointing at live with the parent', () => {
  const p = detectPublished('mcp__claude-in-chrome__computer', '{"url":"https://x.com/SiliconRoshi/status/1862000000000000000"}', 'Your post was sent');
  assert.equal(p.reply, true);
  const note = publishedNote(p, '/x/srlink.cjs');
  assert.match(note, /never a post/);
  assert.match(note, /live --link x=/);
  assert.equal(detectPublished('mcp__claude-in-chrome__computer', '{"url":"https://x.com/home"}', 'Your post was sent').reply, undefined);
});
