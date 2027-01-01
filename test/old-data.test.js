// What an older LOUPE left on disk, in the shape it wrote it, opened by this one. Made-up data only.
// DATA-3 in baseline.test.js covers a settings file with fewer keys or junk; these cover what a real old one holds.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const store = require('../store');
const islandcfg = require('../islandcfg');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-old-'));

// Electron names the data folder (config.json, dictation.json, whisper) after productName, and relay.js reads it by
// that name. Renaming it loses all of them.
test('the data folder keeps its name, so an update finds what the last version saved', () => {
  const pkg = require('../package.json');
  assert.deepStrictEqual([pkg.name, pkg.productName, pkg.build.appId], ['loupe', 'LOUPE', 'com.juliangigola.loupe']);
});

// main.js picks the file, relay.js reads it from outside the app: both by this name.
test('config.json is still read from where the last version wrote it', () => {
  const src = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(src('main.js'), /const cfgPath = path\.join\(app\.getPath\('userData'\), 'config\.json'\);\s+const cfg = store\.load\(cfgPath,/);
  assert.match(src('relay.js'), /Application Support\/LOUPE\/config\.json/);
  assert.match(src('relay.js'), /\/loupe\/config\.json/); // Windows
});

// 0.3.30 and 0.3.31 saved only cx and cy (no aleft or adown), from the display's bottom right.
test('a corner spot dragged on 0.3.30 opens in the same place', () => {
  const cfg = { where: 'corner', cx: -100, cy: -60, lockPos: true, size: 'small', setupSeen: true };
  const bounds = { x: 0, y: 0, width: 2560, height: 1440 };
  const at = islandcfg.freeBox({ bounds, w: 760, h: 460, cx: cfg.cx, cy: cfg.cy, iw: 44, ih: 44, left: !!cfg.aleft, down: !!cfg.adown });
  assert.deepStrictEqual([at.x, at.y, at.cx, at.cy], [1700, 920, -100, -60]);
  const L = islandcfg.effective(cfg, false);
  assert.deepStrictEqual([L.lockPos, L.size], [true, 'small']);
});

test('a config.json with the old Glass choice and tray settings keeps them through a load and a save', () => {
  const file = path.join(tmp(), 'config.json');
  const old = { loginSet: true, closeDelay: 2000, goo: false, sound: false, answerOnIsland: true, where: 'above', dx: -120,
    glass: 'clear', size: 'large', procs: true, procsAsked: true };
  fs.writeFileSync(file, JSON.stringify(old));
  const cfg = store.load(file, { closeDelay: 5000, sound: true, volume: 0.7, goo: true }); // main.js's defaults
  assert.deepStrictEqual(cfg, { ...old, volume: 0.7 });
  const L = islandcfg.effective(cfg, false);
  assert.deepStrictEqual([L.see, L.size], [42, 'large']); // "clear" became the See-through slider
  assert.strictEqual(store.save(file, cfg), true);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), cfg);
});

test('a dictation.json from 0.3.11 still shows its history', t => {
  const dir = tmp();
  const old = [{ t: 1700000000000, raw: 'um second note', out: 'Second note.', exe: 'notepad.exe', secs: 1.5, ms: 900, words: 2 },
    { t: 1690000000000, raw: 'first note', out: 'First note.', exe: 'code.exe', secs: 1.2, ms: 800, words: 2 }];
  fs.writeFileSync(path.join(dir, 'dictation.json'), JSON.stringify(old));
  const fakes = { electron: { app: { on() {}, isPackaged: true }, clipboard: {}, globalShortcut: {} }, koffi: { load: () => ({ func: () => () => 0 }) } };
  const orig = Module._load;
  Module._load = function (req, ...a) { return fakes[req] ?? orig.call(this, req, ...a); };
  t.after(() => { Module._load = orig; });
  const state = require('../dictate').create({ cfg: { dictKey: 'ralt', dictMode: 'hold' }, dir, log() {} }).state();
  assert.strictEqual(state.keys.find(k => k.on).id, 'ralt'); // the hotkey picked then is still the one
  assert.deepStrictEqual([state.count, state.last], [2, old[0]]); // newest first: what Shift+Alt+Z pastes
});
