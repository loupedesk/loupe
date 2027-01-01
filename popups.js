// LOUPE's own alerts, update progress card and tray menu, in place of dialog.showMessageBox and the native Menu
// (approved mock: mock-ui.html). Each is a small frameless window (popup.html) that opens where the tray flyout opens.
// Alerts take focus (Enter, Esc) and stay until answered; one shows at a time, the rest wait in line. An alert nobody
// asked for (quiet) opens without focus, so a stray Enter can't restart LOUPE mid-typing. The menu hides on blur.
// plain node (the tests) gets no electron: require('electron') there downloads the binary, and two test files doing it
// at once corrupt it (EXIT-2 then spawns a half-written app)
const { BrowserWindow, ipcMain, screen, app } = process.versions.electron ? require('electron') : {};
const path = require('path');

const MAC = process.platform === 'darwin';
const CARD_W = 360, MENU_W = 248, SUB_W = 262, GAP = 4;
let ctx = null; // { tray, lockDown, onShow(on) }
const pops = new Map(); // webContents id -> { win, spec, done, kind }
const line = []; // alerts waiting for the one on screen
let menuWin = null, card = null;

// Where a w x h popup sits next to the tray icon: above a bottom taskbar, below the Mac menu bar or a top taskbar.
function anchor(w, h) {
  const t = ctx.tray.getBounds(), d = t.width ? screen.getDisplayMatching(t) : screen.getPrimaryDisplay(), wa = d.workArea;
  // an icon in the overflow has no bounds. Mac: just after launch they can be wrong (x 0, below the screen): trust only
  // bounds in the menu bar, else sit near its right end
  const ok = t.width && (!MAC || t.y <= wa.y);
  const r = ok ? t : { x: wa.x + wa.width - (MAC ? 200 : 40), y: wa.y + wa.height, width: 0, height: 0 };
  const x = Math.min(Math.max(r.x + r.width / 2 - w / 2, wa.x + 8), wa.x + wa.width - w - 8);
  const below = MAC || r.y < wa.y + wa.height / 2;
  // the Mac menu bar ends where the work area starts, whatever y the icon reports
  const y0 = MAC ? wa.y + 6 : below ? Math.max(wa.y, r.y + r.height) + 6 : Math.min(wa.y + wa.height, r.y) - h - 8;
  const y = Math.min(Math.max(y0, wa.y), wa.y + wa.height - h); // never off screen
  return { x: Math.round(x), y: Math.round(y), below };
}
const below = () => anchor(0, 0).below;

// dialog.showMessageBox options -> what popup.html draws. Buttons keep their indexes; the page shows the main one last.
// Dot: error red (the headline and main button too), cyan when there is a main action to take, else grey. box: the tile
// under the text (mono for code). details: raw output, folded under a Details toggle.
function cardSpec(o) {
  const buttons = o.buttons && o.buttons.length ? o.buttons.map(String) : ['OK'];
  const main = buttons.length > 1 ? (o.defaultId ?? 0) : -1;
  const cancelId = o.cancelId ?? (buttons.length > 1 ? buttons.length - 1 : 0);
  return { kind: 'card', message: String(o.message || ''), detail: String(o.detail || ''), box: String(o.box || ''), mono: !!o.mono, details: String(o.details || ''),
    dot: o.type === 'error' ? 'bad' : main >= 0 ? 'need' : '', buttons, main, cancelId, progress: !!o.progress, quiet: !!o.quiet };
}
// Menu template (Electron's shape: label, type, checked, enabled, submenu, click) -> plain rows; clicks stay here.
const menuRows = t => t.map(i => (i.type === 'separator' ? { sep: true }
  : { label: String(i.label), check: i.type === 'checkbox' ? !!i.checked : null, off: i.enabled === false, accent: !!i.accent,
    sub: i.submenu ? menuRows(i.submenu) : null, ...(i.bad && { bad: true }) }));

function make(kind, w, spec, done) {
  const win = new BrowserWindow({ width: w, height: 120, show: false, frame: false, transparent: true, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, title: 'LOUPE',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  ctx.lockDown(win);
  if (MAC) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  const id = win.webContents.id;
  pops.set(id, { win, spec, done, kind, w });
  win.on('closed', () => { pops.delete(id); if (kind === 'menu') ctx.onShow(false); });
  win.loadFile(path.join(__dirname, 'popup.html'));
  return win;
}

// a card on screen now; answering, its X or Esc closes it and shows the next in line
function show(spec, res) {
  let answered = false;
  spec.below = below();
  const win = make('card', CARD_W, spec, r => finish(r));
  const finish = r => {
    if (answered) return;
    answered = true; card = null;
    res({ response: r });
    if (!win.isDestroyed()) win.close();
    if (line.length) line.shift()();
  };
  win.on('closed', () => finish(spec.cancelId));
  return (card = win);
}
function queue(spec) {
  let res;
  const answer = new Promise(r => { res = r; });
  // the download card gives way: a new alert takes its place (closing it shows the next in line)
  const shown = new Promise(ok => { const go = () => ok(show(spec, res)); if (card) { line.push(go); if (pops.get(card.webContents.id)?.spec.progress) card.close(); } else go(); });
  return { answer, shown };
}
// resolves { response } like dialog.showMessageBox; closing the card answers cancelId
const ask = opts => queue(cardSpec(opts)).answer;
// the update download: a card with a bar. set({ percent, transferred, total }) moves it, close() takes it away.
function progress(message, detail) {
  const q = queue(cardSpec({ message, detail, progress: true, buttons: ['Hide'] }));
  let win = null;
  q.shown.then(w => { win = w; });
  return {
    closed: q.answer, // Hide, a new alert taking its place, or close()
    set: p => { if (win && !win.isDestroyed()) win.webContents.send('pop', p); },
    close: () => q.shown.then(w => { if (!w.isDestroyed()) w.close(); }),
  };
}

// the tray's right-click menu: one window holding the menu and, to its side, the open submenu
function menu(template) {
  if (menuWin && !menuWin.isDestroyed()) menuWin.close();
  const rows = menuRows(template), w = MENU_W + (rows.some(r => r.sub) ? GAP + SUB_W : 0);
  let used = false; // a double click sends two picks: only the first counts
  const mw = make('menu', w, { kind: 'menu', rows, below: below(), mac: MAC }, pathIx => {
    if (used) return;
    used = true;
    if (menuWin === mw) menuWin = null;
    if (!mw.isDestroyed()) mw.close();
    if (!pathIx) return;
    const item = pathIx.reduce((list, ix, n) => (n ? list && list.submenu : list)?.[ix], template);
    if (item && item.click && item.enabled !== false) item.click();
  });
  mw.on('blur', () => { if (!mw.isDestroyed()) mw.close(); });
  menuWin = mw;
}

function init(c) {
  ctx = c;
  const from = e => pops.get(e.sender.id);
  ipcMain.handle('pop-get', e => (from(e) ? { ...from(e).spec, mac: MAC } : null));
  ipcMain.on('pop-do', (e, a, arg) => {
    const p = from(e);
    if (!p) return;
    if (a === 'size') { // first report shows it; the menu's width stays, its height follows the page
      const h = Math.min(700, Math.max(40, Math.round(+arg) || 0));
      // the menu window holds its submenu left of the root: the root sits on the tray icon
      const at = anchor(p.kind === 'menu' ? MENU_W : p.w, h), x = at.x - (p.w - (p.kind === 'menu' ? MENU_W : p.w));
      const keep = p.kind === 'card' && !at.below && ctx.keepClear && ctx.keepClear(); // the corner card's rect, or null
      const y = keep && x < keep.x + keep.width && x + p.w > keep.x ? Math.min(at.y, keep.y - h - 8) : at.y;
      p.win.setBounds({ x, y, width: p.w, height: h });
      if (process.env.LOUPE_SNAP) console.log('popup', p.kind, JSON.stringify(p.win.getBounds()), 'tray', JSON.stringify(ctx.tray.getBounds()));
      if (!p.win.isVisible()) {
        if (p.spec.quiet) { p.win.showInactive(); return p.win.setAlwaysOnTop(true, 'screen-saver'); }
        if (MAC) app.focus({ steal: true });
        p.win.show(); p.win.focus();
        p.win.setAlwaysOnTop(true, 'screen-saver'); // the island's level: it re-raises itself every 5 s
        if (p.kind === 'menu') ctx.onShow(true); // only the menu: an alert can stay up long, and the island must stay in view
      }
    } else if (a === 'pick') {
      if (p.kind === 'menu') p.done(Array.isArray(arg) ? arg.map(n => n | 0) : null);
      else p.done(Number.isInteger(arg) && arg >= 0 && arg < p.spec.buttons.length ? arg : p.spec.cancelId);
    }
  });
}

module.exports = { init, ask, progress, menu, anchor, cardSpec, menuRows };
