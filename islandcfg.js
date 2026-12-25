// The island's look and behaviour settings: what each key accepts and what it means when unset.
// Pure, so main (setup-set, setupState, sendCfg) and the tests share one source.
const ENUM = { lookTop: ['pill', 'dot'], lookCorner: ['dot', 'card'], openOn: ['hover', 'click'], size: ['small', 'normal', 'large'] };
const BOOL = ['showProj', 'showStep', 'showCount', 'hideIdle', 'notifyAside', 'lockPos'];
const PCT = ['see', 'blur']; // Glass sliders, 0 to 100: how much desktop shows through, and how much of the frosted backing
const KEYS = [...Object.keys(ENUM), ...BOOL, ...PCT, 'needColor', 'display'];
// the old three-way Glass setting (cfg.glass) as a starting See-through value
const GLASS_SEE = { clear: 42, dark: 18, solid: 0 };
const NEED = '#5fc3d3';

// The accepted value for one key, or undefined. ctx.displays: the ids (strings) of the connected displays.
function clean(k, v, { displays = [] } = {}) {
  if (Object.hasOwn(ENUM, k)) return ENUM[k].includes(v) ? v : undefined;
  if (BOOL.includes(k)) return typeof v === 'boolean' ? v : undefined;
  if (PCT.includes(k)) return Number.isInteger(v) && v >= 0 && v <= 100 ? v : undefined;
  if (k === 'needColor') return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined;
  if (k === 'display') return v === 'main' || v === 'mouse' || (typeof v === 'string' && displays.includes(v)) ? v : undefined;
}

// Every key with its effective value: the saved one when it is valid, else the default.
function effective(cfg, mac) {
  const d = { lookTop: 'pill', lookCorner: mac ? 'dot' : 'card', openOn: 'hover', size: 'normal', showProj: true, showStep: true, showCount: true,
    hideIdle: false, notifyAside: true, lockPos: false, needColor: NEED, display: 'main', see: GLASS_SEE[cfg && cfg.glass] ?? 18, blur: 0 };
  const out = {};
  for (const k of KEYS) { const x = cfg && clean(k, cfg[k], { displays: [String(cfg[k])] }); out[k] = x === undefined ? d[k] : x; }
  return out;
}

// The corner window's rect. Never dragged (cx or cy not a number): 12 px in from the work area's bottom right
// (Mac: the display's bottom). Dragged: (cx, cy) from the display's own bottom right, so a dock or taskbar that
// comes, goes or resizes never moves it. Clamped so the window stays on the display; the clamped offset comes back.
const num = v => typeof v === 'number' && Number.isFinite(v);
function cornerBox({ wa, bounds, w, h, cx, cy, mac = false }) {
  if (!num(cx) || !num(cy)) {
    const bottom = mac ? bounds : wa;
    return { x: wa.x + wa.width - w - 12, y: bottom.y + bottom.height - h - 12, cx: null, cy: null };
  }
  const ox = Math.round(Math.max(w - bounds.width, Math.min(0, cx))), oy = Math.round(Math.max(h - bounds.height, Math.min(0, cy)));
  return { x: bounds.x + bounds.width - w + ox, y: bounds.y + bounds.height - h + oy, cx: ox, cy: oy };
}
// Windows, where you put it (cfg.cx/cy set): the island (iw x ih) can reach the whole display. left, down
// (cfg.aleft/adown): the window hangs from the island's left or top edge instead of its right or bottom, so the
// panel opens toward the middle. cx, cy: that anchored edge's offset from the display's right and bottom edges.
function freeBox({ bounds, w, h, cx, cy, iw, ih, left = false, down = false }) {
  const R = bounds.x + bounds.width, B = bounds.y + bounds.height;
  const ox = Math.round(left ? Math.max(-bounds.width, Math.min(-iw, cx)) : Math.max(iw - bounds.width, Math.min(0, cx)));
  const oy = Math.round(down ? Math.max(-bounds.height, Math.min(-ih, cy)) : Math.max(ih - bounds.height, Math.min(0, cy)));
  return { x: left ? R + ox : R + ox - w, y: down ? B + oy : B + oy - h, cx: ox, cy: oy };
}
// the island's top left (l, t) on screen for freeBox's cx, cy and sides
const islandAt = ({ bounds, cx, cy, iw, ih, left, down }) =>
  ({ l: bounds.x + bounds.width + cx - (left ? 0 : iw), t: bounds.y + bounds.height + cy - (down ? 0 : ih) });
// an island with its top left at (l, t): the sides that face the display's middle, and cx, cy for those sides
function anchorAt({ bounds, l, t, iw, ih }) {
  const left = l + iw / 2 < bounds.x + bounds.width / 2, down = t + ih / 2 < bounds.y + bounds.height / 2;
  return { left, down, cx: Math.round((left ? l : l + iw) - bounds.x - bounds.width), cy: Math.round((down ? t : t + ih) - bounds.y - bounds.height) };
}
// Move island: the island's edges snap to 8 px inside the work area, and its middle to the display's, within 12 px
function snapFree({ bounds, wa, cx, cy, iw, ih, left, down, g = 8, near = 12 }) {
  const { l, t } = islandAt({ bounds, cx, cy, iw, ih, left, down });
  const fit = (v, to) => { for (const x of to) if (Math.abs(v - x) <= near) return x; return v; };
  const nl = fit(l, [wa.x + g, wa.x + wa.width - g - iw, Math.round(bounds.x + (bounds.width - iw) / 2)]);
  const nt = fit(t, [wa.y + g, wa.y + wa.height - g - ih]);
  return { cx: cx + nl - l, cy: cy + nt - t };
}
// the offset cornerBox takes for a window whose top left is at (x, y)
const cornerOff = (bounds, w, h, x, y) => ({ cx: x - (bounds.x + bounds.width - w), cy: y - (bounds.y + bounds.height - h) });

module.exports = { KEYS, clean, effective, cornerBox, cornerOff, freeBox, islandAt, anchorAt, snapFree };
