const test = require('node:test');
const assert = require('node:assert/strict');
const { detectPosts, recordFor } = require('./hook.cjs');

test('detectPosts: finds new post links from each platform in tool output', () => {
  const out = 'done https://youtu.be/abcdefghijk and https://www.xiaohongshu.com/explore/0123456789abcdef01234567 ' +
    'https://www.linkedin.com/feed/update/urn:li:activity:7123456789 https://x.com/bill/status/123456';
  assert.deepEqual(detectPosts('', out).map((p) => p.platform), ['youtube', 'rednote', 'linkedin', 'x']);
});

test('detectPosts: a link that was in the tool input (just viewed) is not a new post', () => {
  const url = 'https://www.youtube.com/watch?v=abcdefghijk';
  assert.deepEqual(detectPosts(`{"url":"${url}"}`, `navigated to ${url}`), []);
});

test('detectPosts: ignores channel pages and duplicates', () => {
  const out = 'https://www.youtube.com/@SiliconRoshi https://youtu.be/abcdefghijk https://youtu.be/abcdefghijk';
  assert.equal(detectPosts('', out).length, 1);
});

test('recordFor: finds title and schedule in JSON printed by any uploader, whatever its key names', () => {
  const url = 'https://youtu.be/abcdefghijk';
  const out = `done {"result":{"video_url":"${url}","name":"My talk","scheduled_at":"2026-11-01T19:00:00-07:00"}}`;
  assert.deepEqual(recordFor(out, url), { title: 'My talk', publishAt: '2026-11-01T19:00:00-07:00', label: '2026-11-01T19:00:00-07:00' });
});

test('recordFor: a bare link with no structured record returns null (Claude fills the title)', () => {
  assert.equal(recordFor('posted https://x.com/a/status/1', 'https://x.com/a/status/1'), null);
});

test('recordFor: JSON printed inside a tool envelope is still read', () => {
  const url = 'https://youtu.be/abcdefghijk';
  const out = `{"stdout":"{"url":"${url}","title":"Printed"}"}`;
  assert.equal(recordFor(out, url).title, 'Printed');
});

test('detectPosts: TikTok videos (full and short links) and Instagram posts and reels', () => {
  const out = 'https://www.tiktok.com/@bill.wu/video/7430000000000000000 https://vm.tiktok.com/ZMabc123 ' +
    'https://www.instagram.com/p/DAbCdEfGhIj/ https://www.instagram.com/reel/DAbCdEfGhIk/';
  assert.deepEqual(detectPosts('', out).map((p) => p.platform), ['tiktok', 'tiktok', 'instagram', 'instagram']);
});

test('detectPosts: Reddit posts (full, share and short links)', () => {
  const out = 'https://www.reddit.com/r/ClaudeAI/comments/1abc2de/my_agent/ https://www.reddit.com/r/ClaudeAI/s/AbCdEf12 https://redd.it/1abc2df';
  assert.deepEqual(detectPosts('', out).map((p) => p.platform), ['reddit', 'reddit', 'reddit']);
});

test('detectPosts: Facebook posts, reels, videos and share links', () => {
  const out = 'https://www.facebook.com/bill.wu/posts/pfbid02AbC https://www.facebook.com/share/p/1AbCdEf/ ' +
    'https://www.facebook.com/reel/123456789 https://fb.watch/abcDEF/';
  assert.deepEqual(detectPosts('', out).map((p) => p.platform), ['facebook', 'facebook', 'facebook', 'facebook']);
  assert.deepEqual(detectPosts('', 'https://www.facebook.com/bill.wu https://www.facebook.com/groups/123'), []);
});

test('detectPosts: TikTok, Instagram and Reddit profile pages are not posts', () => {
  assert.deepEqual(detectPosts('', 'https://www.tiktok.com/@bill.wu https://www.instagram.com/billwu/ https://www.reddit.com/user/billwu/ https://www.reddit.com/r/ClaudeAI/'), []);
});

test('detectPosts: rednote.com note links count as rednote', () => {
  assert.equal(detectPosts('', 'https://www.rednote.com/explore/0123456789abcdef01234567')[0].platform, 'rednote');
});

test('detectPosts: a bare /<own handle>/status/<id> path from a Chrome page counts as the user\'s X post', () => {
  const out = '- ref_107: link "5 seconds ago" (href="/SiliconRoshi/status/2114306353309311320")';
  assert.deepEqual(detectPosts('', out, { x: 'siliconroshi' }),
    [{ url: 'https://x.com/SiliconRoshi/status/2114306353309311320', platform: 'x' }]);
});

test('detectPosts: bare status paths of other accounts, or with no X handle saved, are ignored', () => {
  const out = 'href="/otheruser/status/2000000000000000001" href="/SiliconRoshi/status/1"';
  assert.equal(detectPosts('', out, { x: 'someoneelse' }).length, 0);
  assert.equal(detectPosts('', out).length, 0);
});

test('handle: on by default once logged in; silent before login and after auto-share off', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-test-'));
  process.env.SRLINK_HOME = home;
  for (const k of Object.keys(require.cache)) if (/srlink\.cjs$|hook\.cjs$/.test(k)) delete require.cache[k];
  const hook = require('./hook.cjs');
  const event = { tool_input: {}, tool_response: { stdout: 'published https://youtu.be/abcdefghijk' } };
  assert.equal(await hook.handle(event), null);                       /* no config: silent */
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ autoShare: true }));
  assert.match(await hook.handle(event), /not logged in/);
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ token: 't', autoShare: false }));
  assert.equal(await hook.handle(event), null);                       /* explicitly off */
  fs.rmSync(home, { recursive: true, force: true });
});

test('detectPosts: Rednote share links keep xsec_token; the bare twin of a tokened note is dropped', () => {
  const id = '6ad146700000000013033800';
  const shared = `https://www.rednote.com/discovery/item/${id}?source=webshare&xhsshare=pc_web&xsec_token=ABC=&xsec_source=pc_share`;
  const posts = detectPosts('', `opened https://www.rednote.com/discovery/item/${id} then copied ${shared}`);
  assert.deepEqual(posts.map((p) => p.url), [shared]);
});

test('shareNote: a 200 is reported as what it really was', () => {
  const { shareNote } = require('./hook.cjs');
  const s = { title: 'T' };
  assert.match(shareNote({ ok: true, id: 9 }, s, 'u'), /^Registered on SRlink: "T" u \(card #9\)/);
  assert.match(shareNote({ ok: true, id: 9, merged: true }, s, 'u'), /added to the existing card/);
  assert.match(shareNote({ ok: true, id: 9, existing: true }, s, 'u'), /^Already on SRlink/);
  assert.match(shareNote({ ok: true, id: 9, existing: true, deleted: true }, s, 'u'), /^Not registered on SRlink: .*deleted/);
});

test('handle: a failed share is not remembered as seen, so it retries next time', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-retry-'));
  process.env.SRLINK_HOME = home;
  for (const k of Object.keys(require.cache)) if (/srlink\.cjs$|hook\.cjs$|log\.cjs$/.test(k)) delete require.cache[k];
  const srlink = require('./srlink.cjs');
  const hook = require('./hook.cjs');
  srlink.saveConfig({ token: 't', handles: { x: 'someone' } });
  srlink.feed = async () => ({ posts: [] });
  const url = 'https://x.com/someone/status/123';
  const event = { tool_input: {}, tool_response: { stdout: JSON.stringify({ title: 'My post', url }) } };

  srlink.share = async () => { throw new Error('share failed: 500 boom'); };
  assert.match(await hook.handle(event), /share failed .*Not registered/);
  assert.equal(fs.existsSync(path.join(home, 'seen.json')) && JSON.parse(fs.readFileSync(path.join(home, 'seen.json'))).includes(url), false);

  srlink.share = async () => ({ ok: true, id: 5 });
  assert.match(await hook.handle(event), /Registered on SRlink: "My post"/);
  assert.ok(JSON.parse(fs.readFileSync(path.join(home, 'seen.json'))).includes(url));
  assert.equal(await hook.handle(event), null);
});

test('handle: a browser tab list is not a publish record, and a masked token is not a post link', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  process.env.SRLINK_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-tab-'));
  for (const k of Object.keys(require.cache)) if (/srlink\.cjs$|hook\.cjs$|log\.cjs$/.test(k)) delete require.cache[k];
  const srlink = require('./srlink.cjs');
  const hook = require('./hook.cjs');
  srlink.saveConfig({ token: 't' });
  srlink.feed = async () => ({ posts: [] });
  let shared = 0;
  srlink.share = async () => { shared += 1; return { ok: true, id: 9 }; };
  const masked = 'https://www.xiaohongshu.com/explore/6b076a4c000000002a00c45c?xsec_token=REDACTED&xsec_source=pc_creatormng';
  assert.deepEqual(hook.detectPosts('', masked), []);
  const url = 'https://x.com/someone/status/456';
  const tabs = { tool_name: 'mcp__claude-in-chrome__tabs_context_mcp', tool_input: {}, tool_response: { stdout: JSON.stringify({ tabs: [{ tabId: 1, title: 'A post - X', url }] }) } };
  const note = await hook.handle(tabs);
  assert.equal(shared, 0);
  assert.match(note, /ONLY if it is the user's own post/);
  assert.match(note, /a comment means the post is out/);
  assert.match(note, /under someone else's post registers nothing/);
});

/* Owner 2026-11-08: a post that just went out with no link in sight. */
const { detectPublished, publishedNote } = require('./hook.cjs');

test('detectPublished: Rednote / LinkedIn / X success on their own pages, through the browser', () => {
  const chrome = 'mcp__claude-in-chrome__get_page_text';
  assert.deepEqual(detectPublished(chrome, '{}', 'Tab: https://creator.xiaohongshu.com/publish/publish 发布成功'), { platform: 'rednote', browser: true });
  assert.deepEqual(detectPublished(chrome, '{"url":"https://www.linkedin.com/feed/"}', 'Post successful. View post'), { platform: 'linkedin', browser: true });
  assert.deepEqual(detectPublished(chrome, '{}', 'https://x.com/home Your post was sent.'), { platform: 'x', browser: true });
});

test('detectPublished: needs both the platform page and the success words; other tools ask the user', () => {
  assert.equal(detectPublished('mcp__claude-in-chrome__find', '{}', '发布成功'), null);
  assert.equal(detectPublished('mcp__claude-in-chrome__find', '{}', 'https://creator.xiaohongshu.com/new/home'), null);
  assert.equal(detectPublished('mcp__claude-in-chrome__find', '{}', 'https://www.linkedin.com/feed/ Start a post'), null);
  assert.deepEqual(detectPublished('Bash', '{}', 'creator.xiaohongshu.com 发布成功'), { platform: 'rednote', browser: false });
});

test('publishedNote: through the browser, fetch the link (Rednote: Copy Link); otherwise ask the user', () => {
  const viaChrome = publishedNote({ platform: 'rednote', browser: true }, '/x/srlink.cjs');
  assert.match(viaChrome, /get the link yourself/);
  assert.match(viaChrome, /Copy Link/);
  assert.match(viaChrome, /ask the user for the link/);
  assert.match(viaChrome, /share --title .* --link rednote=<url>/);
  const other = publishedNote({ platform: 'linkedin', browser: false }, '/x/srlink.cjs');
  assert.match(other, /Ask the user for the post's link/);
  assert.doesNotMatch(other, /get the link yourself/);
});

/* Owner 2026-11-29: SRlink keeps no scheduled cards. */
test('handle: a scheduled post is not registered, and a "scheduled" page gets no note', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-sched-'));
  process.env.SRLINK_HOME = home;
  for (const k of Object.keys(require.cache)) if (/srlink\.cjs$|hook\.cjs$|log\.cjs$/.test(k)) delete require.cache[k];
  const srlink = require('./srlink.cjs');
  const hook = require('./hook.cjs');
  srlink.saveConfig({ token: 't', handles: { x: 'someone' } });
  srlink.feed = async () => ({ posts: [] });
  let shared = 0;
  srlink.share = async () => { shared += 1; return { ok: true, id: 1 }; };
  const url = 'https://x.com/someone/status/456';
  const later = new Date(Date.now() + 86400_000).toISOString();
  const event = { tool_input: {}, tool_response: { stdout: JSON.stringify({ title: 'Later', url, publishAt: later }) } };
  assert.match(await hook.handle(event), /Not registered: SRlink registers a post once it is out/);
  assert.equal(shared, 0);
  const page = { tool_name: 'mcp__claude-in-chrome__computer', tool_input: { url: 'https://www.linkedin.com/feed/' }, tool_response: 'Post scheduled for Nov 23, 9:00 AM' };
  assert.equal(await hook.handle(page), null);
  fs.rmSync(home, { recursive: true, force: true });
});

test('ownsChannel: only the user\'s own saved YouTube handle (bug 2026-12-03)', () => {
  const { ownsChannel } = require('./hook.cjs');
  assert.equal(ownsChannel('@siliconroshi', 'siliconroshi'), true);
  assert.equal(ownsChannel('@SiliconRoshi', '@siliconroshi'), true);
  assert.equal(ownsChannel('@TinaHuang1', 'siliconroshi'), false);
  assert.equal(ownsChannel('@siliconroshi', undefined), false);
  assert.equal(ownsChannel(null, 'siliconroshi'), false);
});

test('ownership: only the user\'s own handle is auto-registered, on every platform', () => {
  const { ownership } = require('./hook.cjs');
  const h = { x: 'SiliconRoshi', tiktok: '@bill', reddit: 'u/billw', instagram: 'bill.w', facebook: 'billwu', linkedin: 'bill-wu-siliconroshi' };
  const o = (platform, url) => ownership({ platform, url }, h);
  assert.equal(o('x', 'https://x.com/SiliconRoshi/status/1'), 'mine');
  assert.equal(o('x', 'https://x.com/elonmusk/status/1'), 'other');
  assert.equal(o('tiktok', 'https://www.tiktok.com/@bill/video/1'), 'mine');
  assert.equal(o('tiktok', 'https://www.tiktok.com/@someone/video/1'), 'other');
  assert.equal(o('reddit', 'https://www.reddit.com/user/billw/comments/abc'), 'mine');
  assert.equal(o('reddit', 'https://www.reddit.com/r/ai/comments/abc'), 'unknown');
  assert.equal(o('instagram', 'https://www.instagram.com/other/p/abc'), 'other');
  assert.equal(o('facebook', 'https://www.facebook.com/billwu/posts/1'), 'mine');
  assert.equal(o('linkedin', 'https://www.linkedin.com/posts/bill-wu-siliconroshi_ai-activity-1-xyz'), 'mine');
  assert.equal(o('linkedin', 'https://www.linkedin.com/posts/leogeng_ai-activity-1-xyz'), 'other');
  assert.equal(o('linkedin', 'https://www.linkedin.com/feed/update/urn:li:activity:1/'), 'unknown');
  assert.equal(o('rednote', 'https://xhslink.com/abc'), 'unknown');
  assert.equal(ownership({ platform: 'x', url: 'https://x.com/a/status/1' }, {}), 'unknown');
});
