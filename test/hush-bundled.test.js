// Hush inside LOUPE: a bundled copy is used as is, never downloaded; without one the download path is unchanged
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { create, bundledVersion } = require('../hush');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hush-bundled-'));
const offline = calls => async () => { calls.push(1); throw new Error('offline'); };

test('a bundled Hush is used without any download, install or update check', async () => {
  const dir = tmp(), res = tmp(), calls = [], phases = [];
  const bundled = path.join(res, 'Hush.exe'); fs.writeFileSync(bundled, 'not run');
  // held() true: start() stops at "standalone", so no process is spawned
  const h = create({ dir, bundled, bundledVersion: '1.8.1', held: () => true, onChange: s => phases.push(s.phase), get: offline(calls) });
  assert.strictEqual(h.state().version, '1.8.1');
  await h.enable();
  assert.ok(!phases.includes('installing') && h.state().phase === 'standalone');
  await h.update(true);
  assert.strictEqual(h.state().note, 'Hush 1.8.1 is up to date');
  assert.deepStrictEqual(calls, []); // get() never called
  assert.deepStrictEqual(fs.readdirSync(dir), []); // nothing downloaded or written beside it
  await h.disable();
});

test('a bundled path that does not exist falls back to the download path', async () => {
  const dir = tmp(), calls = [];
  const h = create({ dir, bundled: path.join(dir, 'missing', 'Hush.exe'), bundledVersion: '9.9.9', get: offline(calls), onChange() {} });
  assert.ok(!h.state().version); // not the bundled version
  await h.enable();
  assert.strictEqual(calls.length, 1); // it asked GitHub
  assert.strictEqual(h.state().phase, 'failed');
  await h.disable();
});

test('bundledVersion reads VERSION.txt beside Hush.exe, or VERSION from hush.py, else empty', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'VERSION.txt'), '1.8.1\n');
  assert.strictEqual(bundledVersion(path.join(d, 'Hush.exe')), '1.8.1');
  fs.writeFileSync(path.join(d, 'hush.py'), 'import sys\nVERSION = "2.0.3"\n');
  assert.strictEqual(bundledVersion(path.join(d, 'hush.py')), '2.0.3');
  assert.strictEqual(bundledVersion(path.join(tmp(), 'Hush.exe')), '');
});
