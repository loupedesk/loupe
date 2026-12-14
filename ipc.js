// What main accepts from the island's page. The page is LOUPE's own, but main decides (ABU-13): a page bug or an
// injected script can't turn on answering prompts or kill a process that isn't a listed "pid@start".
const islandcfg = require('./islandcfg');
const PAGE_KEYS = new Set(['sound', 'volume', 'procs', 'procsAsked']);

const cfgPatch = p => Object.fromEntries(Object.entries(p && typeof p === 'object' ? p : {}).filter(([k]) => PAGE_KEYS.has(k)));
const killList = pids => (Array.isArray(pids) ? pids : []).map(String).filter(p => /^\d{3,7}(@\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)?$/.test(p));

// What main accepts from the settings window (its own sender only): one known key with a value its tray item offers.
// Returns the config patch, or null. login is never written to config (app.setLoginItemSettings), and only when packaged.
const CHOICES = { where: ['top', 'above', 'corner'], glass: ['clear', 'dark', 'solid'], closeDelay: [0, 150, 300, 600, 1000, 2000, 5000],
  dictKey: ['rctrl', 'ralt', 'lctrl+lalt', 'lctrl+lwin'], dictMode: ['toggle', 'hold'] };
const TOGGLES = ['answerQuestions', 'answerOnIsland', 'procs', 'sound', 'goo', 'hush', 'login', 'dictate'];
const WINDOWS_ONLY = ['procs', 'dictate', 'dictKey', 'dictMode'];
function setupPatch(k, v, { mac = false, packaged = false, hush = false, displays = [] } = {}) {
  if (islandcfg.KEYS.includes(k)) { const x = islandcfg.clean(k, v, { displays }); return x === undefined ? null : { [k]: x }; } // the island's look keys
  if (mac && WINDOWS_ONLY.includes(k)) return null;
  if (mac && k === 'where' && v === 'above') return null; // Mac: top or corner (no notch); the notch ignores it
  if ((k === 'login' && !packaged) || (k === 'hush' && !hush)) return null;
  if (TOGGLES.includes(k) ? typeof v !== 'boolean' : !(Object.hasOwn(CHOICES, k) && CHOICES[k].includes(v))) return null;
  return { [k]: v };
}

// The tray flyout (its own sender only) changes just its four tiles and Where, with the settings window's checks.
const FLY_KEYS = ['answerQuestions', 'answerOnIsland', 'sound', 'hush', 'where'];
const flyPatch = (k, v, o) => (FLY_KEYS.includes(k) ? setupPatch(k, v, o) : null);

module.exports = { cfgPatch, killList, setupPatch, flyPatch };
