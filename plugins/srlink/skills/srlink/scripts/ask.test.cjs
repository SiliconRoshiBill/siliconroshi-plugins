'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parse, describe, run } = require('./ask.cjs');

test('parse: names, aliases, commas, all', () => {
  assert.deepStrictEqual(parse(['LinkedIn', 'yt']), ['linkedin', 'youtube']);
  assert.deepStrictEqual(parse(['rednote,fb']), ['xiaohongshu', 'facebook']);
  assert.strictEqual(parse(['all']), 'all');
  assert.throws(() => parse(['myspace']), /unknown platform: myspace/);
});

test('run: no words reads, words save', async () => {
  const calls = [];
  const srlink = { authed: () => 't', api: async (m, route, body) => { calls.push([m, body]); return { ok: true, data: { comment_platforms: body ? body.comment_platforms : null } }; } };
  assert.strictEqual((await run(srlink, [])).comment_platforms, 'all');
  assert.deepStrictEqual((await run(srlink, ['linkedin', 'youtube'])).comment_platforms, ['linkedin', 'youtube']);
  assert.deepStrictEqual(calls, [['GET', null], ['POST', { comment_platforms: ['linkedin', 'youtube'] }]]);
  assert.match(describe(['linkedin']).meaning, /only on: linkedin/);
});
