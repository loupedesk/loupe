const test = require('node:test'), assert = require('node:assert');
const { stepFor } = require('../hush-setup-steps');

test('hush guide: the lit step follows the page and the events, never ahead of them', () => {
  assert.deepStrictEqual(stepFor('https://discord.com/login'), { cur: 0, done: 0, running: false });
  assert.deepStrictEqual(stepFor('https://discord.com/developers/applications'), { cur: 0, done: 0, running: false }); // a logged-out portal sits here too
  assert.deepStrictEqual(stepFor('https://discord.com/developers/applications/123/information'), { cur: 2, done: 2, running: false });
  assert.strictEqual(stepFor('https://discord.com/developers/applications/123/oauth2').cur, 2);
  assert.strictEqual(stepFor('', {}).cur, 0);
  assert.deepStrictEqual(stepFor('https://discord.com/developers/applications/1/oauth2', { id: true }), { cur: 4, done: 4, running: false });
  assert.deepStrictEqual(stepFor('', { id: true, secret: true }), { cur: 5, done: 5, running: false });
  assert.strictEqual(stepFor('', { saved: true }).running, false);
  assert.strictEqual(stepFor('', { saved: true, running: true }).running, true);
});
