// orb.js: three dots for every state, finite, with the inks DESIGN.md sets
const { test } = require('node:test');
const assert = require('node:assert');

test('markDots', async () => {
  const { markDots, blendDots } = await import('../orb.js');
  const states = ['idle', 'think', 'work', 'need', 'done', 'err', 'listen', 'polish', 'noaudio', 'edit'];
  for (const s of states) for (const t of [0, 0.37, 5]) {
    const d = markDots(s, t, { lv: 0.8, drift: 0.5, ts: t });
    assert.equal(d.length, 3, s);
    for (const p of d) for (const v of [p.x, p.y, p.r, p.h, p.w, p.a]) assert.ok(Number.isFinite(v), `${s} ${t}`);
  }
  assert.deepEqual(markDots('idle').map(d => d.ink), ['white', 'white', 'white']); // no cyan centre (2026-12-10)
  assert.deepEqual(markDots('need').map(d => d.ink), ['cyan', 'cyan', 'cyan']);
  assert.equal(markDots('err')[1].ink, 'red');
  assert.ok(markDots('noaudio').every(d => d.ink === 'red'));
  assert.ok(markDots('listen', 1, { lv: 1 })[1].h > markDots('listen', 1, { lv: 0.1 })[1].h); // louder, taller bar
  const a = markDots('idle'), b = markDots('work', 0.2);
  assert.deepEqual(blendDots(a, b, 0).map(d => d.x), a.map(d => d.x));
  assert.deepEqual(blendDots(a, b, 1).map(d => d.y), b.map(d => d.y));
});
