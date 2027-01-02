const { app, BrowserWindow, WebContentsView, clipboard, screen, ipcMain, Tray, nativeImage, nativeTheme, shell, dialog, powerMonitor } = require('electron');
const popups = require('./popups');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { apply, view, settle, reply, lastNote, lastTitle } = require('./sessions');
const hooks = require('./hooks');
const pipe = require('./pipe');
const store = require('./store');
const ipc = require('./ipc');
const islandcfg = require('./islandcfg');

const MAC = process.platform === 'darwin';
// Windows 11 22H2+: acrylic backing for the Blur slider (BrowserWindow backgroundMaterial)
const ACRYLIC = process.platform === 'win32' && +os.release().split('.')[2] >= 22621;
// hooks run the relay from here, not from inside the app, so every update reaches it
const RELAY = path.join(os.homedir(), '.loupe', 'relay.js');
const W = 760, H = 460;
const sessions = new Map();
const pending = new Map(); // req -> { sock, ev }: hooks waiting for an answer
let seq = 0, lastEvent = 0, lastName = '';
// Link Claude's test event: its session id, and the callback waiting for it on the pipe
const TEST = 'loupe-link-test';
let linkProof = null;
let menu = () => {}; // repaints the tray tooltip, the island's link line, the settings window and the flyout; set once the tray exists
let sendFly = () => {}; // the tray flyout's state, while it shows
const SETTINGS = path.join(os.homedir(), '.claude', 'settings.json');
// Claude's own window is in front: Claude owns every prompt. New ones go straight to the thread, and ones LOUPE holds
// go back to it the moment Claude comes to front, so a question never waits on both sides (#14).
let claudeFront = false;
let win, tray, setupWin = null, flyWin = null, moving = null; // moving: Move island is on (the spot to go back to on Esc) // setupWin: the first-run and settings window; flyWin: the tray flyout. Both on demand

// LOUPE_USERDATA (dev, scripts/run-app.js): a scratch profile, so a test copy never shares the real one's lock or settings
if (process.env.LOUPE_USERDATA) app.setPath('userData', process.env.LOUPE_USERDATA);
// `LOUPE --uninstall`: the uninstaller's cleanup step (build/installer.nsh, EXIT-2). No window, no lock, exits at once.
if (process.argv.includes('--uninstall')) { try { require('./uninstall').cleanup(os.homedir()); } catch {} process.exit(0); }
if (!app.requestSingleInstanceLock() || process.argv.includes('--quit')) process.exit(0); // --quit with no copy running: nothing to do
// errors and crashes to userData/loupe.log (capped), so a failure can be traced; nothing leaves the PC
const crash = store.logger(path.join(app.getPath('userData'), 'loupe.log'));
process.on('uncaughtException', e => crash('crash', e));
process.on('unhandledRejection', e => crash('rejection', e));
// `LOUPE --check-hooks` opens the hook check, `--fix-hooks` fixes first (for install prompts); also in the running copy.
// `LOUPE --quit` closes the running copy the way the tray's Quit does.
const hookArgs = argv => {
  if (argv.includes('--quit')) app.quit();
  else if (argv.includes('--fix-hooks')) hookCheck(true); else if (argv.includes('--check-hooks')) hookCheck();
};
app.on('second-instance', (_, argv) => hookArgs(argv));
if (MAC) app.dock.hide(); // the packaged app has LSUIElement; this covers npm start
else app.setAppUserModelId('com.juliangigola.loupe'); // Windows groups its icon and notifications under LOUPE

// Mac: the notch's size in points, from NSScreen (macOS 12+). LOUPE_NOTCH=WxH forces it, also on Windows to preview.
// No notch (an external display is the main one): null, and LOUPE uses the top pill or the corner card instead.
function notch() {
  if (process.env.LOUPE_NOTCH) { const [w, h] = process.env.LOUPE_NOTCH.split('x').map(Number); return { w, h }; }
  if (!MAC) return null;
  try {
    const n = JSON.parse(require('child_process').execFileSync('osascript', ['-l', 'JavaScript', '-e',
      "ObjC.import('AppKit'); const s = $.NSScreen.screens.objectAtIndex(0), l = s.auxiliaryTopLeftArea, r = s.auxiliaryTopRightArea;" +
      'JSON.stringify({ h: s.safeAreaInsets.top, w: s.frame.size.width - l.size.width - r.size.width })'], { encoding: 'utf8', timeout: 3000 }));
    if (n.h > 0 && n.w > 0) return { w: Math.round(n.w), h: Math.round(n.h) };
  } catch {}
  return null;
}

// Returns () => the foreground window when it is someone else's: { h, rect, covers, topmost, cls }. covers: it spans the
// whole display LOUPE sits on, taskbar included. A topmost one is an overlay like the Snipping Tool's dimmed screen
// (raising over it breaks the snip); any other is a full-screen app. cls (its window class) is read only when it covers.
function frontCheck(own) {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const RECT = koffi.struct('RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  const fg = user32.func('intptr_t __stdcall GetForegroundWindow()');
  const exStyle = user32.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t hwnd, int index)');
  const rectOf = user32.func('bool __stdcall GetWindowRect(intptr_t hwnd, _Out_ RECT *rect)');
  const clsOf = user32.func('int __stdcall GetClassNameW(intptr_t hwnd, _Out_ void *buf, int n)');
  const mine = Number(own.getNativeWindowHandle().readBigUInt64LE(0));
  return () => {
    const h = Number(fg());
    const r = {};
    if (!h || h === mine || !rectOf(h, r)) return null;
    const d = screen.getDisplayMatching(own.getBounds());
    const p = screen.dipToScreenRect(own, d.bounds); // physical px, like GetWindowRect
    const covers = r.left <= p.x && r.top <= p.y && r.right >= p.x + p.width && r.bottom >= p.y + p.height;
    const buf = Buffer.alloc(512), n = covers ? clsOf(h, buf, 256) : 0;
    return { h, rect: [r.left, r.top, r.right, r.bottom], covers, cls: buf.toString('utf16le', 0, n * 2),
      topmost: !!(Number(exStyle(h, -20 /* GWL_EXSTYLE */)) & 0x8 /* WS_EX_TOPMOST */) };
  };
}

// state goes to the renderer only when it changed, plus a 30 s heartbeat for "idle 5m" ages. Sending it every
// second re-rendered the panel every second.
let sentState = '', sentFront = null, sentAt = 0;
function push() {
  if (!win || win.isDestroyed()) return;
  // one owner per prompt: a held hook with no card that can answer it (a second relay hook, a replaced or ended
  // session) goes back to the thread, and a card whose hook is gone stops offering Submit
  const shown = new Set([...sessions.values()].map(s => s.ask && s.ask.req).filter(Boolean));
  for (const [req, p] of pending) if (!shown.has(req)) { pending.delete(req); p.sock.end('null\n'); }
  for (const s of sessions.values()) if (s.ask && s.ask.req && !pending.has(s.ask.req)) s.ask.req = undefined;
  if (claudeFront !== sentFront) { sentFront = claudeFront; win.webContents.send('front', claudeFront); }
  boardKick();
  const list = view(sessions), json = JSON.stringify(list), now = Date.now();
  if (json === sentState && now - sentAt < 30e3) return;
  sentState = json; sentAt = now;
  win.webContents.send('state', list);
  sendFly();
}

// the session's title (the app's rename, e.g. "JG - QA") is the last agent-name line in its transcript (sessions.js
// lastTitle reads at most 8 MB). Then only what was appended since. Reading the whole file held hundreds of MB.
function readTitle(s, file) {
  s.title = s.title || '';
  if (s.titleBusy) return;
  s.titleBusy = true;
  fs.open(file, 'r', (err, fd) => {
    if (err) return void (s.titleBusy = false);
    try {
      const size = fs.fstatSync(fd).size;
      const read = (pos, len) => { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, pos); return b.toString('utf8'); };
      const t = lastTitle(read, size, s.titleFile === file ? s.titleAt : -1);
      s.titleFile = file; s.titleAt = size;
      if (t !== null) { s.title = t; push(); }
    } catch {} finally { fs.close(fd, () => {}); s.titleBusy = false; }
  });
}

// Windows: which claude.exe a hook came from. The hook runs under a short-lived bash, so walk up the parent
// chain right away, while it still exists. One Toolhelp snapshot, no child process.
let parentsOf = () => null, procsOn = false; // procsOn mirrors cfg.procs (Windows)
if (!MAC) try {
  const koffi = require('koffi');
  const k32 = koffi.load('kernel32.dll');
  const PE = koffi.struct('PROCESSENTRY32W', { dwSize: 'uint32', cntUsage: 'uint32', th32ProcessID: 'uint32', th32DefaultHeapID: 'uintptr_t',
    th32ModuleID: 'uint32', cntThreads: 'uint32', th32ParentProcessID: 'uint32', pcPriClassBase: 'int32', dwFlags: 'uint32', szExeFile: koffi.array('char16_t', 260, 'String') });
  const snap = k32.func('intptr_t __stdcall CreateToolhelp32Snapshot(uint32 flags, uint32 pid)');
  const first = k32.func('bool __stdcall Process32FirstW(intptr_t h, _Inout_ PROCESSENTRY32W *e)');
  const next = k32.func('bool __stdcall Process32NextW(intptr_t h, _Inout_ PROCESSENTRY32W *e)');
  const close = k32.func('bool __stdcall CloseHandle(intptr_t h)');
  parentsOf = () => {
    const h = snap(2 /* TH32CS_SNAPPROCESS */, 0), map = new Map();
    if (h === -1 || !h) return null;
    try {
      const e = { dwSize: koffi.sizeof(PE) };
      for (let ok = first(h, e); ok; ok = next(h, e)) map.set(e.th32ProcessID, { ppid: e.th32ParentProcessID, exe: e.szExeFile });
    } finally { close(h); }
    return map;
  };
} catch (e) { console.log('process walk off', e.message); }
function claudePid(ppid) {
  const map = parentsOf();
  for (let pid = ppid, n = 0; map && pid && n < 8; n++) {
    const p = map.get(pid);
    if (!p) return 0;
    if (/^claude\.exe$/i.test(p.exe)) return pid;
    pid = p.ppid;
  }
  return 0;
}

// no keyboard or mouse for 2 minutes: held prompts go back to the thread, so a phone or a later look at the app sees them
const AWAY_S = 120;
const away = () => powerMonitor.getSystemIdleTime() >= AWAY_S;
function releaseIfAway() {
  if (!pending.size || !away()) return;
  release();
}
function setFront(on) {
  if (on === claudeFront) return;
  claudeFront = on;
  if (process.env.LOUPE_SNAP) console.log('claude in front:', on);
  if (on && !process.env.LOUPE_HOLD) release(); else push(); // release() pushes
}
// every held prompt back to Claude Code, which then asks in the thread. The card stays, mirrored.
function release() {
  for (const [req, p] of pending) {
    if (p.choice) { deliver(req); continue; } // answered, in its Undo seconds: it goes now
    if (p.both) continue; // the thread shows it already
    pending.delete(req);
    p.sock.end('null\n'); // no decision: Claude Code asks in the thread
    for (const s of sessions.values()) if (s.ask && s.ask.req === req) s.ask.req = undefined; // keep the card, mirrored
  }
  push();
}

// why hooks can't reach LOUPE (the pipe won't open), or '': shown on the island like a bad Claude link
let pipeBad = '';
// An answer to a question waits UNDO_MS, so Undo is real: Claude has not heard it yet. Permissions go at once.
const UNDO_MS = 5000, BOOT = require('crypto').randomBytes(4).toString('hex');
function deliver(req, choice) {
  const p = pending.get(req);
  if (!p) return;
  pending.delete(req); clearTimeout(p.timer);
  if (process.env.LOUPE_SNAP) console.log('answer', new Date().toISOString(), p.ev.tool_name, JSON.stringify(choice || p.choice));
  p.sock.end(JSON.stringify(reply(p.ev, choice || p.choice)) + '\n');
  settle(sessions, req);
  push();
}
const askOf = req => { for (const s of sessions.values()) if (s.ask && s.ask.req === req) return s.ask; };
function hold(req, choice) {
  const p = pending.get(req), a = askOf(req);
  if (!p || !a || p.choice) return;
  // a question the board already answered keeps that answer: the first one wins
  choice = { ...choice }; a.questions.forEach((q, i) => { if (i in p.got) choice[q.question] = p.got[i]; });
  p.choice = choice; a.sent = Object.values(choice).join(' | ').replace(/ ?\(Recommended\)/gi, '');
  p.timer = setTimeout(deliver, UNDO_MS, req);
  push();
}
function undo(req) {
  const p = pending.get(req), a = askOf(req);
  if (!p || !p.choice) return;
  clearTimeout(p.timer); p.choice = null; if (a) a.sent = undefined;
  push();
}
// the end of the transcript, for the note Claude wrote before it asked
function noteOf(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size, n = Math.min(size, 256 << 10), b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, size - n);
    return lastNote(b.toString('utf8'));
  } catch { return ''; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
// the optional task board (board.js): set once config is read
let boardKick = () => {}, boardOn = () => false;
const HOUR_MS = 3590e3; // the hooks' timeout in settings.json is 3600 s (hooks.js)
function startBoard(url, on) {
  const board = require('./board'), from = require('crypto').createHash('sha256').update(os.hostname()).digest('hex').slice(0, 12);
  if (!(url = board.address(url))) return crash('board', new Error('"board" in config.json is not an http address, so it is off'));
  const list = () => [...sessions.values()].filter(s => s.ask && s.ask.qid && !s.ask.sent).flatMap(s =>
    board.rows(s.ask, { who: s.title || s.name, project: s.name, got: (pending.get(s.ask.req) || {}).got }));
  const answer = (id, text) => {
    const [, req, i] = id.match(/-(\d+)-(\d+)$/) || [], p = pending.get(req);
    if (!p || !p.both || p.choice) return;
    p.got[i] = text;
    const q = p.ev.tool_input.questions.filter(Boolean);
    if (q.every((_, n) => n in p.got)) deliver(req, Object.fromEntries(q.map((x, n) => [x.question, p.got[n]])));
  };
  boardOn = on;
  boardKick = board.link({ url, from, list, answer, log: crash });
}

function listen() {
  const server = net.createServer(sock => {
    pipe.lines(sock, line => {
      let ev;
      try { ev = JSON.parse(line); } catch { return; }
      if (ev.session_id === TEST) { if (!linkProof) return; linkProof(); }
      // away, or Claude in front: straight to the thread, mirrored
      // LOUPE_HOLD=1 (dev): hold anyway, to test the card while Claude is in front
      const asks = ev.tool_name === 'AskUserQuestion';
      ev.orb_both = asks && ev.hook_event_name === 'PermissionRequest' && !!ev.orb_wait && boardOn(); // never the sender's own word
      if (asks && ev.transcript_path) ev.orb_note = noteOf(ev.transcript_path); else delete ev.orb_note;
      if (ev.orb_wait && !ev.orb_both && !process.env.LOUPE_HOLD && (away() || claudeFront)) { ev.orb_wait = false; sock.end('null\n'); }
      if (ev.orb_wait) {
        const req = ev.orb_req = String(++seq);
        ev.orb_qid = `${BOOT}-${req}`;
        const since = Date.now();
        pending.set(req, { sock, ev, both: ev.orb_both, got: {} });
        if (process.env.LOUPE_SNAP) console.log('wait', new Date().toISOString(), ev.hook_event_name, ev.tool_name, ev.orb_entry);
        // closed without our answer: decided in the app, timed out, or session stopped
        sock.on('close', () => {
          const p = pending.get(req);
          if (!p) return;
          pending.delete(req); clearTimeout(p.timer);
          // the hook ran into its hour: the thread still asks, so the card stays and says to answer there
          const a = askOf(req);
          if (p.both && a && Date.now() - since > HOUR_MS) { a.req = a.sent = undefined; a.closed = true; return push(); }
          if (process.env.LOUPE_SNAP) console.log('closed unanswered', new Date().toISOString(), req);
          settle(sessions, req); push();
        });
      }
      apply(sessions, ev);
      const s = sessions.get(ev.session_id);
      // only while Processes is on, and 3 tries per session: the hook's short-lived bash can be gone already
      if (s && !s.pid && ev.orb_ppid && procsOn && (s.pidTries = (s.pidTries || 0) + 1) <= 3) {
        s.pid = claudePid(ev.orb_ppid);
        if (process.env.LOUPE_SNAP) console.log('session pid', s.name, ev.orb_ppid, '->', s.pid);
      }
      if (s && ev.transcript_path && (s.title === undefined || ev.hook_event_name === 'UserPromptSubmit')) readTitle(s, ev.transcript_path);
      if (ev.session_id !== TEST) {
        lastEvent = Date.now(); lastName = s ? s.title || s.name : lastName;
        // the tray line shows the time to the minute and the session: rebuild only when that changes
        const k = `${hhmm(lastEvent)} ${lastName}`;
        if (k !== linkKey) { linkKey = k; menu(); }
      }
      push();
    });
    sock.on('error', () => {});
  });
  // a private address, written to ~/.loupe/pipe for relay.js (pipe.js). Opened here, after the single-instance lock.
  const failed = e => { console.log('pipe failed', e.message); pipeBad = e.code || e.message; menu(); }; // the island keeps running; hooks fall back to the thread
  let addr;
  try { addr = pipe.open(path.dirname(RELAY)); } catch (e) { return failed(e); }
  if (MAC) try { fs.unlinkSync(addr); } catch {} // stale socket from a crash; the single-instance lock means no live one
  server.on('error', failed);
  server.listen(addr, () => { if (pipeBad) { pipeBad = ''; menu(); } });
}

// tray "Check Claude Code hooks": node, the 10 relay hooks, leftovers, last event. Fix backs up settings.json first.
// onlyIfBad: the launch check, which stays quiet when everything is set
// the node the hooks run. Windows: `node` on PATH. Mac: an app opened from the Dock has a bare PATH, so the login
// shell's absolute node goes into the hook command. { path, version }, empty when not found.
let nodeInfo = { path: '', version: '' };
function findNode() {
  try {
    const out = (MAC ? require('child_process').execFileSync('/bin/zsh', ['-lc', 'command -v node && node -v'], { encoding: 'utf8', timeout: 5000 })
      : require('child_process').execFileSync('node', ['-v'], { encoding: 'utf8', timeout: 5000, windowsHide: true })).trim().split(/\r?\n/);
    const version = out.at(-1), at = out.at(-2) || '';
    if (!/^v\d/.test(version)) throw new Error('no node');
    nodeInfo = { path: MAC && path.isAbsolute(at) ? at : 'node', version };
  } catch { nodeInfo = { path: '', version: '' }; }
  return nodeInfo;
}
function readSettings() {
  try { return { settings: JSON.parse(fs.readFileSync(SETTINGS, 'utf8')), bad: '' }; }
  catch (e) { return { settings: {}, bad: e.code === 'ENOENT' ? '' : e.message }; }
}
// none: no LOUPE hooks. broken: some are wrong, or settings.json or the relay. node: no node. waiting: all set,
// nothing arrived since launch. ok: events arrive. pipe: LOUPE can't listen. problem: the one line the island shows.
function linkState() {
  if (pipeBad) return { state: 'pipe', problem: '', details: `Could not open the connection: ${pipeBad}` };
  const { settings, bad } = readSettings(), r = hooks.check(settings, RELAY);
  const wrong = r.events.find(e => !e.ok);
  const problem = bad ? "settings.json can't be read." : !fs.existsSync(RELAY) ? 'relay.js is missing.'
    : wrong ? `The ${wrong.name} hook ${wrong.count > 1 ? 'is there twice' : wrong.count ? 'has the wrong timeout' : 'is missing'}.` : r.stale.length ? 'An old LOUPE hook is still there.'
    : r.coucou.length ? 'Coucou hooks are still there.' : '';
  const state = !nodeInfo.version ? 'node' : problem ? (bad || r.events.some(e => e.count) || r.stale.length ? 'broken' : 'none')
    : lastEvent ? 'ok' : 'waiting';
  return { state, problem };
}
const BAD = ['none', 'broken', 'node', 'pipe'];
const hhmm = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
let linkKey = '';
function linkLine(state) {
  return { none: 'Claude not linked', broken: 'Claude link needs repair', node: 'Node.js not found', pipe: 'Not connected to Claude',
    waiting: 'Linked · waiting for a session', ok: `Linked · ${hhmm(lastEvent)}${lastName ? `, ${lastName}` : ''}` }[state];
}

// Link Claude / Repair link: today's Fix (backup, only LOUPE and Coucou hooks swapped, atomic write), then one test
// event through node and the relay, so "Linked" means an event really arrived (the relay fails open).
function writeFix(settings) {
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  if (fs.existsSync(SETTINGS)) fs.copyFileSync(SETTINGS, `${SETTINGS}.bak-loupe-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  store.prune(path.dirname(SETTINGS), 'settings.json.bak-loupe-', 3);
  if (!store.save(SETTINGS, JSON.stringify(hooks.fix(settings, RELAY, MAC && nodeInfo.path ? nodeInfo.path : 'node'), null, 2) + '\n')) throw new Error(`can't write ${SETTINGS}`);
}
const UNWRITTEN = 'I could not update settings.json. Nothing in it changed, so the link is as it was.';
const getNode = () => shell.openExternal('https://nodejs.org/');
function testEvent() {
  return new Promise(res => {
    const t = setTimeout(() => { linkProof = null; res(false); }, 3000);
    linkProof = () => { clearTimeout(t); linkProof = null; res(true); };
    try {
      const p = require('child_process').spawn(nodeInfo.path || 'node', [RELAY], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
      p.on('error', () => {});
      p.stdin.on('error', () => {});
      p.stdin.end(JSON.stringify({ hook_event_name: 'SessionStart', session_id: TEST, cwd: path.join(os.homedir(), 'LOUPE') }));
    } catch {}
  }).then(ok => {
    // the test row shows "LOUPE ready" for a moment, then goes
    if (ok) setTimeout(() => { apply(sessions, { hook_event_name: 'SessionEnd', session_id: TEST }); push(); }, 4000);
    return ok;
  });
}
let linking = false;
async function link() {
  if (pipeBad) return listen(); // Try again
  if (linking) return;
  linking = true;
  try { await linkOnce(); } finally { linking = false; }
}
async function linkOnce() {
  findNode();
  if (!nodeInfo.version) {
    menu();
    const { response } = await popups.ask({ type: 'error', message: 'Node.js not found',
      detail: 'Claude reaches me through Node.js, so sessions may not show here. Install it, then quit LOUPE and open it again.', buttons: ['Get Node.js', 'Close'], defaultId: 0, cancelId: 1 });
    if (response === 0) getNode();
    return;
  }
  const { settings, bad } = readSettings();
  if (bad) return popups.ask({ type: 'error', message: "settings.json can't be read", detail: 'I changed nothing in it. Fix the file, then press Repair link.', details: `${SETTINGS}\n${bad}` });
  try { writeFix(settings); } catch (e) { return popups.ask({ type: 'error', message: 'Link failed', detail: UNWRITTEN, details: e.message }); }
  const ok = await testEvent();
  menu();
  const { response } = await popups.ask({ type: ok ? 'info' : 'error',
    message: ok ? 'Claude Code is linked' : 'Hooks are set, but nothing arrived',
    detail: ok ? 'A test event reached LOUPE. New Claude sessions show on the island. Sessions that are already open show after you restart them.'
      : 'My test event did not reach me within 3 seconds. Sessions and prompts may not show here.',
    details: ok ? '' : `node: ${nodeInfo.path}\nrelay: ${RELAY.replace(/\\/g, '/')}`,
    buttons: ok ? ['OK'] : ['Link details', 'Close'], defaultId: 0, cancelId: ok ? 0 : 1 });
  if (!ok && response === 0) hookCheck();
}

function hookCheck(autoFix, onlyIfBad) {
  const node = findNode().version;
  menu(); // Node.js may have been installed since launch
  const { settings, bad } = readSettings(), r = hooks.check(settings, RELAY);
  const ago = lastEvent ? `${Math.round((Date.now() - lastEvent) / 1000)} s ago${lastName ? `, ${lastName}` : ''}` : 'none since LOUPE started';
  const lines = [
    `node: ${node ? `${node}${MAC ? ` (${nodeInfo.path})` : ''}` : 'not found, install Node.js'}`,
    `relay: ${RELAY.replace(/\\/g, '/')}${fs.existsSync(RELAY) ? '' : ' (missing)'}`,
    bad ? `settings.json can't be read: ${bad}` : '',
    pipeBad ? `connection: not open (${pipeBad})` : '',
    '', ...r.events.map(e => `${(e.ok ? 'ok' : e.count > 1 ? 'twice' : 'missing').padEnd(10)}${e.name}`),
    ...(r.stale.length ? ['', 'Old relay paths:', ...r.stale] : []),
    ...(r.coucou.length ? ['', 'Coucou hooks:', ...r.coucou] : []),
    '', `Last event: ${ago}`,
  ];
  const ok = r.ok && !!node && !bad && !pipeBad;
  const fixable = !r.ok && !bad;
  if (onlyIfBad && ok) return;
  const L = linkState(), list = lines.filter((l, i) => l || lines[i - 1]).join('\n').trim();
  const why = { node: 'I could not find Node.js, so sessions and prompts may not reach me.', pipe: 'I could not open my connection, so sessions and prompts stay in Claude.' }[L.state]
    || `${L.problem.replace(/\.$/, '')}, so sessions and prompts may not show here.`;
  (autoFix && fixable ? Promise.resolve({ response: 0 }) : popups.ask({
    type: ok ? 'info' : L.state === 'none' ? 'warning' : 'error', message: ok ? 'Claude Code hooks are set' : 'Claude Code hooks need a look',
    ...(ok ? { box: list, mono: true } : { details: list }),
    detail: ok ? '' : why + (fixable ? ' Fix hooks backs up settings.json, then replaces old LOUPE and Coucou hooks. Other hooks stay.' : ''),
    buttons: fixable ? ['Fix hooks', 'Close'] : ['Close'], defaultId: 0, cancelId: fixable ? 1 : 0,
  })).then(({ response }) => {
    if (!fixable || response !== 0) return;
    try { writeFix(settings); } catch (e) { return popups.ask({ type: 'error', message: 'Fix failed', detail: UNWRITTEN, details: e.message }); }
    menu();
    hookCheck(); // show the result
  });
}

// The windows only show LOUPE's own page: no navigation away, no popups; http(s) links open in the browser.
const httpUrl = u => { try { return ['http:', 'https:'].includes(new URL(u).protocol); } catch { return false; } };
function lockDown(w) {
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.webContents.setWindowOpenHandler(({ url }) => { if (httpUrl(url)) shell.openExternal(url); return { action: 'deny' }; });
}

app.whenReady().then(() => {
  try { fs.mkdirSync(path.dirname(RELAY), { recursive: true }); fs.copyFileSync(path.join(__dirname, 'relay.js'), RELAY); }
  catch (e) { console.log('relay copy failed', e.message); }
  // LOUPE's text is light: keep native parts (Mac material, title bars, scrollbars, field menus, pickers) dark in light mode too
  nativeTheme.themeSource = 'dark';
  const d = screen.getPrimaryDisplay().bounds;
  win = new BrowserWindow({
    width: W, height: H, x: Math.round(d.x + (d.width - W) / 2), y: d.y,
    frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, hasShadow: false,
    // Mac: a panel floats over full-screen apps; larger-than-screen lets a frameless window sit over the menu bar at y=0
    // Windows: 'toolbar' sets WS_EX_TOOLWINDOW, so docks and Alt+Tab skip it (skipTaskbar only hides the taskbar tab)
    ...(MAC ? { type: 'panel', enableLargerThanScreen: true } : { type: 'toolbar' }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      autoplayPolicy: 'no-user-gesture-required', // cues play unclicked
    },
  });
  lockDown(win);
  win.webContents.on('render-process-gone', (_, d) => crash('renderer gone', d.reason));
  if (MAC) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Windows drops topmost when other apps take focus or raise their own topmost windows: re-assert it,
  // except over a full-screen topmost window in front (the Snipping Tool overlay, a full-screen game)
  const front = MAC ? () => null : frontCheck(win);
  const coveredByOverlay = () => { const f = front(); return !!f && f.covers && f.topmost; };
  let held = false;
  const raise = () => {
    if (win.isDestroyed()) return;
    const covered = coveredByOverlay();
    if (process.env.LOUPE_SNAP && covered !== held) console.log('overlay in front:', covered);
    held = covered;
    if (covered) return;
    win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop();
  };
  raise();
  win.on('always-on-top-changed', raise);
  setInterval(raise, 5000); // events cover most cases; this catches an overlay closing
  win.setIgnoreMouseEvents(true, { forward: true });
  // the main display can change (the MacBook alone has a notch, an external one doesn't): reload in the other shape
  let notchRaw = notch(), notchNow = notchRaw; // notchRaw: the main display's notch; notchNow: the one in use (none on another display)
  const loadIsland = () => win.loadFile('index.html', notchNow ? { query: { notch: `${notchNow.w}x${notchNow.h}` } } : {});
  loadIsland();
  let fullScreen = false; // Mac: the front app's window is full screen (menu bar helper)

  // Mac: the open panel's surface is a native frosted window just under LOUPE's own (a web page can't blur the
  // desktop). The renderer keeps it on the island's rect while open; null hides it.
  let glass = null, blurFit = () => {};
  if (MAC) {
    glass = new BrowserWindow({
      show: false, frame: false, resizable: false, movable: false, focusable: false, skipTaskbar: true, type: 'panel',
      vibrancy: 'hud', visualEffectState: 'active', backgroundColor: '#00000000', roundedCorners: true, hasShadow: false, width: 100, height: 100, // no shadow: it reads as part of the menu bar
      enableLargerThanScreen: true, // its top edge sits above the screen, so only the bottom corners show rounded
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    lockDown(glass);
    glass.setIgnoreMouseEvents(true);
    glass.setAlwaysOnTop(true, 'pop-up-menu'); // over the menu bar, so panel and bar read as one surface; LOUPE's own window stays above
    glass.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    // tint: the menu bar's colour over this Mac's wallpaper (an Aerial, so there is no image to sample); LOUPE_TINT=r,g,b,a overrides
    const tint = process.env.LOUPE_TINT || '18,44,70,.45';
    glass.loadURL(`data:text/html,<style>html{background:rgba(${tint})}</style>`);
  } else if (ACRYLIC) {
    // Windows 11: the Blur slider's surface, an acrylic window just under the island, with the system's rounded corners.
    // Acrylic's own blur is fixed, so the slider sets how much of it shows (window opacity).
    glass = new BrowserWindow({
      show: false, frame: false, resizable: false, movable: false, focusable: false, skipTaskbar: true, hasShadow: false,
      backgroundMaterial: 'acrylic', backgroundColor: '#00000000', roundedCorners: true, width: 100, height: 100,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    lockDown(glass);
    glass.setIgnoreMouseEvents(true);
    glass.setAlwaysOnTop(true, 'screen-saver');
    glass.loadURL('data:text/html,<style>html{background:transparent}</style>');
    try { // no 1px light border round the acrylic (DWMWA_BORDER_COLOR = DWMWA_COLOR_NONE)
      const set = require('koffi').load('dwmapi.dll').func('int __stdcall DwmSetWindowAttribute(intptr_t hwnd, uint32 attr, _In_ uint32 *v, uint32 n)');
      set(Number(glass.getNativeWindowHandle().readBigUInt64LE(0)), 34, [0xFFFFFFFE], 4);
    } catch (e) { console.log('glass border', e.message); }
    let blurRect = null;
    const stack = () => { if (glass.isVisible() && !win.isDestroyed()) { glass.moveTop(); win.moveTop(); } };
    const fit = () => {
      if (glass.isDestroyed()) return;
      const r = blurRect, a = (cfg.blur || 0) / 100;
      if (!r || !a || win.isDestroyed() || !win.isVisible()) return glass.hide();
      const o = win.getBounds(), z = win.webContents.getZoomFactor();
      // at the screen's top edge, start 10px above it so the system's rounded top corners are off-screen (the island's top is square)
      const up = r.y <= 0 ? 10 : 0, w = Math.max(1, Math.round(r.w * z)), h = Math.max(1, Math.round(r.h * z)) + up;
      glass.setBounds({ x: Math.round(o.x + r.x * z), y: Math.round(o.y + r.y * z) - up, width: w, height: h });
      glass.setOpacity(a);
      if (!glass.isVisible()) glass.showInactive();
      stack();
    };
    ipcMain.on('blur-rect', (e, r) => { if (e.sender === win.webContents) { blurRect = r && Number.isFinite(r.w) ? r : null; fit(); } });
    blurFit = fit;
    for (const ev of ['move', 'show', 'hide']) win.on(ev, fit);
    win.on('always-on-top-changed', stack);
  }
  // a reload (display change to or from the notch, renderer crash, resume) drops the renderer that owned the glass;
  // the new one may never hide it (no notch, blur off), so it would stay stuck as an empty panel: hide it until it reports
  if (glass) win.webContents.on('did-start-loading', () => { if (!glass.isDestroyed()) glass.hide(); });
  // Mac: a small helper (mac/menubar.swift) reports where the front app's menus end and where the menu bar icons
  // start; the renderer slides the left ear out of the way when menus reach it. Needs Accessibility for LOUPE.
  let axTrusted = null;   // Mac: whether the menu bar helper has Accessibility (null until it says)
  if (MAC) {
    const bin = app.isPackaged ? path.join(process.resourcesPath, 'menubar') : path.join(__dirname, 'mac', 'bin', 'menubar');
    let mb = null, lastMenubar = null;
    const send = () => { if (lastMenubar && !win.isDestroyed()) { const x = win.getBounds().x; win.webContents.send('menubar', { right: lastMenubar.right - x, status: lastMenubar.status - x }); } };
    const startMenubar = () => {
      if (!fs.existsSync(bin)) return console.log('menubar helper missing', bin);
      // macOS's Accessibility dialog once ever (a marker in userData). After that a missing grant shows in the tray.
      const marker = path.join(app.getPath('userData'), 'asked-accessibility');
      const first = !fs.existsSync(marker);
      if (first) try { fs.writeFileSync(marker, new Date().toISOString()); } catch {}
      mb = require('child_process').spawn(bin, first ? ['--prompt'] : [], { stdio: ['pipe', 'pipe', 'ignore'] });
      let buf = '';
      mb.stdout.on('data', d => {
        buf += d; const lines = buf.split('\n'); buf = lines.pop();
        for (const l of lines) try {
          const m = JSON.parse(l);
          if (process.env.LOUPE_SNAP) console.log('menubar', l);
          if (axTrusted !== !!m.trusted) { axTrusted = !!m.trusted; try { menu(); } catch {} }
          if (typeof m.front === 'string') setFront(m.front === 'com.anthropic.claudefordesktop');
          if (typeof m.fs === 'boolean' && m.fs !== fullScreen) { fullScreen = m.fs; if (!notchNow) sendCfg(); }
          if (m.trusted) { lastMenubar = m; send(); }
        } catch {}
      });
      mb.on('exit', () => { mb = null; if (!quitting) setTimeout(startMenubar, 5000); });
    };
    let quitting = false;
    app.on('before-quit', () => { quitting = true; if (mb) mb.kill(); });
    win.webContents.on('did-finish-load', send);
    startMenubar();
  }

  ipcMain.on('glass', (_, r) => {
    if (!glass) return;
    if (!r) return glass.hide();
    const o = win.getBounds(), z = win.webContents.getZoomFactor(); // renderer px are CSS px: scale by the Size zoom
    glass.setBounds({ x: Math.round(o.x + r.x * z), y: Math.round(o.y + r.y * z), width: Math.round(r.w * z), height: Math.round(r.h * z) });
    if (!glass.isVisible()) { glass.showInactive(); win.moveTop(); }
  });

  // island under the cursor takes clicks, the rest of the window passes them through
  // a fast exit can leave the whole window between two mouse events, and then the island never gets mouseleave
  // and the panel stays open. While hovered, check the cursor and send the leave ourselves.
  let hoverPoll = null;
  let hovering = false; // the cursor is on the island: it never slides out from under it (avoid, below)
  ipcMain.on('hover', (_, on) => {
    hovering = on;
    win.setIgnoreMouseEvents(!on && !moving, { forward: true }); // Move island: the whole window takes the mouse
    clearInterval(hoverPoll); hoverPoll = null;
    if (on && !process.env.LOUPE_NOPOLL) hoverPoll = setInterval(() => { // LOUPE_NOPOLL: dev snaps with a synthetic hover
      const p = screen.getCursorScreenPoint(), b = win.getBounds();
      if (p.x < b.x || p.y < b.y || p.x >= b.x + b.width || p.y >= b.y + b.height) win.webContents.send('leave');
    }, 300);
  });
  // open a Code tab session in the Claude app. Terminal sessions have no app id, so nothing happens.
  const openSession = id => {
    const s = sessions.get(id);
    if (s && /^local_[\w-]+$/.test(s.host)) shell.openExternal(`claude://claude.ai/epitaxy/${s.host}`);
  };
  ipcMain.on('open', (_, id) => openSession(id));
  let frontExe = () => '';
  // Windows: the foreground window's program, once a second. Mac: the menu bar helper reports it (setFront above).
  if (!MAC) try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll'), kernel32 = koffi.load('kernel32.dll');
    const fg = user32.func('intptr_t __stdcall GetForegroundWindow()');
    const pidOf = user32.func('uint32 __stdcall GetWindowThreadProcessId(intptr_t hwnd, _Out_ uint32 *pid)');
    const open = kernel32.func('intptr_t __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)');
    const close = kernel32.func('bool __stdcall CloseHandle(intptr_t h)');
    const image = kernel32.func('bool __stdcall QueryFullProcessImageNameW(intptr_t h, uint32 flags, _Out_ uint16 *name, _Inout_ uint32 *size)');
    const exe = () => {
      const pid = [0]; pidOf(fg(), pid);
      const h = open(0x1000 /* PROCESS_QUERY_LIMITED_INFORMATION */, false, pid[0]);
      if (!h) return '';
      try { const buf = new Uint16Array(1024), size = [1024]; return image(h, 0, buf, size) ? String.fromCharCode(...buf.subarray(0, size[0])) : ''; }
      finally { close(h); }
    };
    frontExe = () => { try { return exe(); } catch { return ''; } };
    let lastFg = 0; // the program is looked up only when the foreground window changed
    setInterval(() => { try { const h = Number(fg()); if (h === lastFg) return; lastFg = h; setFront(/[\\/]claude\.exe$/i.test(exe())); } catch {} }, 1000);
  } catch (e) { console.log('foreground watch off', e.message); }

  ipcMain.on('undo', (_, req) => undo(req));
  app.on('before-quit', () => { for (const [req, p] of pending) if (p.choice) deliver(req); });
  ipcMain.on('answer', (_, { req, choice }) => {
    const p = pending.get(req);
    if (!p) return;
    if (p.choice) return deliver(req); // × after Submit: it was sent, so it goes now
    if (choice && typeof choice === 'object') return hold(req, choice);
    if (p.both) return; // closing the card leaves the question open in the thread and on the board
    deliver(req, choice);
  });

  // Mac menu bar: a 16 pt template image (alpha only, macOS tints it); trayTemplate@2x.png loads with it
  const trayImg = nativeImage.createFromPath(path.join(__dirname, MAC ? 'trayTemplate.png' : 'icon.png'));
  if (MAC) trayImg.setTemplateImage(true);
  tray = new Tray(trayImg);
  tray.setToolTip('LOUPE');
  let islandBox = null; // Windows: the closed island's rect, from the renderer (island-rect below); null while open
  let islandLast = null; // the last closed island's rect, kept while it is open: its size for where you put it
  // the corner card sits where the tray menu opens: it steps aside while the menu shows, as for the flyout
  popups.init({ tray, lockDown, onShow: on => {
    if (inCorner()) win.setOpacity(on || (flyWin && !flyWin.isDestroyed() && flyWin.isVisible()) ? 0 : 1);
  }, keepClear: () => { // alerts open above the corner card: the card you see, not its whole 760 x 460 window
    if (!inCorner()) return null;
    const o = win.getBounds(), z = win.webContents.getZoomFactor(), r = islandBox; // r: CSS px in the window
    return r ? { x: Math.round(o.x + r.x * z), y: Math.round(o.y + r.y * z), width: Math.round(r.w * z), height: Math.round(r.h * z) } : o;
  } });
  // left click: the flyout (a click on the icon while it shows first blurs it, which hides it: don't reopen at once).
  // Right click: LOUPE's own short menu (popups.js). No setContextMenu, which on the Mac would take the left click too.
  let flyHidAt = 0;
  tray.on('click', () => {
    if (flyWin && !flyWin.isDestroyed() && flyWin.isVisible()) return flyWin.hide();
    if (Date.now() - flyHidAt > 300) openFly();
  });
  tray.on('right-click', () => popups.menu(trayMenu()));
  // settings are saved to userData/config.json
  const cfgPath = path.join(app.getPath('userData'), 'config.json');
  const cfg = store.load(cfgPath, { closeDelay: 5000, sound: true, volume: 0.7, goo: true });
  // first run: one window instead of the old native asks (Start with Windows, Link Claude, Processes). Shown once:
  // only where those asks would have shown, and marked seen the moment it opens.
  const needsSetup = () => !cfg.setupSeen && ((app.isPackaged && !cfg.loginSet) || (!cfg.linkAsked && BAD.includes(linkState().state)));
  // where: 'top' = top of the main display, 'above' = bottom edge of the display stacked above it (falls back to 'top'),
  // 'corner' = a card in the main display's bottom right, 12 px inside the work area (above the taskbar).
  // Returns the spot the renderer shapes the island for: 'dock', 'corner' or ''.
  // Mac without a notch: 'corner' (default) or 'top'; top steps down to the corner while an app is full screen
  // or the menu bar hides, so it never sits on an app's toolbar.
  // display: 'main' | 'mouse' (the one the cursor is on, re-checked below) | a display id. A missing id falls back to the main one.
  const targetDisplay = () => {
    const k = cfg.display || 'main';
    if (k === 'mouse') return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    return screen.getAllDisplays().find(d => String(d.id) === k) || screen.getPrimaryDisplay();
  };
  const reshape = () => { // the notch belongs to the main display: on another one the island takes the plain shape
    const n = targetDisplay().id === screen.getPrimaryDisplay().id ? notchRaw : null;
    if (!!n !== !!notchNow || (n && (n.w !== notchNow.w || n.h !== notchNow.h))) { notchNow = n; loadIsland(); }
  };
  const menuBarHidden = () => { const d = targetDisplay(); return d.workArea.y === d.bounds.y; };
  const whereNow = () => MAC ? (cfg.where === 'top' ? 'top' : 'corner') : cfg.where || 'top';
  // Windows: top drops to the corner while a full-screen app is in front (fsFront), as on the Mac
  let fsFront = false;
  const avoid = { dx: 0, cx: 0, cy: 0, tx: 0, orb: false, torb: false }; // Windows: the step off an app's controls and off a toast (below), never saved
  let toastSync = () => {}; // Windows: starts or stops the toast poll (below), after every config change
  const inCorner = () => MAC ? !notchNow && (cfg.where !== 'top' || fullScreen || menuBarHidden())
    : cfg.where === 'corner' || ((cfg.where || 'top') === 'top' && fsFront);
  // Windows: dragged (cfg.cx/cy), the corner card goes anywhere on its display (islandcfg.freeBox)
  const freeNow = () => !MAC && typeof cfg.cx === 'number' && typeof cfg.cy === 'number';
  const islSize = () => { const z = win.webContents.getZoomFactor(), r = islandLast; return r ? { iw: r.w * z, ih: r.h * z } : { iw: 220, ih: 40 }; };
  const homeBox = D => freeNow()
    ? islandcfg.freeBox({ bounds: D.bounds, w: W, h: H, cx: cfg.cx, cy: cfg.cy, ...islSize(), left: !!cfg.aleft, down: !!cfg.adown })
    : islandcfg.cornerBox({ wa: D.workArea, bounds: D.bounds, w: W, h: H, cx: null, cy: null, mac: MAC }); // Mac: equal gap to the right and bottom edges, beside a centred Dock
  const place = () => {
    if (win.isDestroyed()) return '';
    if (inCorner()) {
      const c = homeBox(targetDisplay());
      win.setBounds({ x: Math.round(c.x + avoid.cx + avoid.tx), y: Math.round(c.y + avoid.cy), width: W, height: H });
      return 'corner';
    }
    const p = targetDisplay().bounds;
    const up = !MAC && cfg.where === 'above' && screen.getAllDisplays().map(x => x.bounds)
      .find(b => b.y + b.height === p.y && b.x < p.x + p.width && b.x + b.width > p.x);
    const d = up || p;
    // cfg.dx: where the island was dragged to, from the centre (#10). Clamped so the open panel stays on screen.
    const lim = d.width / 2 - 230, dx = MAC ? 0 : Math.max(-lim, Math.min(lim, (cfg.dx || 0) + avoid.dx));
    win.setBounds({ x: Math.round(d.x + (d.width - W) / 2 + dx), y: up ? d.y + d.height - H : d.y, width: W, height: H });
    return up ? 'dock' : '';
  };
  let shapeT = null;
  const displays = () => {
    if (win.isDestroyed()) return;
    reshape(); place(); sendCfg();
    if (MAC) { clearTimeout(shapeT); shapeT = setTimeout(() => { notchRaw = notch(); reshape(); }, 800); } // notch() asks osascript: once things settle
  };
  // Windows can fire these before the new layout has settled, or not at all (a monitor waking, an input switch):
  // place again once it has, on wake and unlock too, and a slow look that snaps a stranded island back.
  const displaysAgain = () => { displays(); setTimeout(displays, 400); setTimeout(displays, 1500); };
  screen.on('display-added', displaysAgain);
  screen.on('display-removed', displaysAgain);
  screen.on('display-metrics-changed', displaysAgain);
  powerMonitor.on('resume', displaysAgain);
  powerMonitor.on('unlock-screen', displaysAgain);
  setInterval(() => {
    if (win.isDestroyed()) return;
    const b = win.getBounds(), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const inside = r => cx >= r.x && cx < r.x + r.width && cy >= r.y && cy < r.y + r.height;
    // 'above' sits on the display over the main one, so any display counts there
    const ok = cfg.where === 'above' ? screen.getAllDisplays().some(d => inside(d.bounds)) : inside(targetDisplay().bounds);
    if (!ok) displays();
  }, 5000);
  // Windows: no cue sounds while ZLEEP has the screens off (zleep.js). Looked at once a second, only while Sounds is on.
  let quiet = false;
  if (!MAC) {
    const zleep = require('./zleep'), marker = zleep.markerPath();
    setInterval(() => {
      const q = !!cfg.sound && zleep.active(marker);
      if (q !== quiet) { quiet = q; sendCfg(); }
    }, 1000);
  }
  const sendCfg = () => {
    if (win.isDestroyed()) return;
    const L = islandcfg.effective(cfg, MAC);
    win.webContents.setZoomFactor(notchNow ? 1 : L.size === 'small' ? 0.85 : L.size === 'large' ? 1.15 : 1); // Size (#10); the notch keeps its fit
    const spot = place();
    // the orb alone: the corner's Dot look, the top's Dot look (not at the notch), or a Windows card over an app's controls
    const orb = spot === 'corner' ? L.lookCorner === 'dot' || avoid.orb || avoid.torb : spot === '' && !notchNow && L.lookTop === 'dot';
    const free = spot === 'corner' && freeNow();
    win.webContents.send('config', { ...cfg, ...L, quiet, spot, orb, menubar: MAC && !notchNow && spot === '', procsOk: !MAC,
      canDrag: !MAC && (!L.lockPos || !!moving), moving: !!moving, aleft: free && !!cfg.aleft, adown: free && !!cfg.adown });
    toastSync();
  };
  const saveCfg = () => store.save(cfgPath, cfg);
  // a new target display: its notch shape, its edge, its work area
  let dispId = null;
  const retarget = () => { dispId = targetDisplay().id; if (win.isDestroyed()) return; reshape(); place(); sendCfg(); };
  dispId = targetDisplay().id; reshape(); // the saved display, before the first config goes out
  // 'mouse' follows the cursor: a cheap look every 1.5 s, and only while that is the setting
  setInterval(() => { if (cfg.display === 'mouse' && targetDisplay().id !== dispId) retarget(); }, 1500);
  // Windows: keep off the front app's controls. About once a second UI Automation (uia.js, in a worker) says which
  // controls sit under the island. Top: slide along the edge to the nearest clear stretch (avoid.dx, on top of your
  // own cfg.dx), back home once it clears. Corner: fold to the orb, then step up or left. Nothing is sampled while
  // the island is hidden, open, hovered or sliding, and no answer means stay put.
  if (!MAC) {
    const { clearSpot, cornerSteps, steady } = require('./avoid');
    const box = steady(); // the closed island's rect once it holds still: never one caught mid-morph
    let toastLeft = null; // a toast's left edge (DIP) while it shows over the corner
    let worker = null, wid = 0, busy = false, broken = false, tween = null, lastKey = '', lastAt = 0, lastSpot = '', card = null;
    ipcMain.on('island-rect', (e, r) => {
      if (e.sender !== win.webContents) return;
      box.set(islandBox = r, Date.now());
      if (r) islandLast = r;
    });
    // one request at a time; a worker silent for 3 s is dropped (a hung app) and a fresh one starts next time
    const probe = req => new Promise(res => {
      if (!worker) {
        worker = new (require('worker_threads').Worker)(`require(${JSON.stringify(path.join(__dirname, 'uia.js'))})`, { eval: true });
        worker.on('error', e => { crash('uia', e); worker = null; });
      }
      const w = worker, id = ++wid;
      const done = runs => { clearTimeout(t); w.off('message', on); res(runs); };
      const on = m => { if (m.id !== id) return; if (m.error) { broken = true; crash('uia', m.error); } done(m.error ? null : m.runs); };
      const t = setTimeout(() => { done(null); w.terminate(); if (worker === w) worker = null; }, 3000);
      w.on('message', on);
      w.postMessage({ id, ...req });
    });
    // controls under a DIP rect, as DIP x runs: rows across its middle and near its bottom edge (physical px for UIA)
    // An answer that comes back after the island opened, moved or changed shape is about a rect that is gone: no answer.
    const under = async (r, step) => {
      const p = screen.dipToScreenRect(null, r), was = box.get(Date.now());
      const runs = await probe({ rows: [p.y + p.height * 0.5, p.y + p.height - 3], x0: p.x, x1: p.x + p.width, step });
      if (hovering || box.get(Date.now()) !== was) return null;
      return runs && runs.map(([l, rr]) => { const q = screen.screenToDipRect(null, { x: l, y: p.y, width: rr - l, height: 1 }); return [q.x, q.x + q.width]; });
    };
    // board B's slide: .6 s, ease out
    const slide = to => {
      clearInterval(tween);
      const from = { ...avoid }, t0 = Date.now();
      tween = setInterval(() => {
        const t = Math.min(1, (Date.now() - t0) / 600), e = 1 - (1 - t) ** 4; // shortcut: ease-out quart, near the mock's cubic-bezier(.32,.72,0,1)
        for (const k of ['dx', 'cx', 'cy', 'tx']) if (k in to) avoid[k] = from[k] + (to[k] - from[k]) * e;
        if (!win.isDestroyed()) place();
        if (t === 1) { clearInterval(tween); tween = null; }
      }, 16);
    };
    const orb = on => { if (avoid.orb !== on) { avoid.orb = on; sendCfg(); } };
    const tick = async () => {
      if (win.isDestroyed()) return;
      const rect = box.get(Date.now());
      const f = front(); // full screen: a window over the whole display that isn't the desktop or the taskbar
      const full = !!f && f.covers && !f.topmost && !/^(Progman|WorkerW|Shell_TrayWnd)$/.test(f.cls);
      if (full !== fsFront) { fsFront = full; sendCfg(); }
      // locked, moving, or a card hanging from its left or top edge (where you put it): it stays, no sliding off
      // an app's controls. The steps (avoid.js) only go up and left, so they suit only a card facing up and left.
      if (cfg.lockPos || moving || (freeNow() && (cfg.aleft || cfg.adown))) {
        if (avoid.dx || avoid.cx || avoid.cy) { clearInterval(tween); tween = null; Object.assign(avoid, { dx: 0, cx: 0, cy: 0 }); place(); }
        return orb(false);
      }
      const spot = inCorner() ? 'corner' : (cfg.where || 'top') === 'top' ? 'top' : '';
      if (spot !== lastSpot) { lastSpot = spot; card = null; clearInterval(tween); tween = null; Object.assign(avoid, { dx: 0, cx: 0, cy: 0 }); orb(false); place(); }
      if (!spot || broken || busy || tween || hovering || !rect || win.getOpacity() === 0 || toastLeft != null) return; // a toast on screen has the say
      // the same window, island and spot as last time: look again every 5 s only (a new tab, a toolbar that changed)
      const key = JSON.stringify([f && f.h, f && f.rect, rect, avoid]);
      if (key === lastKey && Date.now() - lastAt < 5000) return;
      busy = true;
      try {
        const b = win.getBounds(), z = win.webContents.getZoomFactor();
        const ir = { x: b.x + rect.x * z, y: b.y + rect.y * z, width: rect.w * z, height: rect.h * z }; // the island, DIP
        const g = 8, clear = runs => runs && !runs.length;
        if (spot === 'top') {
          const d = targetDisplay().bounds, lim = d.width / 2 - 230, own = Math.max(-lim, Math.min(lim, cfg.dx || 0));
          const homeX = ir.x - (b.x - Math.round(d.x + (d.width - W) / 2 + own)); // where it sits with no avoid.dx
          const at = x => ({ x: x - g, y: ir.y, width: ir.width + 2 * g, height: ir.height });
          const here = await under(at(ir.x), 16);
          if (!here) return;
          if (avoid.dx) { const home = await under(at(homeX), 16); if (clear(home)) return slide({ dx: 0 }); }
          if (!here.length) return;
          const runs = await under({ x: d.x, y: ir.y, width: d.width, height: ir.height }, 24);
          const x = runs && clearSpot({ home: homeX, w: ir.width, lo: homeX - lim - own, hi: homeX + lim - own + ir.width, runs, gap: g });
          if (x != null && Math.abs(x - homeX - avoid.dx) > 2) slide({ dx: x - homeX });
          return;
        }
        // corner: the card's own spot (avoid.cx/cy = 0) is clear again: unfold there
        const homeR = { x: ir.x - avoid.cx, y: ir.y - avoid.cy, width: ir.width, height: ir.height };
        if (!avoid.orb) {
          const here = await under(ir, 12);
          if (!here || !here.length) return;
          card = { width: ir.width, height: ir.height };
          return orb(true); // the orb is smaller: the next look measures it
        }
        const own = homeBox(targetDisplay());
        if (card && clear(await under({ x: cfg.aleft && freeNow() ? own.x : own.x + W - card.width, y: cfg.adown && freeNow() ? own.y : own.y + H - card.height, ...card }, 12))) {
          orb(false); return slide({ cx: 0, cy: 0 });
        }
        if (clear(await under(ir, 12))) return;
        for (const [cx, cy] of cornerSteps()) {
          const runs = await under({ ...homeR, x: homeR.x + cx, y: homeR.y + cy }, 12);
          if (!runs) return;
          if (!runs.length) return (cx !== avoid.cx || cy !== avoid.cy) && slide({ cx, cy });
        }
      } finally { busy = false; lastKey = JSON.stringify([f && f.h, f && f.rect, rect, avoid]); lastAt = Date.now(); }
    };
    setInterval(() => tick().catch(e => crash('avoid', e)), 1000);
    // Corner: step left of a Windows toast or the Notification Center (toast.js, a few user32 calls: cheap, no UIA),
    // fold the card to the orb meanwhile, slide back and unfold when it is gone. Polled every 700 ms, only while it applies.
    let toastT = null, toastOff = false;
    const release = () => {
      toastLeft = null;
      if (avoid.torb) { avoid.torb = false; sendCfg(); }
      if (avoid.tx) slide({ tx: 0 });
    };
    const toastTick = () => {
      if (win.isDestroyed() || hovering) return; // never out from under the cursor
      let t = null;
      try {
        const r = require('./toast').findToast(screen.dipToScreenRect(null, targetDisplay().workArea));
        t = r && screen.screenToDipRect(null, r);
      } catch (e) { toastOff = true; crash('toast', e); return toastSync(); }
      if (!t) return toastLeft != null && release();
      if (toastLeft != null && Math.abs(t.x - toastLeft) < 2) return;
      const first = toastLeft == null;
      toastLeft = t.x;
      const b = win.getBounds(), z = win.webContents.getZoomFactor(), r = islandBox;
      const right = r ? b.x + (r.x + r.w) * z : b.x + b.width; // the island's right edge, DIP
      if (first && !avoid.torb) { avoid.torb = true; sendCfg(); }
      slide({ tx: Math.min(0, t.x - 12 - right + avoid.tx) }); // only ever left, out of a toast's way
    };
    toastSync = () => {
      const on = !toastOff && inCorner() && !moving && !(freeNow() && (cfg.aleft || cfg.adown)) && islandcfg.effective(cfg, MAC).notifyAside;
      if (on && !toastT) toastT = setInterval(toastTick, 700);
      else if (!on && toastT) { clearInterval(toastT); toastT = null; }
      if (!on && (toastLeft != null || avoid.torb)) release();
    };
  }
  // Hush add-on (hush.js). LOUPE owns its startup, so it rides on LOUPE's own. hushHeld(): is Hush's per-login lock
  // taken (the Hush app still running)? Asked through kernel32 (a named mutex) or libc (an flock on the Mac), so no
  // process starts every 5 s. The Mac check takes the lock for a moment and lets go at once.
  const HUSH_STATE = MAC ? path.join(os.homedir(), 'Library', 'Application Support', 'Hush') : path.join(process.env.LOCALAPPDATA || '', 'Hush');
  let hushHeld = () => false;
  try {
    if (MAC) {
      const flock = require('koffi').load('/usr/lib/libSystem.B.dylib').func('int flock(int fd, int op)');
      hushHeld = () => {
        let fd;
        try { fd = fs.openSync(path.join(HUSH_STATE, 'hush.lock'), 'r'); } catch { return false; } // no lock file: no Hush yet
        try { if (flock(fd, 2 | 4) !== 0) return true; flock(fd, 8); return false; } // LOCK_EX | LOCK_NB, then LOCK_UN
        finally { fs.closeSync(fd); }
      };
    } else {
      const k32 = require('koffi').load('kernel32.dll');
      const openMutex = k32.func('intptr_t __stdcall OpenMutexW(uint32 access, bool inherit, str16 name)');
      const closeHandle = k32.func('bool __stdcall CloseHandle(intptr_t h)');
      hushHeld = () => { const h = openMutex(0x00100000, false, 'Local\\Hush'); if (h) closeHandle(h); return !!h; }; // SYNCHRONIZE
    }
  } catch (e) { crash('hush lock check', e); }
  let onHushState = () => {}; // set by the Hush setup flow below
  const hushBundled = app.isPackaged ? path.join(process.resourcesPath, 'hush', MAC ? 'hush.py' : 'Hush.exe') : null; // the Hush inside this install
  const hush = require('./hush').create({ dir: path.join(app.getPath('userData'), 'hush'), mac: MAC,
    bundled: hushBundled, bundledVersion: hushBundled ? require('./hush').bundledVersion(hushBundled) : '',
    flag: path.join(HUSH_STATE, 'loupe.json'), held: hushHeld,
    onChange: () => { menu(); onHushState(); }, log: m => crash('hush', m) });
  // both installed: LOUPE takes Hush in once, so there is one tray icon. Turn off Hush in the tray keeps it off.
  const hushApp = MAC ? path.join(os.homedir(), 'Library', 'LaunchAgents', 'com.gigolajulian.hush.plist')
    : path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Hush', 'Hush.exe');
  if (!('hush' in cfg) && fs.existsSync(hushApp)) { cfg.hush = true; saveCfg(); }
  if (hush && cfg.hush) hush.enable();
  let hushStopped = false; // quit waits for Hush to give back any mute it holds
  if (hush) app.on('before-quit', e => {
    if (hushStopped) return;
    hushStopped = true;
    if (hush.state().phase !== 'running') return void hush.quit();
    e.preventDefault(); hush.quit().then(() => app.quit());
  });
  // Dictation (Windows): off by default, Settings > Dictation. dictate.js runs the keys, Whisper and the paste.
  const dict = MAC ? null : require('./dictate').create({ win, cfg, saveCfg, dir: app.getPath('userData'),
    frontExe: () => frontExe(), log: m => crash('dictation', m),
    gameOn: () => { const m = parentsOf(); return !!m && [...m.values()].some(p => /^r5apex/i.test(p.exe)); } });
  if (dict && cfg.dictate) dict.enable();
  ipcMain.on('dict-audio', (e, a) => { if (dict && e.sender === win.webContents) dict.done(a); });
  const pickWhisper = async () => {
    const r = await dialog.showOpenDialog({ title: 'The whisper.cpp folder (whisper-cli.exe and a ggml model)', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return;
    cfg.whisperDir = r.filePaths[0]; saveCfg();
    if (!dict.findWhisper(cfg.whisperDir)) popups.ask({ type: 'error', message: 'No Whisper there', detail: 'I did not find whisper-cli.exe and a ggml-*.bin model in that folder or one under it. Dictation needs both.' });
  };
  let keysWin = null;
  const hushKeys = () => {
    if (keysWin && !keysWin.isDestroyed()) return keysWin.focus();
    keysWin = new BrowserWindow({ width: 440, height: 480, resizable: false, minimizable: false, maximizable: false,
      autoHideMenuBar: true, backgroundColor: '#101114', title: 'Discord keys for Hush', icon: path.join(__dirname, 'icon.png'),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    lockDown(keysWin);
    keysWin.loadFile(path.join(__dirname, 'hush-keys.html'));
  };
  // the same keys Hush's installer writes: user env vars on Windows (values go in on stdin, never on a command line), the
  // keys.json file (mode 600) on the Mac
  // save the two Discord values, from the keys window or the clipboard watcher: resolves '' or a line for the user.
  // Also put into this process's env, which a Hush started later inherits.
  const saveHushKeys = async (id, secret) => {
    id = String(id || ''); secret = String(secret || '');
    if (!/^\d{15,22}$/.test(id)) return 'The Client ID is a long number, from the OAuth2 page.';
    if (!/^[\w-]{16,64}$/.test(secret)) return 'That secret does not look right. Reset Secret and copy it again.';
    if (MAC) {
      try { require('./hush').saveMacKeys(path.join(HUSH_STATE, 'keys.json'), id, secret); }
      catch (err) { crash('hush keys', err); return hs.UNSAVED; }
    } else {
      const bad = await new Promise(res => { // why it failed, or '': never PowerShell's own text, the secret was its input
        const p = require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
          "$id,$s = @($input); [Environment]::SetEnvironmentVariable('DISCORD_CLIENT_ID',$id,'User'); [Environment]::SetEnvironmentVariable('DISCORD_CLIENT_SECRET',$s,'User')"],
          { windowsHide: true, timeout: 20e3 }, e => res(!e ? '' : e.killed ? 'timed out' : `powershell ${e.code}`));
        p.stdin.end(`${id}\n${secret}\n`);
      });
      if (bad) { crash('hush keys', bad); return hs.UNSAVED; }
    }
    process.env.DISCORD_CLIENT_ID = id; process.env.DISCORD_CLIENT_SECRET = secret;
    return '';
  };
  ipcMain.handle('hush-keys', (e, k) => {
    if (!keysWin || keysWin.isDestroyed() || e.sender !== keysWin.webContents) return 'Not allowed';
    if (!k) return shell.openExternal('https://discord.com/developers/applications'), '';
    return saveHushKeys(k.id, k.secret);
  });

  // Hush setup (hushsetup.js): a clipboard watcher that saves the Discord keys as they are copied, a guide window with
  // Discord beside it, and terminals that run Claude. Progress goes to the settings window and the guide window as
  // 'hush-setup-event' { step }. The secret is never logged or sent to a window.
  const hs = require('./hushsetup');
  let hushWin = null, awaitRun = false, lastHushErr = '', guideWatch = false;
  const hsEmit = ev => { for (const w of [setupWin, hushWin]) if (w && !w.isDestroyed()) w.webContents.send('hush-setup-event', ev); };
  const fromHs = e => [setupWin, hushWin].some(w => w && !w.isDestroyed() && e.sender === w.webContents);
  const hushWatch = hs.watcher({ read: () => clipboard.readText(), save: saveHushKeys, emit: hsEmit, clear: () => clipboard.clear(),
    onSaved: async () => { // the same as ticking Hush on in Settings, plus a restart: a Hush that is already running has not read the keys
      awaitRun = true; lastHushErr = '';
      if (!cfg.hush) { cfg.hush = true; saveCfg(); }
      await hush.stop(); hush.enable(); menu();
    } });
  // Hush's status after a save: running, or what went wrong
  onHushState = () => {
    if (!awaitRun) return;
    const h = hush.state();
    if (h.phase === 'running' && h.keys !== false && ['connected to Discord', 'muting Discord', 'Discord not running', 'paused'].includes(h.status)) { awaitRun = false; hsEmit({ step: 'running' }); }
    else if (h.phase === 'failed' && h.note && h.note !== lastHushErr) { lastHushErr = h.note; hsEmit({ step: 'error', text: h.note }); }
    else if (h.phase === 'running' && h.keys !== false && h.status && h.status !== 'starting' && h.status !== lastHushErr) { lastHushErr = h.status; hsEmit({ step: 'error', text: h.status }); }
  };
  const discordUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' && x.hostname === 'discord.com'; } catch { return false; } };
  function openHushSetup() {
    if (hushWin && !hushWin.isDestroyed()) { hushWin.show(); return hushWin.focus(); }
    hushWin = new BrowserWindow({ width: 1100, height: 720, minWidth: 800, minHeight: 520, autoHideMenuBar: true,
      backgroundColor: '#101114', title: 'Set up Hush', icon: path.join(__dirname, 'icon.png'),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    lockDown(hushWin);
    hushWin.loadFile(path.join(__dirname, 'hush-setup.html'));
    // Discord on the right 62%: its own session, no preload, nothing injected into it and its page never read
    const view = new WebContentsView({ webPreferences: { partition: 'persist:discord', sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const wc = view.webContents, w = hushWin;
    w.contentView.addChildView(view);
    const fit = () => { if (w.isDestroyed()) return; const [cw, ch] = w.getContentSize(), x = Math.round(cw * 0.38); view.setBounds({ x, y: 0, width: cw - x, height: ch }); };
    fit(); w.on('resize', fit);
    wc.setWindowOpenHandler(({ url }) => { if (discordUrl(url)) wc.loadURL(url); else if (httpUrl(url)) shell.openExternal(url); return { action: 'deny' }; });
    wc.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    const page = url => { if (!w.isDestroyed()) w.webContents.send('hush-setup-event', { step: 'page', url }); };
    wc.on('did-navigate', (_, url) => page(url));
    wc.on('did-navigate-in-page', (_, url, main) => { if (main) page(url); });
    wc.loadURL('https://discord.com/developers/applications');
    w.on('closed', () => { if (!wc.isDestroyed()) wc.close(); hushWin = null; if (guideWatch) hushWatch.stop(); });
  }
  // write the prompt to a file in the settings folder and open a terminal that runs claude on it
  const launchClaude = async (text, file, chrome) => {
    const claudePath = hs.findClaude();
    if (!claudePath) return { ok: false, why: 'no-claude' };
    const dir = app.getPath('userData'), promptFile = path.join(dir, file);
    try { fs.writeFileSync(promptFile, text, 'utf8'); } catch (err) { crash('hush setup', err); return { ok: false, why: 'write' }; }
    const { cmd, args } = hs.launchArgs({ platform: process.platform, claudePath, promptFile, chrome, cwd: dir });
    return new Promise(res => {
      const c = require('child_process').spawn(cmd, args, { detached: true, stdio: 'ignore', cwd: dir });
      c.once('error', err => { crash('hush setup launch', err); res({ ok: false, why: 'launch' }); });
      c.once('spawn', () => { c.unref(); res({ ok: true }); });
    });
  };
  ipcMain.handle('hush-setup', async (e, mode) => {
    if (!fromHs(e)) return { ok: false, why: 'not-allowed' };
    if (mode === 'cancel') { hushWatch.stop(); return { ok: true }; }
    if (mode === 'guide') { guideWatch = true; openHushSetup(); hushWatch.start(); return { ok: true }; }
    if (mode !== 'claude') return { ok: false, why: 'bad-mode' };
    const r = await launchClaude(hs.prompts.setup(), 'hush-setup-prompt.txt', true);
    if (r.ok) { guideWatch = false; hushWatch.start(); }
    return r;
  });
  // the add-on fix prompt (hushsetup.js prompts.fix) from an add-on's last error, the version, the OS and the log tail
  const addonFixText = a => {
    const addon = a && a.addon;
    if (addon !== 'hush' && addon !== 'dictation') return null;
    const h = addon === 'hush' ? hush.state() : dict && dict.state();
    const error = !h ? 'Dictation is not available on this OS' : h.lastError || h.note || (addon === 'dictation' && !h.whisper ? 'No whisper.cpp model found in the folder picked in Settings' : 'It is not running');
    const dir = app.getPath('userData');
    return hs.prompts.fix({ addon, error, version: app.getVersion(), os: `${MAC ? 'macOS' : 'Windows'} ${os.release()}`, dir, log: hs.tail(path.join(dir, 'loupe.log'), 40) });
  };
  ipcMain.handle('addon-fix', async (e, a) => {
    if (!fromSetup(e)) return { ok: false, why: 'not-allowed' };
    const text = addonFixText(a);
    return text ? launchClaude(text, 'addon-fix-prompt.txt', false) : { ok: false, why: 'bad-addon' };
  });
  ipcMain.handle('addon-fix-text', (e, a) => (fromSetup(e) ? addonFixText(a) : null));
  // Windows: drag the island sideways along its edge (#10), or the corner anywhere on its display. dx, dy: the
  // cursor travel since the press, in CSS px. Lock position (cfg.lockPos) holds it where it is.
  // The corner card keeps the side it hangs from while you drag, then turns to face the display's middle (anchorAt).
  // Edges and the middle snap (snapFree); Alt drags free. Move island (Settings) drags even while locked.
  let dragFrom = null;
  const setAnchor = a => Object.assign(cfg, { cx: a.cx, cy: a.cy, aleft: a.left, adown: a.down });
  ipcMain.on('drag', (_, { phase, dx, dy = 0, alt = false }) => {
    if (MAC || (cfg.lockPos && !moving)) return;
    const z = win.webContents.getZoomFactor(), corner = inCorner();
    const S = islSize();
    if (phase === 'start' || !dragFrom) dragFrom = { D: targetDisplay() }; // one display for the whole drag
    const D = dragFrom.D;
    if (phase === 'start' || dragFrom.cx === undefined && dragFrom.dx === undefined) { // where you drop it is yours: start from where it sits now
      if (corner) {
        if (!freeNow()) { const c = homeBox(D); Object.assign(cfg, islandcfg.cornerOff(D.bounds, W, H, c.x, c.y), { aleft: false, adown: false }); }
        Object.assign(dragFrom, { cx: cfg.cx + avoid.cx + avoid.tx, cy: cfg.cy + avoid.cy });
      } else dragFrom.dx = (cfg.dx || 0) + avoid.dx;
      Object.assign(avoid, corner ? { cx: 0, cy: 0, tx: 0 } : { dx: 0 });
    }
    if (corner) {
      const side = { left: !!cfg.aleft, down: !!cfg.adown };
      let p = { cx: dragFrom.cx + dx * z, cy: dragFrom.cy + dy * z };
      if (!alt) p = islandcfg.snapFree({ bounds: D.bounds, wa: D.workArea, ...p, ...S, ...side });
      const c = islandcfg.freeBox({ bounds: D.bounds, w: W, h: H, ...p, ...S, ...side });
      cfg.cx = c.cx; cfg.cy = c.cy;
      if (phase === 'end') setAnchor(islandcfg.anchorAt({ bounds: D.bounds, ...islandcfg.islandAt({ bounds: D.bounds, cx: cfg.cx, cy: cfg.cy, ...S, ...side }), ...S }));
    } else cfg.dx = (dragFrom.dx || 0) + dx * z;
    if (phase === 'end') { dragFrom = null; saveCfg(); sendCfg(); } else place();
  });
  // Move island (Settings > Position): the island takes the mouse and shows Reset and Done until Done, Esc
  // (cancel: back where it was), the Settings window closing or a reload. From the top it becomes the dragged card.
  const moveMode = how => {
    if (MAC || win.isDestroyed()) return;
    if (how === 'start') {
      if (!moving) moving = { where: cfg.where, cx: cfg.cx, cy: cfg.cy, aleft: cfg.aleft, adown: cfg.adown };
      if (!inCorner()) {
        const D = targetDisplay(), S = islSize(), b = win.getBounds(), z = win.webContents.getZoomFactor(), r = islandBox;
        const l = r ? b.x + r.x * z : D.bounds.x + (D.bounds.width - S.iw) / 2, t = r ? b.y + r.y * z : D.workArea.y + 8;
        cfg.where = 'corner'; setAnchor(islandcfg.anchorAt({ bounds: D.bounds, l, t, ...S }));
      }
    } else if (how === 'reset') { cfg.where = 'corner'; delete cfg.cx; delete cfg.cy; delete cfg.aleft; delete cfg.adown; }
    else if (moving) {
      if (how === 'cancel') for (const [k, v] of Object.entries(moving)) { if (v === undefined) delete cfg[k]; else cfg[k] = v; }
      moving = null;
    } else return;
    win.setIgnoreMouseEvents(!moving && !hovering, { forward: true });
    if (!moving) saveCfg();
    toastSync();
    sendCfg(); sendSetup(); menu();
  };
  ipcMain.on('move', (e, how) => { if (e.sender === win.webContents && (how === 'done' || how === 'reset')) moveMode(how); });
  win.webContents.on('did-start-loading', () => { if (moving) moveMode('done'); });
  // Other on a question card: take the keyboard while typing, then give it back
  ipcMain.on('focus', (_, on) => { if (win.isDestroyed()) return; win.setFocusable(on); if (on) win.focus(); });
  win.webContents.on('did-finish-load', sendCfg);
  win.webContents.on('did-finish-load', () => { sentLink = null; menu(); }); // a (re)loaded page needs the link state again
  // Mac: after sleep the panel can stop drawing while events still arrive. Reload it on wake, on unlock and if
  // its renderer dies; the sessions live here in main, so nothing is lost.
  if (MAC) {
    win.webContents.on('did-finish-load', push); // a reload starts with an empty list: refill it
    const reload = why => setTimeout(() => {
      if (win.isDestroyed()) return;
      if (process.env.LOUPE_SNAP) console.log('reload', new Date().toISOString(), why);
      win.webContents.reload();
    }, 1500);
    win.webContents.on('render-process-gone', (_, d) => reload(`renderer ${d.reason}`));
    powerMonitor.on('resume', () => reload('resume'));
    powerMonitor.on('unlock-screen', () => reload('unlock'));
  }
  const HUSH_SAYS = ['connected to Discord', 'muting Discord', 'Discord not running', 'paused', 'starting']; // else Hush's own error text, shown word for word
  const hushBad = h => h.phase === 'failed' || (h.phase === 'running' && h.keys !== false && !!h.status && !HUSH_SAYS.includes(h.status)); // red; missing keys are setup
  // Hush's status in plain words: the tray row and the flyout tile
  const hushWord = () => {
    const h = hush.state();
    if (h.phase === 'installing' || h.phase === 'off') return h.phase === 'off' ? 'starting' : 'installing';
    if (h.phase === 'standalone') return 'taking over from the Hush app';
    if (h.phase === 'failed') return /Python/.test(h.note || '') ? 'needs Python 3' : h.version ? 'starting again' : 'could not be installed';
    if (h.keys === false) return 'needs Discord keys';
    return h.status || 'starting';
  };
  // Hush (hush.js), in the tray's right-click menu while on: its live status with everything else inside
  const hushRows = () => {
    if (!hush || !cfg.hush) return [];
    const h = hush.state(), dim = label => ({ label, enabled: false }), note = h.note ? [dim(h.note)] : [];
    const items = h.phase === 'installing' || h.phase === 'off' ? []
      : h.phase === 'standalone' ? [dim(`Your Hush app hands over within a few seconds. Before ${MAC ? '1.8.0' : '1.7.0'} it keeps running.`)]
      : h.phase === 'failed' ? [...note, ...(h.version && !/Python/.test(h.note || '') ? [] : [{ label: 'Try again', click: () => hush.enable() }])]
      : h.keys === false ? [{ label: 'Set up Discord keys…', click: hushKeys }]
      : [...note,
        { label: 'Pause', type: 'checkbox', checked: !!h.paused, click: () => hush.send(h.paused ? 'resume' : 'pause') },
        { label: 'Quiet mute (no Discord sound)', type: 'checkbox', checked: !!h.quiet, click: () => hush.send(h.quiet ? 'quiet off' : 'quiet on') },
        { type: 'separator' },
        { label: `Check for updates (${h.version || '?'})`, click: () => hush.update(true) }];
    return [{ label: `Hush: ${hushWord()}`, bad: hushBad(h), submenu: [...items, { type: 'separator' },
      { label: 'Turn off Hush', click: () => applySetting('hush', false, { hush: false }) }] }];
  };
  let sentLink = null;
  menu = () => {
    const L = linkState(), line = linkLine(L.state), bad = BAD.includes(L.state);
    tray.setToolTip(`LOUPE · ${line}`);
    // the island shows a bad link like a needs-you; sent only when it changed
    const lk = JSON.stringify(bad ? L : null);
    if (lk !== sentLink && !win.isDestroyed()) { sentLink = lk; win.webContents.send('link', bad ? L : null); }
    sendSetup(); sendFly(); // every tray, link, Hush and update change ends here: both windows follow it
  };
  // the tray's right-click menu, built fresh each time. Everything else is in the flyout and the Settings window.
  const trayMenu = () => [
    { label: 'Settings…', click: () => openSetup('settings') },
    ...(MAC ? [] : [{ label: 'Lock position', type: 'checkbox', checked: !!cfg.lockPos, click: () => applySetting('lockPos', !cfg.lockPos, { lockPos: !cfg.lockPos }) }]),
    ...hushRows(),
    ...(MAC && axTrusted === false ? [{ label: 'Allow Accessibility for the menu bar slide…', click: () => {
      shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
      say('Accessibility for LOUPE', 'If LOUPE is already on in the list, select it, remove it with −, then add it back with + from Applications. Each new build needs this once.');
    } }] : []),
    ready ? { label: `Restart to update to ${ready}`, accent: true, click: () => install() }
      : { label: `Check for updates (${app.getVersion()})`, enabled: app.isPackaged, click: () => checkUpdates(true) },
    { type: 'separator' },
    { label: 'Quit LOUPE', click: () => app.quit() },
  ];
  // updates: GitHub releases (package.json build.publish). Windows downloads in the background, then asks before it
  // installs (#1): "Restart to update" in a prompt once a day per version, and in the tray. Nothing installs on quit:
  // LOUPE rarely quits on its own (Windows ends it at shutdown), which is how 0.2.14 sat on a downloaded 0.3.0 (#17).
  // The Mac build is unsigned, which Squirrel.Mac refuses, so mac-update.js swaps the app in place instead; a copy it
  // can't swap (run from Downloads, or a folder it can't write) only points at the release.
  let ready = null, manual = false, told = '', checkUpdates = () => {}, install = () => {};
  const say = (message, detail = '') => popups.ask({ message, detail });
  const updateFailed = e => popups.ask({ type: 'error', message: 'Update check failed',
    detail: `Nothing was installed and I am still on ${app.getVersion()}.`, details: String(e.message || e).split('\n')[0] });
  // a failing updater must never stop the island: everything after this (tray menu, pipe) still runs
  if (app.isPackaged) try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = !MAC;
    autoUpdater.autoInstallOnAppQuit = false;
    install = () => autoUpdater.quitAndInstall(true, true); // silent, and LOUPE starts again after
    // userData/updater.log, so a missed update can be traced (#17). Starts over past 256 KB.
    const ulog = path.join(app.getPath('userData'), 'updater.log');
    store.capLog(ulog, 256 << 10);
    const w = lvl => m => fs.appendFile(ulog, `${new Date().toISOString()} ${lvl} ${m}\n`, () => {});
    autoUpdater.logger = { info: w('info'), warn: w('warn'), error: w('error'), debug() {} };
    require('./update-signature').guard(autoUpdater, { app: 'LOUPE', log: autoUpdater.logger.warn,
      sigUrl: v => `https://github.com/loupedesk/loupe/releases/download/v${v}/LOUPE-Setup-${v}.exe.sig` });
    const mac = MAC && require('./mac-update'), macApp = mac && mac.appPath();
    let staging = false, prog = null;
    autoUpdater.on('update-available', i => {
      if (!MAC) { // a check you asked for shows the download; a background one stays quiet
        if (manual && !prog) {
          const pg = prog = popups.progress(`Downloading LOUPE ${i.version}`, 'LOUPE asks before it installs.');
          pg.closed.then(() => { if (prog === pg) prog = null; }); // hidden: a later check shows a new one
        }
        return;
      }
      if (macApp) { // then the same steps as a Windows download: update-downloaded asks before it installs
        if (ready === i.version) return autoUpdater.emit('update-downloaded', i);
        if (staging) return;
        staging = true; ready = null; menu(); // prepare clears the folder an older staged app sits in
        if (manual) say(`Downloading LOUPE ${i.version}`, 'LOUPE asks before it installs.');
        mac.prepare(i.version, { dir: path.join(app.getPath('userData'), 'update') })
          .then(staged => { install = () => { mac.install(staged, macApp); app.quit(); }; autoUpdater.emit('update-downloaded', i); })
          .catch(e => { autoUpdater.logger.warn(`update ${i.version}: ${e.message}, not installing`); if (manual) updateFailed(e); })
          .finally(() => { staging = false; });
        return;
      }
      if (!manual && told === i.version) return;
      told = i.version;
      popups.ask({ message: `LOUPE ${i.version} is out`, buttons: ['Download', 'Later'], defaultId: 0, cancelId: 1, quiet: !manual })
        .then(({ response }) => response === 0 && shell.openExternal('https://github.com/loupedesk/loupe/releases/latest')); // the packaged package.json has no build.publish
    });
    autoUpdater.on('download-progress', p => prog && prog.set(p));
    const endProg = () => { if (prog) prog.close(); prog = null; };
    autoUpdater.on('update-not-available', () => manual && say(`LOUPE ${app.getVersion()} is up to date`));
    // every check re-emits this for a download already on disk: ask at most once a day per version, unless asked
    const askedAt = {};
    autoUpdater.on('update-downloaded', i => {
      endProg();
      ready = i.version; menu();
      if (!manual && Date.now() - (askedAt[i.version] || 0) < 24 * 3600e3) return;
      askedAt[i.version] = Date.now();
      const notes = (Array.isArray(i.releaseNotes) ? i.releaseNotes.map(n => n.note).join('\n') : String(i.releaseNotes || ''))
        .replace(/<\/(p|li|h\d)>/g, '\n').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 600);
      popups.ask({ message: `LOUPE ${i.version} is ready`, box: notes,
        detail: 'Restart LOUPE to update, now or later from the tray.',
        buttons: ['Restart to update', 'Later'], defaultId: 0, cancelId: 1, quiet: !manual,
      }).then(({ response }) => response === 0 && install());
    });
    autoUpdater.on('error', e => { endProg(); if (manual) updateFailed(e); manual = false; });
    checkUpdates = m => { manual = m; autoUpdater.checkForUpdates().catch(() => {}); };
    checkUpdates(false);
    setInterval(() => checkUpdates(false), 4 * 3600e3);
    powerMonitor.on('resume', () => checkUpdates(false)); // a PC that sleeps more than it runs still hears of updates
  } catch (e) { console.log('updater failed', e); }
  // the first-run and settings window (settings.html): a normal framed window, opened only from the tray or first run
  const setupState = () => {
    const L = linkState();
    return { mac: MAC, platform: process.platform,
      displays: screen.getAllDisplays().map(d => ({ id: String(d.id), label: d.label || `${d.bounds.width}x${d.bounds.height}`, primary: d.id === screen.getPrimaryDisplay().id })), packaged: app.isPackaged, version: app.getVersion(), ready, hush: !!hush,
      login: app.isPackaged ? app.getLoginItemSettings().openAtLogin : null,
      link: { state: L.state, line: linkLine(L.state), problem: L.problem },
      cfg: { answerQuestions: !!cfg.answerQuestions, answerOnIsland: !!cfg.answerOnIsland, procs: !!cfg.procs, sound: !!cfg.sound,
        goo: !!cfg.goo, hush: !!cfg.hush, where: whereNow(), ...islandcfg.effective(cfg, MAC), acrylic: ACRYLIC,
        closeDelay: cfg.closeDelay, dx: Math.round(cfg.dx || 0), cx: cfg.cx ?? null, cy: cfg.cy ?? null, moving: !!moving, dictate: !!cfg.dictate,
        dictKey: cfg.dictKey || 'rctrl', dictMode: cfg.dictMode || 'toggle' },
      dict: dict ? (st => ({ whisper: st.whisper && path.basename(st.whisper.model), keys: st.keys, game: st.game, pasteLastOk: st.pasteLastOk, lastError: st.lastError || null }))(dict.state()) : null,
      hushSt: hush ? (h => ({ phase: h.phase, keys: h.keys, lastError: h.lastError || null }))(hush.state()) : null };
  };
  function sendSetup() { if (setupWin && !setupWin.isDestroyed()) setupWin.webContents.send('setup', setupState()); }
  function openSetup(mode) {
    if (setupWin && !setupWin.isDestroyed()) { setupWin.webContents.send('setup-mode', mode); setupWin.show(); return setupWin.focus(); }
    setupWin = new BrowserWindow({ width: 1000, height: 640, minWidth: 760, minHeight: 560, useContentSize: true, show: false,
      backgroundColor: '#0b0c0e', title: 'LOUPE', icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true,
      // Windows: native min / max / close on LOUPE's own dark strip, like the mock's title bar
      ...(MAC ? {} : { titleBarStyle: 'hidden', titleBarOverlay: { color: '#0b0c0e', symbolColor: '#a6a6ac', height: 32 } }),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    lockDown(setupWin);
    setupWin.loadFile(path.join(__dirname, 'settings.html'), { query: { mode } });
    setupWin.once('ready-to-show', () => { setupWin.show(); if (MAC) app.focus({ steal: true }); }); // the island never takes focus; this window does when opened
    setupWin.on('focus', sendSetup); // a drag of the island saves cfg.dx without menu()
    setupWin.on('closed', () => { setupWin = null; moveMode('done'); });
    if (process.env.LOUPE_SNAP) setupWin.webContents.on('console-message', e => console.log('settings:', e.message));
  }
  const fromSetup = e => setupWin && !setupWin.isDestroyed() && e.sender === setupWin.webContents;
  ipcMain.handle('setup-get', e => (fromSetup(e) ? setupState() : null));
  // one setting from the window, checked here (ipc.setupPatch), then the same steps as its tray item
  ipcMain.handle('setup-set', (e, k, v) => {
    if (!fromSetup(e)) return null;
    const p = ipc.setupPatch(k, v, { mac: MAC, packaged: app.isPackaged, hush: !!hush, displays: screen.getAllDisplays().map(d => String(d.id)) });
    if (p) applySetting(k, v, p);
    return setupState();
  });
  // a checked setting from the settings window or the flyout: the same steps its tray item ran
  function applySetting(k, v, p) {
    if (k === 'login') app.setLoginItemSettings({ openAtLogin: v });
    else {
      Object.assign(cfg, p); saveCfg();
      if (k === 'hush') { if (v) hush.enable(); else hush.disable(); }
      if (k === 'dictate' && dict) { if (v) dict.enable(); else dict.disable(); }
      if (!['answerQuestions', 'answerOnIsland', 'hush', 'dictate', 'dictKey', 'dictMode'].includes(k)) sendCfg();
      if (k === 'procs') procsTick(true);
      if (k === 'display') retarget();
    }
    menu();
  }
  ipcMain.handle('setup-do', async (e, a) => {
    if (!fromSetup(e)) return null;
    if (a === 'link') { if (linkState().state === 'node') getNode(); else link(); } // link() shows its result, then menu() repaints here
    else if (a === 'details') hookCheck();
    else if (a === 'whisper' && dict) await pickWhisper();
    else if (a === 'hushkeys') hushKeys();
    else if (a === 'reset' && !MAC) { cfg.dx = 0; delete cfg.cx; delete cfg.cy; delete cfg.aleft; delete cfg.adown; saveCfg(); sendCfg(); menu(); }
    else if (/^move(-done|-cancel)?$/.test(a)) moveMode(a === 'move' ? 'start' : a.slice(5));
    else if (a === 'updates') { if (ready) install(); else if (app.isPackaged) checkUpdates(true); }
    else if (a === 'quit') app.quit();
    else if (a === 'close') setupWin.close();
    return setupState();
  });

  // the tray flyout (flyout.html, approved mock: mock/tray): a 340 px panel above the tray icon (under it on the Mac),
  // made on the first left click and kept hidden after, shown on top and hidden when it loses focus
  const FLY_W = 340, STEP = { need: 'needs you', think: 'thinking', done: 'done', ready: 'ready', err: 'stopped' };
  const FIX = { none: 'Link Claude', broken: 'Repair link', node: 'Get Node.js', pipe: 'Try again' };
  let flyH = 0, flyPending = false;
  const flyState = () => {
    const L = linkState(), bad = BAD.includes(L.state);
    const rows = view(sessions).filter(s => s.state !== 'idle').slice(0, 6).map(s => ({ id: s.id, state: s.state,
      name: s.title || [s.name, s.wt].filter(Boolean).join(' › '),
      step: s.state === 'work' ? (s.line && s.line.row) || 'working' : STEP[s.state] || s.state }));
    // the mark: the most urgent session, as on the island; a bad link reads like a needs-you
    const dot = ['need', 'work', 'think'].find(st => rows.some(r => r.state === st)) || (bad ? (L.state === 'none' ? 'need' : 'err') : 'idle');
    return { dot, rows, version: app.getVersion(), ready, mac: MAC,
      link: { bad, failed: bad && L.state !== 'none', line: bad ? `${linkLine(L.state)} · ${FIX[L.state]}` : linkLine(L.state) },
      cfg: { answerQuestions: !!cfg.answerQuestions, answerOnIsland: !!cfg.answerOnIsland, sound: !!cfg.sound, hush: !!cfg.hush, where: whereNow() }, notch: !!notchNow,
      hush: hush ? (cfg.hush ? hushWord() : 'off') : null, hushBad: !!hush && !!cfg.hush && hushBad(hush.state()) };
  };
  sendFly = () => { if (flyWin && !flyWin.isDestroyed() && flyWin.isVisible()) flyWin.webContents.send('fly', flyState()); };
  const placeFly = () => {
    const { x, y } = popups.anchor(FLY_W, flyH);
    flyWin.setBounds({ x, y, width: FLY_W, height: flyH });
  };
  const showFly = () => {
    placeFly();
    if (MAC) app.focus({ steal: true }); // the island never takes focus; the flyout does, so a click outside hides it
    flyWin.show(); flyWin.focus(); sendFly();
  };
  function openFly() {
    if (flyWin && !flyWin.isDestroyed()) return showFly();
    flyWin = new BrowserWindow({ width: FLY_W, height: 300, show: false, frame: false, transparent: true, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, title: 'LOUPE',
      ...(MAC ? {} : { type: 'toolbar' }), // tool window: not listed in docks
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    lockDown(flyWin);
    flyWin.loadFile(path.join(__dirname, 'flyout.html'));
    flyPending = true; // shown once the page reports its height, so it never opens at the wrong size
    // LOUPE_FLY (dev): stays open without focus, for snaps
    flyWin.on('blur', () => { if (process.env.LOUPE_FLY) return; flyHidAt = Date.now(); flyWin.hide(); });
    flyWin.on('closed', () => { flyWin = null; });
    // the corner card sits where the flyout opens: it steps aside while the flyout shows
    flyWin.on('show', () => { if (inCorner()) win.setOpacity(0); });
    flyWin.on('hide', () => win.setOpacity(1));
  }
  const fromFly = e => flyWin && !flyWin.isDestroyed() && e.sender === flyWin.webContents;
  ipcMain.handle('fly-get', e => (fromFly(e) ? flyState() : null));
  // the flyout's four tiles only (ipc.flyPatch), then the same steps as the settings window
  ipcMain.handle('fly-set', (e, k, v) => {
    if (!fromFly(e)) return null;
    const p = ipc.flyPatch(k, v, { mac: MAC, packaged: app.isPackaged, hush: !!hush });
    if (p) applySetting(k, v, p);
    return flyState();
  });
  ipcMain.on('fly-do', (e, a, arg) => {
    if (!fromFly(e)) return;
    if (a === 'size') {
      const h = Math.min(700, Math.max(80, Math.round(+arg) || 0));
      if (h !== flyH) { flyH = h; placeFly(); }
      if (flyPending) { flyPending = false; showFly(); }
      return;
    }
    if (a === 'open') { openSession(String(arg)); flyWin.hide(); }
    else if (a === 'link') { if (linkState().state === 'node') getNode(); else link(); }
    else if (a === 'settings') { flyWin.hide(); openSetup('settings'); }
    else if (a === 'update') { if (ready) install(); }
    else if (a === 'quit') app.quit();
  });

  menu();
  // first run or broken hooks: show the check with its Fix button, so setup never fails silently
  findNode(); menu();
  if (/--(fix|check)-hooks/.test(process.argv.join(' '))) hookArgs(process.argv);
  else if (needsSetup()) { cfg.setupSeen = cfg.loginSet = cfg.linkAsked = cfg.procsAsked = true; saveCfg(); sendCfg(); openSetup('first'); }
  else if (process.env.LOUPE_SETUP) openSetup(process.env.LOUPE_SETUP); // dev: open the window at launch, 'first' or 'settings'
  if (process.env.LOUPE_FLY) openFly(); // dev: open the tray flyout at launch
  // dev: open a popup at launch: menu (the tray menu), hooks (Link details) or say (a plain alert)
  if (process.env.LOUPE_POP) ({ menu: () => popups.menu(trayMenu()), hooks: () => hookCheck(), say: () => say('LOUPE test', 'A plain alert.') })[process.env.LOUPE_POP]?.();
  // the island's Link Claude / Repair link / Get Node.js
  ipcMain.on('link', (_, a) => (a === 'node' ? getNode() : link()));
  // the island's own sound controls, and the Processes switch
  ipcMain.on('config', (_, p) => { const patch = ipc.cfgPatch(p); Object.assign(cfg, patch); saveCfg(); menu(); if ('procs' in patch) { sendCfg(); procsTick(); } });

  // Processes (Windows): what Claude sessions left running. reap.ps1 finds them; LOUPE only shows and asks.
  // Off until turned on. Polls every 2 min while on, and when the panel opens (at most every 10 s).
  // PowerShell can't read inside the asar. LOUPE_REAP (dev, scripts/exit-check.js): a stand-in scan
  const REAP = process.env.LOUPE_REAP || path.join(__dirname, 'reap', 'reap.ps1').replace('app.asar', 'app.asar.unpacked');
  const userAllow = path.join(os.homedir(), '.claude', 'skills', 'reap', 'allow.txt');
  // reap.ps1 appends to ~/.claude/reap.log: keep it small. A scan still running ends with LOUPE: Node puts every child
  // in a kill-on-close job object, as long as it is not started detached (EXIT-1, scripts/exit-check.js).
  store.capLog(path.join(os.homedir(), '.claude', 'reap.log'), 256 << 10);
  const reap = (args, done) => require('child_process').execFile('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', REAP, '-Json',
      '-AllowFile', fs.existsSync(userAllow) ? userAllow : path.join(path.dirname(REAP), 'allow.txt'), ...args],
    { windowsHide: true, timeout: 30e3, maxBuffer: 4 << 20 }, (err, out) => { let j = null; try { j = JSON.parse(out); } catch {} done(err, j); });
  let procsAt = 0, procsBusy = false, procsTimer = null;
  const sendProcs = j => {
    if (win.isDestroyed()) return;
    if (!j) return win.webContents.send('procs', null);
    const byPid = new Map([...sessions.values()].filter(s => s.pid).map(s => [s.pid, s.id]));
    const rows = (j.sessions || []).map(r => ({ ...r, sid: byPid.get(r.Host) || '' }));
    win.webContents.send('procs', { leftovers: j.leftovers || [], sessions: rows });
  };
  function procsTick(force) {
    clearTimeout(procsTimer); procsTimer = null;
    procsOn = !MAC && !!cfg.procs;
    if (!procsOn) return sendProcs(null);
    procsTimer = setTimeout(() => procsTick(true), 120e3);
    if (procsBusy || (!force && Date.now() - procsAt < 10e3) || (force && away())) return; // away: nobody to show it to
    procsBusy = true;
    reap([], (err, j) => { procsBusy = false; procsAt = Date.now(); if (j) sendProcs(j); else console.log('reap failed', err && err.message); });
  }
  ipcMain.on('procs', () => procsTick(false)); // the panel opened
  // Kill picked rows. reap re-checks each PID's start time and command first, and logs to ~/.claude/reap.log.
  ipcMain.handle('kill', (_, pids) => new Promise(res => {
    // "pid@start": reap kills only if the PID still has the start time the panel showed (no reused PIDs)
    pids = ipc.killList(pids);
    if (MAC || !cfg.procs || !pids.length) return res([]);
    reap(['-Kill', pids.join(',')], (err, out) => { res(Array.isArray(out) ? out : [String(out || (err && err.message) || 'failed')]); procsTick(true); });
  }));
  win.webContents.on('did-finish-load', () => procsTick(true));

  if (cfg.board) startBoard(cfg.board, () => cfg.answerQuestions === true);
  listen();
  // Muse (the Instagram agent) writes its turns to a status file; muse.js shows them as sessions. cfg.muse: false turns it off.
  if (cfg.muse !== false) try {
    const dropbox = ['D:\\Dropbox', path.join(os.homedir(), 'Dropbox')].map(d => path.join(d, 'MUSE', 'status.jsonl'));
    const file = cfg.musePath || dropbox.find(f => fs.existsSync(f)) || dropbox[MAC ? 1 : 0]; // a missing file is polled quietly
    require('./muse').watchMuse({ file, apply: ev => apply(sessions, ev), onChange: push });
  } catch (e) { crash('muse', e); }
  setInterval(push, 1000); // done -> idle fade, stale drop
  setInterval(releaseIfAway, 5000);

  // dev: LOUPE_SNAP=out.png writes what the window draws every second. Never in the released app: LOUPE_CLICK can press Allow
  if (process.env.LOUPE_SNAP && !app.isPackaged) {
    console.log('win', JSON.stringify(win.getBounds()), 'display', JSON.stringify(screen.getPrimaryDisplay().bounds),
      'workArea', JSON.stringify(screen.getPrimaryDisplay().workArea), 'notch', JSON.stringify(notchNow));
    win.webContents.on('console-message', e => console.log('renderer:', e.message));
    win.webContents.on('preload-error', (_, p, err) => console.log('preload error', err));
    setInterval(() => win.webContents.capturePage().then(i => require('fs').writeFileSync(process.env.LOUPE_SNAP, i.toPNG())), 1000);
    // the settings window, beside it as <snap>-setup.png; `setup:<js>` lines in LOUPE_CLICK run in that window
    setInterval(() => setupWin && !setupWin.isDestroyed() && setupWin.webContents.capturePage()
      .then(i => require('fs').writeFileSync(process.env.LOUPE_SNAP.replace(/\.png$/, '-setup.png'), i.toPNG())), 1000);
    // the tray flyout, as <snap>-fly.png; `fly:<js>` lines in LOUPE_CLICK run in it
    setInterval(() => flyWin && !flyWin.isDestroyed() && flyWin.isVisible() && flyWin.webContents.capturePage()
      .then(i => require('fs').writeFileSync(process.env.LOUPE_SNAP.replace(/\.png$/, '-fly.png'), i.toPNG())), 1000);
    // dev: LOUPE_CLICK=file. Each line of the file is a button label to click on the ask card, one per second.
    if (process.env.LOUPE_CLICK) setInterval(() => {
      const fs = require('fs');
      let lines = [];
      try { lines = fs.readFileSync(process.env.LOUPE_CLICK, 'utf8').split('\n').filter(Boolean); } catch {}
      if (!lines.length) return;
      fs.writeFileSync(process.env.LOUPE_CLICK, lines.slice(1).join('\n'));
      const l = lines[0].trim();
      if (l.startsWith('burst:')) { // burst:<name>|<js> runs js, then grabs 14 frames 40 ms apart
        const [name, js] = l.slice(6).split('|');
        if (js) win.webContents.executeJavaScript(js);
        for (let i = 0; i < 14; i++) setTimeout(() => win.webContents.capturePage().then(img =>
          fs.writeFileSync(process.env.LOUPE_SNAP.replace(/\.png$/, `-${name}-${String(i).padStart(2, '0')}.png`), img.toPNG())), i * 40);
        return;
      }
      if (l.startsWith('fly:')) return flyWin && flyWin.webContents.executeJavaScript(l.slice(4)).then(r => console.log('fly:', JSON.stringify(r)));
      if (l.startsWith('setup:')) return setupWin && setupWin.webContents.executeJavaScript(l.slice(6)).then(r => console.log('setup:', JSON.stringify(r)));
      if (l.startsWith('size:')) { const [w, h] = l.slice(5).split('x').map(Number); return setupWin && setupWin.setContentSize(w, h); }
      if (l.startsWith('js:')) return win.webContents.executeJavaScript(l.slice(3)).then(r => console.log('js:', JSON.stringify(r)));
      win.webContents.executeJavaScript(`[...document.querySelectorAll('#card button')].find(b => b.textContent.trim() === ${JSON.stringify(l)})?.click()`);
    }, 1000);
  }
});
