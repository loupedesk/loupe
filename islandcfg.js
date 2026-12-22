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
// the offset cornerBox takes for a window whose top left is at (x, y)
const cornerOff = (bounds, w, h, x, y) => ({ cx: x - (bounds.x + bounds.width - w), cy: y - (bounds.y + bounds.height - h) });

module.exports = { KEYS, clean, effective, cornerBox, cornerOff };
