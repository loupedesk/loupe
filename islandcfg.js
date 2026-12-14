// The island's look and behaviour settings: what each key accepts and what it means when unset.
// Pure, so main (setup-set, setupState, sendCfg) and the tests share one source.
const ENUM = { lookTop: ['pill', 'dot'], lookCorner: ['dot', 'card'], openOn: ['hover', 'click'], size: ['small', 'normal', 'large'] };
const BOOL = ['showProj', 'showStep', 'showCount', 'hideIdle', 'notifyAside'];
const KEYS = [...Object.keys(ENUM), ...BOOL, 'needColor', 'display'];
const NEED = '#5fc3d3';

// The accepted value for one key, or undefined. ctx.displays: the ids (strings) of the connected displays.
function clean(k, v, { displays = [] } = {}) {
  if (Object.hasOwn(ENUM, k)) return ENUM[k].includes(v) ? v : undefined;
  if (BOOL.includes(k)) return typeof v === 'boolean' ? v : undefined;
  if (k === 'needColor') return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined;
  if (k === 'display') return v === 'main' || v === 'mouse' || (typeof v === 'string' && displays.includes(v)) ? v : undefined;
}

// Every key with its effective value: the saved one when it is valid, else the default.
function effective(cfg, mac) {
  const d = { lookTop: 'pill', lookCorner: mac ? 'dot' : 'card', openOn: 'hover', size: 'normal', showProj: true, showStep: true, showCount: true,
    hideIdle: false, notifyAside: true, needColor: NEED, display: 'main' };
  const out = {};
  for (const k of KEYS) { const x = cfg && clean(k, cfg[k], { displays: [String(cfg[k])] }); out[k] = x === undefined ? d[k] : x; }
  return out;
}

module.exports = { KEYS, clean, effective };
