'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { help, COMMANDS, TUTORIALS } = require('./help.cjs');

test('overview lists every command, the ask command, and where to learn more', () => {
  const text = help();
  for (const [, cmds] of COMMANDS) for (const [name] of cmds) assert.match(text, new RegExp(`\\n  ${name} `));
  assert.match(text, /Usage:\n  srlink <command>/);
  assert.match(text, /srlink help tutorials/);
});

test('help <command> gives usage and examples; tutorials lists every guide in both languages', () => {
  assert.match(help('ask'), /^Usage: srlink ask \[PLATFORM/);
  assert.match(help('ask'), /srlink ask linkedin youtube/);
  const t = help('tutorials');
  assert.strictEqual(t.split('https://srlink.siliconroshi.ai/').length - 1, TUTORIALS.length * 2 + 1);
  assert.match(t, /选关注者在哪些平台评论/);
  assert.strictEqual(help('nope'), help());
});
