const test = require('node:test');
const assert = require('node:assert');
const { clean, effective } = require('../islandcfg');
const ipc = require('../ipc');

test('clean: enums, booleans, colour, display', () => {
  const ctx = { displays: ['1', '2'] };
  assert.strictEqual(clean('lookTop', 'dot', ctx), 'dot');
  assert.strictEqual(clean('size', 'large', ctx), 'large');
  assert.strictEqual(clean('openOn', 'tap', ctx), undefined);
  assert.strictEqual(clean('showCount', false, ctx), false);
  assert.strictEqual(clean('showCount', 'no', ctx), undefined);
  assert.strictEqual(clean('needColor', '#A1B2C3', ctx), '#a1b2c3');
  for (const bad of ['#abc', 'red', '#12345g', 7, null]) assert.strictEqual(clean('needColor', bad, ctx), undefined, String(bad));
  assert.strictEqual(clean('display', 'main', ctx), 'main');
  assert.strictEqual(clean('display', 'mouse', ctx), 'mouse');
  assert.strictEqual(clean('display', '2', ctx), '2');
  assert.strictEqual(clean('display', '9', ctx), undefined);
  assert.strictEqual(clean('display', 2, ctx), undefined);
  assert.strictEqual(clean('__proto__', true, ctx), undefined);
});

test('effective: defaults per platform, saved values win, bad ones fall back', () => {
  assert.strictEqual(effective({}, true).lookCorner, 'dot');
  assert.strictEqual(effective({}, false).lookCorner, 'card');
  assert.deepStrictEqual(effective({ size: 'large', needColor: 'nope', showStep: false, display: '3' }, false),
    { lookTop: 'pill', lookCorner: 'card', openOn: 'hover', size: 'large', showProj: true, showStep: false, showCount: true,
      hideIdle: false, notifyAside: true, lockPos: false, needColor: '#5fc3d3', display: '3' });
});

test('setupPatch takes the island keys, with the display list and on the Mac too', () => {
  const o = { packaged: true, hush: true, displays: ['1'] };
  assert.deepStrictEqual(ipc.setupPatch('lookTop', 'dot', o), { lookTop: 'dot' });
  assert.deepStrictEqual(ipc.setupPatch('size', 'large', { ...o, mac: true }), { size: 'large' });
  assert.deepStrictEqual(ipc.setupPatch('display', '1', o), { display: '1' });
  for (const [k, v] of [['display', '5'], ['lookCorner', 'pill'], ['hideIdle', 1], ['needColor', '#fff'], ['size', 'huge']])
    assert.strictEqual(ipc.setupPatch(k, v, o), null, `${k}=${v}`);
});

test('cornerBox: default spot, dragged offset, clamped to the display, lockPos off by default', () => {
  const { cornerBox } = require('../islandcfg');
  const bounds = { x: 0, y: 0, width: 2560, height: 1440 }, wa = { x: 0, y: 36, width: 2560, height: 1327 }, w = 760, h = 460;
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h }), { x: 1788, y: 891, cx: 0, cy: 0 });
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h, cx: -100, cy: 60 }), { x: 1688, y: 951, cx: -100, cy: 60 });
  // past the screen's bottom right: held at the display edge, over the dock's strip
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h, cx: 500, cy: 500 }), { x: 1800, y: 980, cx: 12, cy: 89 });
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h, cx: -9999, cy: -9999 }), { x: 0, y: 0, cx: -1788, cy: -891 });
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h, cx: 'x' }), { x: 1788, y: 891, cx: 0, cy: 0 });
  assert.strictEqual(effective({}, false).lockPos, false);
  assert.strictEqual(clean('lockPos', 'yes'), undefined);
});
