const test = require('node:test');
const assert = require('node:assert');
const { notesFor } = require('../scripts/publish-release.js');

test('notesFor takes only that version\'s lines', () => {
  const log = '# Changelog\r\n\r\n## 0.3.22 (2026-12-14)\r\n\r\n- One\r\n- Two\r\n\r\n## 0.3.21 (2026-12-13)\r\n\r\n- Old\r\n';
  assert.strictEqual(notesFor(log, '0.3.22'), '- One\n- Two');
  assert.strictEqual(notesFor(log, '0.3.21'), '- Old');
  assert.strictEqual(notesFor(log, '0.3.2'), '');
});
