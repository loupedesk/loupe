const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { move } = require('../hush.js');

test('move copies then deletes when rename throws EXDEV (#81)', t => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hush-move-')), a = path.join(d, 'Hush.exe.new'), b = path.join(d, 'Hush.exe');
  fs.writeFileSync(a, 'new'); fs.writeFileSync(b, 'old');
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' }); });
  move(a, b);
  assert.strictEqual(fs.readFileSync(b, 'utf8'), 'new');
  assert.strictEqual(fs.existsSync(a), false);
  t.mock.restoreAll();
  fs.rmSync(d, { recursive: true, force: true });
});

test('move passes other rename errors through', t => {
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); });
  assert.throws(() => move('a', 'b'), /busy/);
});
