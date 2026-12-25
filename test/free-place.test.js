// Move island: where you put the corner card on Windows (islandcfg freeBox, islandAt, anchorAt, snapFree)
const test = require('node:test');
const assert = require('node:assert');
const { freeBox, islandAt, anchorAt, snapFree, cornerBox, cornerOff } = require('../islandcfg');

const bounds = { x: 0, y: 0, width: 2560, height: 1440 }, wa = { x: 0, y: 0, width: 2560, height: 1392 };
const W = 760, H = 460, S = { iw: 220, ih: 40 };

test('freeBox: bottom right side matches the dragged corner card it replaces', () => {
  const old = cornerBox({ wa, bounds, w: W, h: H, cx: -300, cy: -200 });
  const now = freeBox({ bounds, w: W, h: H, cx: -300, cy: -200, ...S });
  assert.deepStrictEqual([now.x, now.y], [old.x, old.y]);
  const { cx, cy } = cornerOff(bounds, W, H, old.x, old.y);
  assert.deepStrictEqual([cx, cy], [-300, -200]);
});

test('freeBox: the island reaches the top left, where the window hangs from its left and top edges', () => {
  const b = freeBox({ bounds, w: W, h: H, cx: -2552, cy: -1432, ...S, left: true, down: true });
  assert.deepStrictEqual([b.x, b.y], [8, 8]); // the island's top left, 8 px in
  const off = freeBox({ bounds, w: W, h: H, cx: -9999, cy: 50, ...S, left: true, down: true });
  assert.deepStrictEqual([off.x, off.y], [0, 1440 - 40]); // clamped so the whole island stays on the display
});

test('anchorAt: the island faces the middle of its display from every quadrant', () => {
  const at = (l, t) => { const a = anchorAt({ bounds, l, t, ...S }); return [a.left, a.down]; };
  assert.deepStrictEqual(at(8, 8), [true, true]);
  assert.deepStrictEqual(at(2000, 8), [false, true]);
  assert.deepStrictEqual(at(8, 1300), [true, false]);
  assert.deepStrictEqual(at(2000, 1300), [false, false]);
});

test('anchorAt and islandAt round trip: re-anchoring never moves the island', () => {
  for (const [l, t] of [[8, 8], [1500, 900], [300, 1200], [2300, 100]]) {
    const a = anchorAt({ bounds, l, t, ...S });
    assert.deepStrictEqual(islandAt({ bounds, cx: a.cx, cy: a.cy, ...S, left: a.left, down: a.down }), { l, t });
    const b = freeBox({ bounds, w: W, h: H, ...a, ...S });
    assert.strictEqual(a.left ? b.x : b.x + W - S.iw, l);
    assert.strictEqual(a.down ? b.y : b.y + H - S.ih, t);
  }
});

test('snapFree: edges 8 px in and the middle snap within 12 px, otherwise it stays put', () => {
  const side = { left: true, down: true };
  const go = (l, t) => { const p = snapFree({ bounds, wa, cx: l - 2560, cy: t - 1440, ...S, ...side }); return [p.cx + 2560, p.cy + 1440]; };
  assert.deepStrictEqual(go(15, 3), [8, 8]);
  assert.deepStrictEqual(go(1180, 400), [1170, 400]); // (2560 - 220) / 2
  assert.deepStrictEqual(go(600, 400), [600, 400]);
  const r = snapFree({ bounds, wa, cx: -5, cy: -50, ...S, left: false, down: false }); // right and bottom sides
  assert.deepStrictEqual([r.cx, r.cy], [-8, -56]); // 8 px inside the work area, above the taskbar
});
