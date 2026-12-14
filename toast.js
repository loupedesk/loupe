// Windows: is a toast (or the Notification Center flyout) on screen over the bottom right? Both are top-level
// Windows.UI.Core.CoreWindow windows of the shell. The titles are localized, so they are told apart by place and size.
// While nothing shows, the toast window stays cloaked (and zero high), so a handful of user32 calls answer it.
// All rects are physical px, like GetWindowRect: main.js converts (screenToDipRect) and passes the work area in px.

// A visible CoreWindow rect {x, y, width, height} that is a toast: right half, lower half, narrower than 40% of the work area.
function isToastRect(r, wa) {
  return r.width > 0 && r.height > 0 && r.width <= wa.width * 0.4
    && r.x >= wa.x + wa.width / 2 && r.x + r.width <= wa.x + wa.width + 8
    && r.y + r.height > wa.y + wa.height / 2 && r.y + r.height <= wa.y + wa.height + 8;
}

let api = null;
function load() {
  if (api) return api;
  const koffi = require('koffi');
  const u = koffi.load('user32.dll'), d = koffi.load('dwmapi.dll');
  const RECT = koffi.struct('TOAST_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  return api = {
    next: u.func('intptr_t __stdcall FindWindowExW(intptr_t parent, intptr_t after, str16 cls, str16 title)'),
    visible: u.func('bool __stdcall IsWindowVisible(intptr_t hwnd)'),
    rectOf: u.func('bool __stdcall GetWindowRect(intptr_t hwnd, _Out_ RECT *rect)'),
    attr: d.func('int __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32 attr, _Out_ uint32 *v, uint32 n)'),
  };
}

// The toast's rect (physical px) or null. workArea: the main display's work area in physical px. The leftmost wins
// when a toast and the Notification Center both show.
function findToast(wa) {
  const { next, visible, rectOf, attr } = load();
  let h = 0, best = null;
  while ((h = Number(next(0, h, 'Windows.UI.Core.CoreWindow', null)))) {
    if (!visible(h)) continue;
    const cloaked = [0]; attr(h, 14 /* DWMWA_CLOAKED */, cloaked, 4);
    const r = {};
    if (cloaked[0] || !rectOf(h, r)) continue;
    const q = { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
    if (isToastRect(q, wa) && (!best || q.x < best.x)) best = q;
  }
  return best;
}

module.exports = { isToastRect, findToast };
