// ZLEEP quiet: LOUPE mutes its cues only while ZLEEP's marker names a live process (zleep.js)
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { markerPath, active } = require('../zleep');

test('markerPath: under LOCALAPPDATA, none without it', () => {
  assert.strictEqual(markerPath({ LOCALAPPDATA: 'C:\\L' }), path.join('C:\\L', 'ZLEEP', 'active'));
  assert.strictEqual(markerPath({}), null);
});

test('active: a live PID mutes, a dead or bad one does not, no file does not', () => {
  const read = text => () => text, none = () => { throw Object.assign(new Error('nope'), { code: 'ENOENT' }); };
  assert.strictEqual(active('f', { read: read('4242\r\n'), alive: pid => pid === 4242 }), true);
  assert.strictEqual(active('f', { read: read('4242'), alive: () => false }), false); // ZLEEP crashed, file left behind
  for (const t of ['', 'abc', '-3', '0']) assert.strictEqual(active('f', { read: read(t), alive: () => true }), false, `text=${t}`);
  assert.strictEqual(active('f', { read: none, alive: () => true }), false);
  assert.strictEqual(active(null), false);
});

test('active: this process counts as alive, a made-up PID does not', () => {
  assert.strictEqual(active('f', { read: () => String(process.pid) }), true);
  assert.strictEqual(active('f', { read: () => '999999999' }), false);
});
