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
      hideIdle: false, notifyAside: true, lockPos: false, see: 18, blur: 0, needColor: '#5fc3d3', display: '3' });
});

test('Glass sliders: 0 to 100 whole numbers, the old Glass setting seeds See-through', () => {
  assert.strictEqual(effective({ glass: 'clear' }, false).see, 42);
  assert.strictEqual(effective({ glass: 'solid' }, false).see, 0);
  assert.strictEqual(effective({ glass: 'solid', see: 60 }, false).see, 60);
  assert.strictEqual(effective({ see: 101, blur: -1 }, false).see, 18);
  assert.deepStrictEqual(ipc.setupPatch('blur', 70, { displays: [] }), { blur: 70 });
  for (const v of [101, -1, 2.5, '50', null]) assert.strictEqual(ipc.setupPatch('see', v, { displays: [] }), null, `see=${v}`);
});

test('setupPatch takes the island keys, with the display list and on the Mac too', () => {
  const o = { packaged: true, hush: true, displays: ['1'] };
  assert.deepStrictEqual(ipc.setupPatch('lookTop', 'dot', o), { lookTop: 'dot' });
  assert.deepStrictEqual(ipc.setupPatch('size', 'large', { ...o, mac: true }), { size: 'large' });
  assert.deepStrictEqual(ipc.setupPatch('display', '1', o), { display: '1' });
  for (const [k, v] of [['display', '5'], ['lookCorner', 'pill'], ['hideIdle', 1], ['needColor', '#fff'], ['size', 'huge']])
    assert.strictEqual(ipc.setupPatch(k, v, o), null, `${k}=${v}`);
});

test('cornerBox: corner by default, a dragged spot held from the display edge and clamped, lockPos off by default', () => {
  const { cornerBox, cornerOff } = require('../islandcfg');
  const bounds = { x: 0, y: 0, width: 2560, height: 1440 }, wa = { x: 0, y: 36, width: 2560, height: 1327 }, w = 760, h = 460;
  // never dragged: 12 px in from the work area, above the dock strip
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h }), { x: 1788, y: 891, cx: null, cy: null });
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h, cx: 'x', cy: 1 }), { x: 1788, y: 891, cx: null, cy: null });
  // dragged: from the display's bottom right, so a dock strip that changes does not move it
  const tall = { ...wa, height: 1404 };
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h, cx: -100, cy: -60 }), { x: 1700, y: 920, cx: -100, cy: -60 });
  assert.deepStrictEqual(cornerBox({ wa: tall, bounds, w, h, cx: -100, cy: -60 }), cornerBox({ wa, bounds, w, h, cx: -100, cy: -60 }));
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h, cx: 0, cy: 0 }), { x: 1800, y: 980, cx: 0, cy: 0 }); // 0 is a real spot
  // clamped to the display both ways
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h, cx: 500, cy: 500 }), { x: 1800, y: 980, cx: 0, cy: 0 });
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h, cx: -9999, cy: -9999 }), { x: 0, y: 0, cx: -1800, cy: -980 });
  // a drag starts from where the window sits now: no jump
  const o = cornerOff(bounds, w, h, 1788, 891);
  assert.deepStrictEqual(cornerBox({ wa, bounds, w, h, ...o }), { x: 1788, y: 891, cx: -12, cy: -89 });
  assert.strictEqual(effective({}, false).lockPos, false);
  assert.strictEqual(clean('lockPos', 'yes'), undefined);
});
