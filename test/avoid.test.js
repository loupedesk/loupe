const test = require('node:test');
const assert = require('node:assert');
const { overlaps, clearSpot, cornerSteps, steady } = require('../avoid');

test('nothing under the island: it stays home', () => {
  assert.strictEqual(clearSpot({ home: 1100, w: 300, lo: 0, hi: 2560, runs: [] }), 1100);
  assert.strictEqual(clearSpot({ home: 1100, w: 300, lo: 0, hi: 2560, runs: [[0, 200], [2400, 2560]] }), 1100);
});

test('a control under it: the nearest clear side wins', () => {
  // a search field 1000..1500: past its right end is 208 px away, before its left end 608 px
  assert.strictEqual(clearSpot({ home: 1300, w: 300, lo: 0, hi: 2560, runs: [[1000, 1500]] }), 1508);
  // tabs from 0 to 1350: the first spot past them
  assert.strictEqual(clearSpot({ home: 1100, w: 300, lo: 0, hi: 2560, runs: [[0, 300], [300, 700], [700, 1350]] }), 1358);
});

test('a gap between two controls is used only when the island fits it', () => {
  const runs = [[0, 1000], [1400, 2560]];
  assert.strictEqual(clearSpot({ home: 1100, w: 300, lo: 0, hi: 2560, runs }), 1092);
  assert.strictEqual(clearSpot({ home: 1100, w: 500, lo: 0, hi: 2560, runs }), null); // no room: stay put
});

test('lo and hi keep it on screen', () => {
  assert.strictEqual(clearSpot({ home: 100, w: 300, lo: 50, hi: 2560, runs: [[120, 600]] }), 608);
  assert.strictEqual(clearSpot({ home: 2200, w: 300, lo: 0, hi: 2400, runs: [[2000, 2400]] }), 1692);
});

test('overlaps counts the gap', () => {
  assert.ok(!overlaps(0, 100, [[105, 200]]));
  assert.ok(overlaps(0, 100, [[105, 200]], 8));
});

test('corner steps go up first, nearest first', () => {
  const s = cornerSteps(40, 2, 2);
  assert.deepStrictEqual(s, [[0, 0], [0, -40], [0, -80], [-40, 0], [-80, 0]]);
});

test('a rect still morphing is never sampled', () => {
  const b = steady(600), open = { x: 372, y: 215, w: 388, h: 245 }, pill = { x: 472, y: 420, w: 288, h: 40 };
  b.set(open, 0); // the panel's size, the first rect sent as it starts to close
  assert.strictEqual(b.get(300), null);
  for (let t = 16; t <= 440; t += 16) b.set({ ...pill, h: 40 + (440 - t) / 2 }, t); // shrinking, every frame
  b.set(pill, 440);
  assert.strictEqual(b.get(900), null); // settled only 460 ms ago
  assert.deepStrictEqual(b.get(1040), pill);
  const got = b.get(1040);
  b.set({ ...pill }, 1100); // the same rect again keeps its age, and is the same object (main.js under() compares them)
  assert.strictEqual(b.get(1100), got);
  b.set(null, 1200); // open again: nothing to sample
  assert.strictEqual(b.get(5000), null);
});
