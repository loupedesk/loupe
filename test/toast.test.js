const test = require('node:test');
const assert = require('node:assert');
const { isToastRect } = require('../toast');

const wa = { x: 0, y: 0, width: 2560, height: 1392 };

test('isToastRect: a toast, the Notification Center, and what is not one', () => {
  assert.ok(isToastRect({ x: 2164, y: 1240, width: 396, height: 152 }, wa)); // toast
  assert.ok(isToastRect({ x: 2200, y: 0, width: 360, height: 1392 }, wa)); // Notification Center, full height
  assert.ok(isToastRect({ x: 2164, y: 1100, width: 396, height: 292 }, wa)); // two stacked
  assert.ok(!isToastRect({ x: 2164, y: 1392, width: 396, height: 0 }, wa)); // idle: zero high
  assert.ok(!isToastRect({ x: 0, y: 0, width: 1, height: 1 }, wa)); // placeholder
  assert.ok(!isToastRect({ x: 851, y: 502, width: 858, height: 890 }, wa)); // Search: wide, left of centre
  assert.ok(!isToastRect({ x: 0, y: 0, width: 2560, height: 1392 }, wa)); // Start: whole screen
  assert.ok(!isToastRect({ x: 2164, y: 100, width: 396, height: 152 }, wa)); // top right
  assert.ok(!isToastRect({ x: 100, y: 1240, width: 396, height: 152 }, wa)); // bottom left
});

test('isToastRect: work area with an offset (taskbar on top, second origin)', () => {
  const o = { x: 1920, y: 40, width: 1920, height: 1040 };
  assert.ok(isToastRect({ x: 3400, y: 900, width: 400, height: 180 }, o));
  assert.ok(!isToastRect({ x: 1000, y: 900, width: 400, height: 180 }, o));
});
