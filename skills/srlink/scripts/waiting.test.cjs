// ============================================================
//  waiting: a post that is not out yet (scheduled, or under the
//  platform's review) waits on this machine and reaches SRlink
//  only once it is published (owner, 2026-11-22).
// ============================================================
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'srlink-waiting-'));
process.env.SRLINK_HOME = home;
const waiting = require('./waiting.cjs');
const srlink = require('./srlink.cjs');
const due = require('./due.cjs');
const { handle } = require('./hook.cjs');

const HOUR = 3600_000;
const at = (ms) => new Date(Date.now() + ms).toISOString();
const reset = () => fs.rmSync(waiting.FILE, { force: true });
const event = { tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: { stdout: 'a.txt' } };

test('notOutYet: a pending link, a future time or a review all wait; a published post does not', () => {
  const link = [{ platform: 'rednote', url: 'https://xhslink.com/a/b' }];
  assert.equal(srlink.notOutYet({ links: link, publishAt: at(-HOUR) }), false);
  assert.equal(srlink.notOutYet({ links: link }), false);
  assert.equal(srlink.notOutYet({ links: link, publishAt: at(HOUR) }), true);
  assert.equal(srlink.notOutYet({ links: link, review: true }), true);
  assert.equal(srlink.notOutYet({ links: [{ platform: 'x', url: 'pending' }] }), true);
});

test('wait: nothing is sent to SRlink; the post is kept here with its platforms', () => {
  reset();
  const r = srlink.wait({ title: 'Tuned resume', summary: 'One resume per job.', publishAt: at(HOUR),
    links: [{ platform: 'rednote', url: 'pending' }, { platform: 'youtube', url: 'https://youtu.be/abcdefghijk' }] });
  assert.equal(r.waiting, 'w1');
  const [item] = waiting.upcoming();
  assert.deepEqual(item.platforms, ['xiaohongshu']);
  assert.deepEqual(item.links, [{ platform: 'youtube', url: 'https://youtu.be/abcdefghijk' }]);
  assert.deepEqual(waiting.out(), []);                      /* not due before its time */
});

test('a review is a schedule whose time is now: due at once, repeated every 5 minutes', () => {
  reset();
  const r = srlink.wait({ title: 'MV in 100 minutes', links: [{ platform: 'rednote', url: 'pending' }], review: true });
  const [item] = waiting.out();
  assert.equal(item.id, r.waiting);
  assert.equal(waiting.everyMs(item), 5 * 60_000);
  assert.equal(waiting.everyMs({ review: false }), HOUR);
  const text = due.steps(item, 'xiaohongshu', {}, (t) => t);
  assert.match(text, /Note Management/);
  assert.match(text, /审核中.*do nothing/);
  assert.match(text, new RegExp(`share --into ${item.id} .*--link xiaohongshu=<url>`));
  assert.match(text, new RegExp(`due --missing ${item.id}`));
});

test('hook: a post under review is mentioned now and not again within 5 minutes', async () => {
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ token: 't', autoShare: true }));
  fs.writeFileSync(path.join(home, 'due.json'), JSON.stringify({ checked_at: new Date().toISOString(), due: [] }));
  const first = await handle(event);
  assert.match(first, /w\d+ "MV in 100 minutes" on xiaohongshu \(under review since/);
  assert.match(first, /due --steps/);
  assert.equal(await handle(event), null);
});

test('reschedule and cancel work on the waiting list', async () => {
  reset();
  const { waiting: id } = srlink.wait({ title: 'T', links: [{ platform: 'x', url: 'pending' }], publishAt: at(-HOUR) });
  assert.equal(waiting.out().length, 1);
  waiting.update(id, { publish_at: at(HOUR) });
  assert.equal(waiting.out().length, 0);
  waiting.remove(id);
  assert.deepEqual(waiting.items(), []);
  assert.throws(() => waiting.get(id), /is not waiting here/);
});

test('a waiting post is dropped 3 days after its time', () => {
  reset();
  srlink.wait({ title: 'Old', links: [{ platform: 'x', url: 'pending' }], publishAt: at(-73 * HOUR) });
  assert.deepEqual(waiting.items(), []);
});
