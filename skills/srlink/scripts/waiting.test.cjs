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
const { handle, dueReminder } = require('./hook.cjs');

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

test('one post on LinkedIn and X at the same time is one waiting entry', async () => {
  reset();
  const x = srlink.wait({ title: 'Delete my rules', publishAt: at(HOUR), links: [{ platform: 'x', url: 'pending' }] });
  const li = srlink.wait({ title: 'delete my rules ', publishAt: at(HOUR), links: [{ platform: 'linkedin', url: 'pending' }] });
  assert.equal(li.waiting, x.waiting);
  assert.equal(li.joined, true);
  assert.deepEqual(waiting.get(x.waiting).platforms, ['x', 'linkedin']);
  const other = srlink.wait({ title: 'Delete my rules', publishAt: at(2 * HOUR), links: [{ platform: 'x', url: 'pending' }] });
  assert.notEqual(other.waiting, x.waiting);                  /* another time is another post */
  const r = await srlink.shareWaiting(other.waiting, { links: [{ platform: 'rednote', url: 'pending' }] });
  assert.equal(r.waiting, other.waiting);                     /* adding a platform sends nothing */
  assert.deepEqual(waiting.get(other.waiting).platforms, ['x', 'xiaohongshu']);
});

test('a review is a schedule whose time is now: due at once, then at doubling, uneven waits', () => {
  reset();
  const r = srlink.wait({ title: 'MV in 100 minutes', links: [{ platform: 'rednote', url: 'pending' }], review: true });
  const [item] = waiting.out();
  assert.equal(item.id, r.waiting);
  assert.deepEqual([0, 1, 2, 3, 4, 9].map((n) => waiting.delayMs(n, 0.5) / 60_000), [5, 10, 20, 40, 60, 60]);
  assert.equal(waiting.delayMs(0, 0), 4 * 60_000);                     /* 20% early ... */
  assert.equal(waiting.delayMs(9, 1), 72 * 60_000);                    /* ... to 20% late */
  const text = due.steps(item, 'xiaohongshu', {}, (t) => t);
  assert.match(text, /Note Management/);
  assert.match(text, /审核中.*do nothing/);
  assert.match(text, new RegExp(`share --into ${item.id} .*--link xiaohongshu=<url>`));
  assert.match(text, new RegExp(`due --missing ${item.id}`));
});

test('hook: a post under review is mentioned once per look; the mention moves the next look out', async () => {
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ token: 't', autoShare: true }));
  fs.writeFileSync(path.join(home, 'due.json'), JSON.stringify({ checked_at: new Date().toISOString(), due: [] }));
  const first = await handle(event);
  assert.match(first, /w\d+ "MV in 100 minutes" on xiaohongshu \(under review since/);
  assert.match(first, /due --steps/);
  assert.equal(await handle(event), null);
  assert.deepEqual(waiting.toCheck(), []);                             /* handed out = looked: not before its next look */
  const [item] = waiting.out();
  const next = Date.parse(item.next_check);
  assert.ok(next - Date.now() >= 4 * 60_000 - 1000 && next - Date.now() <= 6 * 60_000);
  assert.doesNotMatch(srlink.nextLook([item]), /undefined/);
  assert.equal(waiting.get(item.id).next_check, item.next_check);      /* due --steps right after does not push it back twice */
  assert.equal(waiting.toCheck(next + 1).length, 1);                   /* a session that dropped the note: it comes up again */
  const later = Date.parse(waiting.checked(item.id, next).next_check) - next;
  assert.ok(later >= 8 * 60_000 && later <= 12 * 60_000);              /* doubled */
});

test('session start: a post that should be out is brought up once, like the hook does', async () => {
  reset();
  fs.rmSync(path.join(home, 'seen.json'), { force: true });           /* ids start over with the list */
  srlink.wait({ title: 'Out at nine', links: [{ platform: 'linkedin', url: 'pending' }], publishAt: at(-HOUR) });
  assert.match(await dueReminder(srlink), /"Out at nine" on linkedin \(scheduled/);
  assert.equal(await dueReminder(srlink), null);
  assert.equal(await handle(event), null);                             /* the hook does not repeat it */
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
