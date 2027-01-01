// popups.js: dialog options and menu templates -> what popup.html draws
const test = require('node:test');
const assert = require('node:assert');
const { cardSpec, menuRows } = require('../popups');

test('card: main button, cancel, dot', () => {
  const ready = cardSpec({ message: 'LOUPE 1.0.0 is ready', buttons: ['Restart to update', 'Later'], defaultId: 0, cancelId: 1 });
  assert.deepStrictEqual([ready.main, ready.cancelId, ready.dot], [0, 1, 'need']);
  const say = cardSpec({ message: 'Up to date', detail: '' });
  assert.deepStrictEqual([say.buttons, say.main, say.cancelId, say.dot], [['OK'], -1, 0, '']);
  assert.strictEqual(cardSpec({ type: 'error', message: 'Fix failed' }).dot, 'bad');
  assert.strictEqual(cardSpec({ type: 'error', message: 'Update check failed', details: 'net::ERR' }).details, 'net::ERR');
  // no ids given: first is main, last cancels, as the native box does with cancelId unset and noLink
  const out = cardSpec({ message: 'out', buttons: ['Download', 'Later'] });
  assert.deepStrictEqual([out.main, out.cancelId], [0, 1]);
});

test('menu: rows keep shape, clicks stay out', () => {
  const rows = menuRows([
    { label: 'Settings…', click() {} },
    { label: 'Hush: on', submenu: [{ label: 'Pause', type: 'checkbox', checked: false }, { type: 'separator' }, { label: 'Check', enabled: false }] },
    { label: 'Restart to update to 1.0.0', accent: true },
    { type: 'separator' },
  ]);
  assert.deepStrictEqual(rows[0], { label: 'Settings…', check: null, off: false, accent: false, sub: null });
  assert.strictEqual(rows[1].sub[0].check, false);
  assert.deepStrictEqual(rows[1].sub[1], { sep: true });
  assert.strictEqual(rows[1].sub[2].off, true);
  assert.strictEqual(rows[2].accent, true);
  assert.ok(!JSON.stringify(rows).includes('click'));
  assert.strictEqual(menuRows([{ label: 'Hush: Not authenticated', bad: true }])[0].bad, true);
});
