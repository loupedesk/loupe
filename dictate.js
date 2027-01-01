// Dictation (Windows): hold Left Ctrl + Left Alt, talk, let go. The island records (renderer), local Whisper
// (whisper.cpp CLI) turns it into text, dictate-text.js cleans it with rules, and it pastes into the app in front.
// Nothing leaves the PC. Double tap the keys for hands-free (tap again to stop); Esc cancels. Off by default (tray > Dictation); the
// key watch runs only while it is on, and stands down while Apex runs (EAC watches synthetic input).
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, clipboard, globalShortcut, ClipboardItem } = require('electron');
const { clean, styleOf, NAME } = require('./dictate-text');

const VK = { LCTRL: 0xa2, LALT: 0xa4, CTRL: 0x11, ALT: 0x12, ESC: 0x1b, V: 0x56, RETURN: 0x0d, MASK: 0xe8 };
// keys that can sit under a hold: mouse buttons, Shift/Ctrl/Alt (both sides), Win, the 0xE8 mask key
const MODS = new Set([1, 2, 4, 5, 6, 0x10, 0x11, 0x12, 0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0x5b, 0x5c, 0xe8]);
// hotkeys: modifier keys only, so they can be held without typing anything. Top two first (2026-12-11:
// nothing on Julian's PC holds a lone Right Alt or Right Ctrl; PowerToys, Discord and AMD use combos)
const KEYS = {
  rctrl: { label: 'Right Ctrl', vks: [0xa3] },
  ralt: { label: 'Right Alt', vks: [0xa5] },
  'lctrl+lalt': { label: 'Left Ctrl + Left Alt', vks: [0xa2, 0xa4] },
  'lctrl+lwin': { label: 'Left Ctrl + Left Win', vks: [0xa2, 0x5b] },
};
const TOP = ['rctrl', 'ralt']; // Right Ctrl first: a lone Alt or Win press opens menus (Claude's File menu, Start)
const keyOf = cfg => KEYS[cfg.dictKey] ? cfg.dictKey : 'rctrl';
const POLL = 25, TAP = 300, DOUBLE = 400, KEEP = 200;
const MODEL_PICK = ['ggml-small.en-q5_1.bin', 'ggml-small.en.bin', 'ggml-base.en-q5_1.bin', 'ggml-base.en.bin']; // fast enough on a CPU

// the whisper.cpp folder: whisper-cli.exe somewhere under it, and a ggml-*.bin model (the fast English ones first)
function findWhisper(dir) {
  if (!dir || !fs.existsSync(dir)) return null;
  const files = [];
  const walk = (d, depth) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 3) walk(p, depth + 1); else if (e.isFile()) files.push(p);
    }
  };
  try { walk(dir, 0); } catch { return null; }
  const cli = files.find(f => /[\\/]whisper-cli\.exe$/i.test(f));
  const models = files.filter(f => /[\\/]ggml-[^\\/]+\.bin$/i.test(f));
  const model = MODEL_PICK.map(n => models.find(f => f.toLowerCase().endsWith(n.toLowerCase()))).find(Boolean) || models[0];
  return cli && model ? { cli, model } : null;
}

function create({ win, cfg, saveCfg, dir, frontExe, gameOn, log: logOut }) {
  let lastError = ''; // the add-on fix prompt quotes it
  const log = logOut, fail = m => { lastError = m; logOut(m); };
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const keyState = user32.func('int16 __stdcall GetAsyncKeyState(int vk)');
  const keybd = user32.func('void __stdcall keybd_event(uint8 vk, uint8 scan, uint32 flags, uintptr_t extra)');
  const down = vk => (keyState(vk) & 0x8000) !== 0;
  const tap = (vk, up = true) => { keybd(vk, 0, 0, 0); if (up) keybd(vk, 0, 2 /* KEYUP */, 0); };
  const histPath = path.join(dir, 'dictation.json');
  let hist = [];
  try { hist = JSON.parse(fs.readFileSync(histPath, 'utf8')); } catch {}

  let timer = null, phase = 'idle', exe = '', heldAt = 0, lastTapEnd = 0, chord = false, locked = false, fresh = false, gameTimer = null, game = false;
  const send = m => { if (!win.isDestroyed()) win.webContents.send('dict', m); };
  // the folder picked in the tray, else a whisper folder in LOUPE's own data folder
  const whisper = () => [cfg.whisperDir, path.join(dir, 'whisper')].reduce((w, d) => w || findWhisper(d), null);

  function start(lock) {
    exe = path.basename(frontExe() || '');
    phase = 'rec'; locked = lock;
    send({ cmd: 'start', tag: NAME[styleOf(exe)], locked: lock });
    const w = whisper(); if (w) server(w); // reload an unloaded model while you talk
    idle();
  }
  let waitTimer = null;
  const stop = () => {
    if (phase !== 'rec') return;
    phase = 'wait'; send({ cmd: 'stop' });
    clearTimeout(waitTimer); // the island never answered (reloaded, crashed): don't stay stuck
    waitTimer = setTimeout(() => { if (phase === 'wait') { phase = 'idle'; send({ phase: 'error', text: 'no recording' }); } }, 15e3);
  };
  const cancel = () => { if (phase === 'rec') { phase = 'idle'; send({ cmd: 'cancel' }); } };

  // the keys. Toggle (default): press to start, press again to stop. Hold: hold to talk, a quick double tap
  // locks hands-free. Esc cancels either way.
  function poll() {
    const both = KEYS[keyOf(cfg)].vks.every(down), now = Date.now();
    if (phase === 'rec' && down(VK.ESC)) return cancel();
    // another key while the press that started it is still down: a shortcut (Ctrl+Alt+B, Right Alt+key), not dictation
    if (phase === 'rec' && fresh && chord) for (let vk = 8; vk < 0xff; vk++) if (!MODS.has(vk) && down(vk)) { phase = 'idle'; return send({ cmd: 'cancel', quiet: true }); }
    const toggle = cfg.dictMode !== 'hold';
    if (both && !chord) { // pressed
      chord = true; heldAt = now;
      tap(VK.MASK); // every press: a no-op key while Alt/Win is down, so letting go opens no menu bar or Start
      if (phase === 'rec' && locked) return stop(); // toggle or hands-free: this press stops
      if (phase === 'idle') { start(toggle); fresh = true; }
    } else if (!both && chord) { // let go
      chord = false; fresh = false;
      if (phase !== 'rec' || locked) return;
      if (now - heldAt < TAP) { // a tap: a second one soon after locks hands-free, else drop it quietly
        if (now - lastTapEnd < DOUBLE) { locked = true; send({ cmd: 'lock' }); } else { lastTapEnd = now; phase = 'idle'; send({ cmd: 'cancel', quiet: true }); }
        return;
      }
      stop();
    }
  }

  // what else on this PC claims a key: a layout that types with AltGr, VirtualBox's host key, a PowerToys remap
  function conflict(id) {
    const vks = KEYS[id].vks, why = [];
    try {
      if (vks.includes(0xa5)) {
        const scan = user32.func('int16 __stdcall VkKeyScanW(uint16 ch)');
        for (let c = 0x21; c < 0x250; c++) { const r = scan(c); if (r !== -1 && ((r >> 8) & 6) === 6) { why.push('AltGr typing'); break; } }
      }
      if (vks.includes(0xa3) && fs.existsSync(path.join(process.env.ProgramFiles || 'C:/Program Files', 'Oracle', 'VirtualBox'))) why.push('VirtualBox');
      const km = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'PowerToys', 'Keyboard Manager', 'default.json');
      if (fs.existsSync(km)) {
        const j = JSON.parse(fs.readFileSync(km, 'utf8')), from = [];
        for (const list of Object.values(j.remapKeys || {})) for (const r of list || []) from.push(+String(r.originalKeys).split(';')[0]);
        if (vks.some(v => from.includes(v))) why.push('PowerToys remap');
      }
    } catch (e) { fail('hotkey check: ' + e.message); }
    if (id === 'lctrl+lalt') why.push('Ctrl+Alt shortcuts start it for a moment');
    if (id === 'lctrl+lwin') why.push('Windows desktop shortcuts start it for a moment');
    return why.join(', ');
  }
  const keys = () => Object.entries(KEYS).map(([id, k]) => ({ id, label: k.label, top: TOP.includes(id), conflict: conflict(id), on: id === keyOf(cfg) }));

  // paste through the clipboard, then put back what was there. Waits for Ctrl and Alt to be up so Ctrl+V stays Ctrl+V.
  async function paste(text, enter) {
    for (let i = 0; i < 40 && (down(VK.CTRL) || down(VK.ALT)); i++) await new Promise(r => setTimeout(r, 25));
    let saved = null;
    try { // Electron 45: async; copy every format out now, as new items (read()'s own can't be written back)
      saved = await Promise.all((await clipboard.read()).map(async it =>
        new ClipboardItem(Object.fromEntries(await Promise.all(it.types.map(async t => [t, await it.getType(t)]))))));
    } catch (e) { fail('clipboard save: ' + e.message); }
    await clipboard.writeText(text);
    keybd(VK.CTRL, 0, 0, 0); tap(VK.V); keybd(VK.CTRL, 0, 2, 0);
    if (enter) { await new Promise(r => setTimeout(r, 120)); tap(VK.RETURN); }
    setTimeout(async () => {
      try {
        if (await clipboard.readText() !== text) return; // something else copied meanwhile: leave it
        if (!saved) return; // the snapshot failed: leave the text rather than wipe what was there
        if (saved.length) await clipboard.write(saved); else clipboard.clear();
      } catch (e) { fail('clipboard restore: ' + e.message); }
    }, 800);
  }

  // whisper-server kept warm next to whisper-cli: no process start or model read per clip, about 40% faster and no
  // multi-second cold reads off a hard disk (measured 2026-12-11). The CLI stays the fallback until the server answers.
  let srv = null; // { key, child, url, ready }
  const stopServer = () => { if (srv) { try { srv.child.kill(); } catch {} srv = null; } };
  // unloaded after 10 min without dictation (about 840 MB held), reloaded on the next key press (Julian, 2026-12-14)
  const IDLE = 10 * 60e3;
  let idleT = null;
  const idle = () => {
    clearTimeout(idleT);
    idleT = setTimeout(() => { if (phase !== 'idle') return idle(); if (srv) { log('whisper-server: unloaded after 10 min idle'); stopServer(); } }, IDLE);
  };
  // Windows: whisper's threads stall behind a busy CPU (a test run, a Defender scan): a 3 s clip took 14 to 22 s at
  // normal priority, 3.3 s above normal (measured 2026-12-27). It only works while you wait on a clip.
  const boost = child => { if (process.platform !== 'win32' || !child || !child.pid) return; try { os.setPriority(child.pid, os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch (_) {} };
  function startServer(w) {
    const exe = path.join(path.dirname(w.cli), 'whisper-server.exe');
    if (!fs.existsSync(exe)) return;
    const net = require('net'), probe = net.createServer();
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(() => {
        if (srv || !gameTimer) return; // started meanwhile, or dictation went off
        const child = spawn(exe, ['-m', w.model, '-t', String(Math.min(8, os.cpus().length)), '--host', '127.0.0.1', '--port', String(port)], { windowsHide: true, stdio: 'ignore' });
        boost(child);
        const s = srv = { key: w.cli + '|' + w.model, child, url: `http://127.0.0.1:${port}/inference`, ready: false, t0: Date.now() };
        child.on('exit', () => { if (srv === s) srv = null; });
        child.on('error', e => { fail('whisper-server: ' + e.message); if (srv === s) srv = null; });
        const ping = n => fetch(`http://127.0.0.1:${port}/`).then(() => { s.ready = true; log(`whisper-server: ready in ${Date.now() - s.t0} ms`); }, () => { if (srv === s && n) setTimeout(ping, 250, n - 1); });
        ping(120); // the model loads in about a second, slower off a cold hard disk
      });
    });
  }
  const server = w => {
    if (srv && srv.key !== w.cli + '|' + w.model) stopServer(); // another folder was picked
    if (!srv) startServer(w);
    return srv && srv.ready ? srv : null;
  };

  const transcribe = async (wav, secs, w) => {
    // whisper reads a 30 s window by default; a context sized to the clip is 3x faster on a CPU (measured 2026-12-11)
    const ac = Math.min(1500, Math.max(384, Math.ceil(secs * 50) + 128));
    const hint = (cfg.dict || []).map(d => d && d.to).filter(Boolean).join(', ').slice(0, 300);
    server(w);
    // the model is still loading (first clip after an unload): wait for it rather than cold-start the CLI as well
    const t = Date.now();
    while (srv && !srv.ready && Date.now() - t < 10e3) await new Promise(r => setTimeout(r, 50));
    if (Date.now() - t > 50) log(`whisper-server: clip waited ${Date.now() - t} ms for the model`);
    const s = srv && srv.ready ? srv : null;
    if (s) try {
      const form = new FormData();
      form.append('file', new Blob([fs.readFileSync(wav)], { type: 'audio/wav' }), 'clip.wav');
      form.append('response_format', 'text'); form.append('audio_ctx', String(ac));
      if (hint) form.append('prompt', hint);
      const r = await fetch(s.url, { method: 'POST', body: form, signal: AbortSignal.timeout(60e3) });
      if (r.ok) return await r.text();
      fail(`whisper-server: HTTP ${r.status}`);
    } catch (e) { fail('whisper-server: ' + e.message); }
    return new Promise((resolve, reject) => {
      const args = ['-m', w.model, '-f', wav, '-t', String(Math.min(8, os.cpus().length)), '-nt', '-np', '-ac', String(ac), ...(hint ? ['--prompt', hint] : [])];
      boost(execFile(w.cli, args, { windowsHide: true, timeout: 60e3, maxBuffer: 4 << 20 }, (err, out) => err ? reject(err) : resolve(String(out))));
    });
  };

  // the renderer's recording: 16 kHz mono WAV bytes; heard = the level went past the noise floor at some point
  async function done({ bytes, secs, heard }) {
    if (phase !== 'wait') return;
    if (process.env.LOUPE_DICT_WAV && !app.isPackaged) { // dev: a WAV file stands in for the mic (source test runs)
      bytes = fs.readFileSync(process.env.LOUPE_DICT_WAV); secs = (bytes.length - 44) / 32000; heard = true;
    }
    clearTimeout(waitTimer);
    if (!app.isPackaged) log(`dev: ${bytes.length} bytes, ${(+secs).toFixed(1)} s, heard ${heard}`);
    const w = whisper();
    if (!heard) { phase = 'idle'; return send({ phase: 'noaudio' }); }
    if (!w) { phase = 'idle'; return send({ phase: 'error', text: 'Whisper not found' }); }
    lastError = ''; // Settings shows the last dictation's error, not an older one
    send({ phase: 'polish' });
    const wav = path.join(os.tmpdir(), `loupe-dict-${process.pid}.wav`), t0 = Date.now();
    try {
      fs.writeFileSync(wav, Buffer.from(bytes));
      const raw = await transcribe(wav, secs, w);
      lastError = ''; // whisper-server failed but the CLI did the clip: nothing to fix
      const r = clean(raw, { exe, dict: cfg.dict, snips: cfg.snips });
      if (!r.text) { phase = 'idle'; return send({ phase: 'error', text: 'no words heard' }); }
      if (!demo) await paste(r.text, r.enter);
      const words = r.text.split(/\s+/).length;
      hist.unshift({ t: Date.now(), raw: raw.trim(), out: r.text, exe, secs: +secs.toFixed(1), ms: Date.now() - t0, words });
      hist = hist.slice(0, KEEP);
      fs.writeFile(histPath, JSON.stringify(hist), () => {});
      send({ phase: 'done', words });
    } catch (e) {
      fail('dictation: ' + e.message);
      send({ phase: 'error', text: 'failed · see Settings' });
    } finally {
      phase = 'idle'; idle();
      fs.rm(wav, { force: true }, () => {});
    }
  }

  // Apex runs: the key watch and the synthetic paste stand down until it closes
  function watch() {
    const g = gameOn();
    if (g !== game) { game = g; log(`dictation ${g ? 'paused: game running' : 'back on'}`); }
    if (g && timer) { clearInterval(timer); timer = null; cancel(); }
    if (!g && !timer) timer = setInterval(poll, POLL);
  }

  // dev: LOUPE_DICT_DEMO runs one dictation by itself, no keys pressed and nothing pasted (screenshots, source runs)
  const demo = !app.isPackaged && !!process.env.LOUPE_DICT_DEMO;
  if (demo) setTimeout(() => { start(false); setTimeout(stop, 3000); }, 5000);
  let pasteLastOk = null; // false: another app holds Shift+Alt+Z
  function enable() {
    if (timer || gameTimer) return;
    watch();
    gameTimer = setInterval(watch, 5000);
    const w = whisper(); if (w) server(w); // warm before the first clip
    idle();
    try { pasteLastOk = globalShortcut.register('Shift+Alt+Z', () => { if (hist[0] && !game) paste(hist[0].out, false); }); } catch { pasteLastOk = false; }
  }
  function disable() {
    clearInterval(timer); clearInterval(gameTimer); timer = gameTimer = null;
    try { globalShortcut.unregister('Shift+Alt+Z'); } catch {}
    cancel(); clearTimeout(idleT); stopServer(); lastError = '';
  }
  // shortcut: a hard LOUPE crash leaves its whisper-server (about 300 MB, idle) running until reboot; upgrade to a
  // Windows job object if orphans show up
  app.on('will-quit', stopServer);
  const state = () => ({ on: !!gameTimer, game, whisper: whisper(), last: hist[0] || null, count: hist.length, keys: keys(), pasteLastOk, lastError });
  return { enable, disable, done, state, findWhisper };
}

module.exports = { create, findWhisper };
