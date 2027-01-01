const test = require('node:test');
const assert = require('node:assert');
const { gate } = require('../scripts/gate');

const git = status => args => args[0] === 'status' ? status : 'abc123\n';

test('release gate: stops on uncommitted files or failing tests, else returns the commit', () => {
  let ran = 0;
  assert.equal(gate(git(''), () => ran++), 'abc123');
  assert.equal(gate(git(' M HANDOFF.md\n M HANDOFF-x.md\n'), () => ran++), 'abc123');
  assert.throws(() => gate(git(' M main.js\n'), () => ran++), /commit these first[\s\S]*main\.js/);
  assert.equal(ran, 2); // a dirty tree stops before the tests
  assert.throws(() => gate(git(''), () => { throw new Error('tests failed'); }), /tests failed/);
});
