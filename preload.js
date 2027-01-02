const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('loupe', {
  onState: cb => ipcRenderer.on('state', (_, list) => cb(list)),
  onFront: cb => ipcRenderer.on('front', (_, on) => cb(on)),
  hover: on => ipcRenderer.send('hover', on),
  onLeave: cb => ipcRenderer.on('leave', () => cb()),
  answer: (req, choice) => ipcRenderer.send('answer', { req, choice }),
  undo: req => ipcRenderer.send('undo', req), // within 5 s of Submit
  open: id => ipcRenderer.send('open', id),  onConfig: cb => ipcRenderer.on('config', (_, c) => cb(c)),
  focus: on => ipcRenderer.send('focus', on), // Other's text box: take the keyboard while typing
  drag: dx => ipcRenderer.send('drag', dx), // Windows: slide the island along the top edge
  setConfig: patch => ipcRenderer.send('config', patch),
  glass: rect => ipcRenderer.send('glass', rect),
  blurRect: rect => ipcRenderer.send('blur-rect', rect),
  move: how => ipcRenderer.send('move', how), // Move island: 'done' or 'reset' from its Done and Reset buttons
  islandRect: rect => ipcRenderer.send('island-rect', rect), // Windows: where the closed island is, so main keeps it off app controls
  onProcs: cb => ipcRenderer.on('procs', (_, p) => cb(p)), // Processes: { leftovers, sessions } or null when off
  procs: () => ipcRenderer.send('procs'), // the panel opened: refresh soon
  kill: pids => ipcRenderer.invoke('kill', pids), // after the confirm; resolves with reap's result lines
  trim: () => webFrame.clearCache(), // all threads went quiet: hand Blink's caches back (MEM-2)
  onLink: cb => ipcRenderer.on('link', (_, l) => cb(l)), // a bad Claude link { state, problem }, or null
  link: a => ipcRenderer.send('link', a), // Link Claude / Repair link, or 'node' to open nodejs.org
  hushKeys: keys => ipcRenderer.invoke('hush-keys', keys), // Hush keys window: save { id, secret }, or null opens Discord's page
  hushSetup: mode => ipcRenderer.invoke('hush-setup', mode), // 'claude' | 'guide' | 'cancel' -> { ok } or { ok: false, why: 'no-claude' | 'write' | 'launch' | 'not-allowed' }
  onHushSetup: cb => ipcRenderer.on('hush-setup-event', (_, e) => cb(e)), // { step: 'id' (+ id) | 'secret' | 'saved' | 'running' | 'error' (+ text) | 'page' (+ url) }
  addonFix: a => ipcRenderer.invoke('addon-fix', a), // { addon: 'hush' | 'dictation' }: opens a terminal that runs claude on the fix prompt -> { ok } or { ok: false, why }
  addonFixText: a => ipcRenderer.invoke('addon-fix-text', a), // the same prompt as text, for Copy details (null for a bad add-on)
  // the settings window (settings.html); main answers only that window
  onDict: cb => ipcRenderer.on('dict', (_, m) => cb(m)), // dictation: { cmd: start|stop|cancel|lock } or { phase }
  dictAudio: a => ipcRenderer.send('dict-audio', a), // { bytes: Uint8Array (16 kHz WAV), secs, heard }
  setupGet: () => ipcRenderer.invoke('setup-get'),
  setupSet: (k, v) => ipcRenderer.invoke('setup-set', k, v),
  setupDo: a => ipcRenderer.invoke('setup-do', a), // link | details | reset | updates | quit | close
  onSetup: cb => ipcRenderer.on('setup', (_, s) => cb(s)),
  onSetupMode: cb => ipcRenderer.on('setup-mode', (_, m) => cb(m)),
  // the tray flyout (flyout.html); main answers only that window
  flyGet: () => ipcRenderer.invoke('fly-get'),
  flySet: (k, v) => ipcRenderer.invoke('fly-set', k, v),
  flyDo: (a, arg) => ipcRenderer.send('fly-do', a, arg), // size | open | link | settings | update | quit
  onFly: cb => ipcRenderer.on('fly', (_, s) => cb(s)),
  // alerts, update progress and the tray menu (popup.html); main answers only those windows
  popGet: () => ipcRenderer.invoke('pop-get'),
  popDo: (a, arg) => ipcRenderer.send('pop-do', a, arg), // size | pick
  onPop: cb => ipcRenderer.on('pop', (_, p) => cb(p)), // update progress { percent, transferred, total }
  onMenubar: cb => ipcRenderer.on('menubar', (_, m) => cb(m)), // Mac: where app menus end and icons start
});
