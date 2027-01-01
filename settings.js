// The first-run and settings window. Main owns every value: each control asks main (setup-set / setup-do), which runs
// the same steps as the matching tray item and sends the new state back; the tray's own changes arrive on 'setup'.
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const api = window.loupe;
const I = {
  q: '<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/><path d="M6.6 6a1.5 1.5 0 1 1 2 1.4c-.4.2-.6.5-.6.9"/>',
  perm: '<rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
  procs: '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M4.5 6l2 2-2 2M8 10h3.5"/>',
  sound: '<path d="M2.5 6h2.5L8.5 3v10L5 10H2.5z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5"/>',
  goo: '<circle cx="6" cy="8" r="3"/><circle cx="11.5" cy="8" r="2"/><path d="M8.6 7.2c.6-.3 1.2-.3 1.6 0M8.6 8.8c.6.3 1.2.3 1.6 0"/>',
  auto: '<path d="M8 1.5v6"/><path d="M4.6 3.8a5.5 5.5 0 1 0 6.8 0"/>',
  hush: '<rect x="6" y="1.5" width="4" height="8" rx="2"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5M2 2l12 12"/>',
};
const BAD = ['none', 'broken', 'node', 'pipe'];
let S = null, mode = new URLSearchParams(location.search).get('mode') === 'first' ? 'first' : 'settings', step = 1;

// the tray's checkboxes as cards; Processes is Windows only, the login item only in the installed app
const feats = () => [
  { k: 'answerQuestions', n: 'Answer questions', ic: 'q', d: 'Questions wait on the island and hide from the thread until you answer.' },
  { k: 'answerOnIsland', n: 'Answer permissions', ic: 'perm', d: 'Allow or deny on the island. The thread waits until you pick.' },
  ...(S.mac ? [] : [{ k: 'procs', n: 'Processes', ic: 'procs', tag: 'Windows', d: 'Lists dev servers and watchers sessions left running, so you can close them.' }]),
  { k: 'sound', n: 'Sounds', ic: 'sound', d: 'A soft tone when a session needs you.' },
  { k: 'goo', n: 'Gooey motion', ic: 'goo', d: 'The orb drops into the panel when it opens.' },
  ...(S.packaged ? [{ k: 'login', n: S.mac ? 'Open at Login' : 'Start with Windows', ic: 'auto',
    d: S.mac ? 'LOUPE opens when you log in and sits in the menu bar.' : 'LOUPE opens with Windows and sits in the tray.' }] : []),
];
const HUSH = () => ({ k: 'hush', n: 'Hush', ic: 'hush', d: `Mutes Discord while you dictate to the Claude app${S.mac ? '' : ' or LOUPE'}, and unmutes only if it did the muting.` });
const on = k => (k === 'login' ? !!S.login : !!S.cfg[k]);
const svg = (k, s = 16) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;
const tg = f => `<button class="tg" data-k="${f.k}" aria-pressed="${on(f.k)}" aria-label="${f.n}"></button>`;
const card = (f, wide) => `<div class="card${on(f.k) ? ' on' : ''}${wide ? ' wide' : ''}"><div class="hd"><span class="ic">${svg(f.ic)}</span>` +
  `<span class="nm">${f.n}</span>${f.tag ? `<span class="tag">${f.tag}</span>` : ''}${wide ? '' : tg(f)}</div>` +
  (wide ? `<p class="tx">${f.d}</p>${tg(f)}` : `<p>${f.d}</p>`) + (f.k === 'hush' ? hushExtra() : '') + '</div>';

// Hush setup and fix. Main sends 'hush-setup-event'; the secret never reaches this window. `done` counts ticked steps of the six.
// S.hushSt ({ phase, keys, lastError }) and S.dict.lastError are read when main sends them; without them the setup buttons show and no fix block does.
const call = (f, ...a) => (typeof api[f] === 'function' ? Promise.resolve(api[f](...a)).catch(() => null) : Promise.resolve(null));
const HS = { active: false, claude: true, done: 0, running: false, err: '', note: '' }, FX = {};
const HSTEPS = [['Claude opens Discord', 'In your Chrome, where you are signed in', 'Claude'], ['Makes an app named Hush', 'Asks you if a terms box needs a tick', 'Claude'],
  ['Adds the redirect', 'OAuth2, http://localhost', 'Claude'], ['Copies the Client ID', 'LOUPE catches it from the clipboard', 'Claude'],
  ['Reset Secret, then Copy', 'The one click that stays yours', 'you'], ['Hush is running', 'Keys saved where Hush reads them', 'LOUPE']];
// "dictation:" is the one error whose meaning is known (dictate.js done: the clip is gone); any other shows its own text alone.
const fixBlock = (addon, err) => err ? (err.startsWith('dictation:')
  ? `<div class="fx"><p class="et">The last dictation failed.</p><p>The recording was not kept, so say it again.</p></div>` +
    `<details class="det"><summary>Details</summary><pre>${esc(err)}</pre><button class="link" data-fx="copy" data-ad="${addon}">Copy details</button></details>`
  : `<div class="log bad">${esc(err)}</div>`) + `<div class="row"><button class="btn p bad" data-fx="fix" data-ad="${addon}">Fix with Claude</button></div>` +
  (FX[addon] ? `<div class="note">${esc(FX[addon])}</div>` : '') : '';
function hushExtra() {
  const h = S.hushSt || {}, tag = HS.running ? 'running' : HS.active ? 'setting up' : '';
  let x = '';
  if (HS.active) {
    x = (tag ? `<div><span class="tag${HS.running ? ' o' : ''}">${tag}</span></div>` : '') +
      (HS.claude ? '' : '<div class="note">Follow the steps in the Set up Hush window. This card turns to running when it is done.</div>') +
      (HS.claude ? `<ol class="stp">${HSTEPS.map(([t, d, w], k) => `<li class="${k < HS.done ? 'done' : k === HS.done ? 'now' + (w === 'you' ? ' you' : '') : ''}"><span class="n">${k < HS.done ? '✓' : k + 1}</span>` +
        `<span>${t}<small>${d}</small></span><span class="who">${w === 'Claude' && !HS.claude ? '' : w}</span></li>`).join('')}</ol>` : '');
    if (HS.err) x += fixBlock('hush', HS.err);
  } else if (!S.cfg.hush || h.keys === false || !S.hushSt) {
    x = '<div class="row"><button class="btn p" data-hs="claude">Set up with Claude</button><button class="link" data-hs="guide">Do it myself</button><button class="link" data-a="hushkeys">Enter keys by hand</button></div>';
  }
  if (!HS.active && (h.lastError || (S.cfg.hush && h.phase === 'failed' && h.note))) x += fixBlock('hush', h.lastError || h.note);
  if (HS.note) x += `<div class="note">${esc(HS.note)}</div>`;
  return x ? `<div class="hx">${x}</div>` : '';
}
async function startHush(mode) {
  HS.note = ''; HS.err = '';
  let r = await call('hushSetup', mode);
  if (mode === 'claude' && !(r && r.ok)) { HS.note = 'Claude is not installed here, so here is the guide.'; mode = 'guide'; r = await call('hushSetup', 'guide'); }
  if (r && r.ok) { Object.assign(HS, { active: true, claude: mode === 'claude', done: 0, running: false }); }
  paint();
}
async function fixAction(addon, what) {
  const text = await call('addonFixText', { addon });
  const copy = () => (text && navigator.clipboard ? navigator.clipboard.writeText(text).catch(() => {}) : null);
  if (what === 'copy') { await copy(); FX[addon] = text ? 'Details copied.' : 'Nothing to copy.'; }
  else { const r = await call('addonFix', { addon }); if (r && r.ok) FX[addon] = ''; else { await copy(); FX[addon] = 'Claude is not installed. Details copied instead.'; } }
  paint();
}
api.onHushSetup && api.onHushSetup(e => {
  if (!e || e.step === 'page') return;
  if (e.step === 'error') HS.err = String(e.text || '');
  else if (e.step === 'id') Object.assign(HS, { active: true, done: Math.max(HS.done, 4), err: '' });
  else if (e.step === 'secret') Object.assign(HS, { active: true, done: Math.max(HS.done, 5), err: '' });
  else if (e.step === 'saved') Object.assign(HS, { active: true, done: Math.max(HS.done, 5), err: '' });
  else if (e.step === 'running') Object.assign(HS, { active: true, done: 6, running: true, err: '' });
  paint();
});

// redraw without folding a Details the user has open
const fill = (el, html) => { const open = $('details[open]', el); el.innerHTML = html; const d = $('details', el); if (open && d) d.open = true; };

function paint() {
  if (!S) return;
  document.body.classList.toggle('mac', S.mac);
  $('#first').hidden = mode !== 'first'; $('#settings').hidden = mode !== 'settings';
  const F = feats(), html = F.map(f => card(f)).join('') + (S.hush ? card(HUSH(), true) : '');
  fill($('#fr-cards'), html); fill($('#set-cards'), html);
  $('#tiles').innerHTML = F.map(f => `<div class="tile${on(f.k) ? ' on' : ''}" title="${f.n}">${svg(f.ic, 28)}</div>`).join('');
  $('#cap').textContent = `${F.filter(f => on(f.k)).length} of ${F.length} on`;

  // the Claude link: session names are in the line, so text only
  const bad = BAD.includes(S.link.state), failed = bad && S.link.state !== 'none', fix = { none: 'Link Claude', broken: 'Repair link', node: 'Get Node.js', pipe: 'Try again' }[S.link.state];
  const line = S.link.line + (bad && S.link.problem ? ` · ${S.link.problem}` : '');
  $('#island').classList.toggle('need', bad); $('#island').classList.toggle('bad', failed); $('#island-t').textContent = bad ? S.link.line : 'Ready';
  $('#link-dot').className = `dot ${failed ? 'bad' : bad ? 'need' : 'ok'}`; $('#link-t').textContent = line;
  const lb = $('#link'); lb.disabled = !bad; lb.textContent = bad ? fix : 'Linked'; lb.classList.toggle('p', bad);
  $('#s-link').textContent = line;
  for (const id of ['#link-t', '#s-link', '#link', '#s-fix']) $(id).classList.toggle('bad', failed);
  $('#s-fix').hidden = !bad; $('#s-fix').textContent = fix || '';

  // first-run steps: 1 Link, w Where (Windows only), 2 Features
  $('#step1').style.display = step === 1 ? 'contents' : 'none'; $('#step2').style.display = step === 2 ? 'contents' : 'none';
  $('#stepw').style.display = step === 'w' ? 'contents' : 'none';
  $$('#dots button').forEach(b => {
    b.hidden = S.mac && b.dataset.s === 'w';
    if (b.dataset.s === String(step)) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  $('#back').hidden = step === 1;
  // Where: the left side shows one screen with the island at the pick, in place of the feature tiles
  $('#scr').hidden = step !== 'w'; $('#tiles').hidden = $('#cap').hidden = $('#island').hidden = step === 'w';
  $('#scr-isl').className = `isl ${S.cfg.where === 'corner' ? 'corner' : 'top'}`;
  $$('.pk').forEach(b => b.setAttribute('aria-pressed', String(S.cfg.where === b.dataset.w)));
  const next = $('#next');
  next.textContent = step === 2 ? 'Start LOUPE' : step === 1 && bad ? 'Skip for now' : 'Next';
  next.classList.toggle('p', step !== 1 || !bad);

  // dictation rows (Windows): the hotkey chips come from main, each with what else on this PC uses it
  if (S.dict) {
    const K = S.dict.keys, cur = K.find(k => k.on) || K[0], key = cur.label;
    $('#dkeys').innerHTML = K.map(k => `<button data-v="${k.id}" title="${k.conflict ? `Also used by: ${k.conflict}` : k.top ? 'Recommended' : ''}">${k.label}</button>`).join('');
    $('#s-dkey').textContent = cur.conflict ? `Also used by: ${cur.conflict}` : cur.top ? 'Recommended: nothing else on this PC uses it' : '';
    $('#s-dict').textContent = S.dict.game ? 'Paused while Apex runs'
      : S.cfg.dictMode === 'hold' ? `Hold ${key}, talk, let go. Text pastes where you type.` : `Tap ${key}, talk, tap again. Text pastes where you type.`;
    $('#s-whisper').textContent = S.dict.whisper || 'Not found. Dictation needs the whisper.cpp folder.';
    const noW = !S.dict.whisper && !!S.cfg.dictate; // red only once dictation is on
    $('#s-whisper').classList.toggle('bad', noW);
    for (const c of ['p', 'bad']) $('[data-a=whisper]').classList.toggle(c, noW);
    $('#dict-tg').setAttribute('aria-pressed', String(!!S.cfg.dictate));
    const df = $('#dict-fix'); df.hidden = !S.dict.lastError; fill(df, fixBlock('dictation', S.dict.lastError));
  }
  // island rows
  $$('.win-only').forEach(r => (r.hidden = S.mac));
  $$('.chips').forEach(c => $$('button', c).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v) === String(S.cfg[c.dataset.o]))));
  const { dx, cx } = S.cfg, corner = S.cfg.where === 'corner', dragged = cx != null; // cx: null until the corner is dragged
  const mv = $('#s-move'); mv.textContent = S.cfg.moving ? 'Done' : 'Move island'; mv.dataset.a = S.cfg.moving ? 'move-done' : 'move';
  mv.classList.toggle('p', !!S.cfg.moving);
  $('#s-pos').textContent = S.cfg.moving ? 'Drag the island, then Done. Esc puts it back.' : corner ? (dragged ? 'Where you put it' : 'In the corner')
    : dx ? `Dragged ${Math.abs(dx)} px sideways` : 'Centered';
  $('#s-reset').disabled = !(dx || dragged);
  $('#s-ver').textContent = S.ready ? `${S.version}, ${S.ready} downloaded` : S.version;
  const upd = $('#s-upd'); upd.textContent = S.ready ? `Restart to update to ${S.ready}` : 'Check'; upd.disabled = !S.ready && !S.packaged;
  if (mode === 'settings') paintIsland();
}
const set = s => { if (s) { S = s; paint(); } };

// Island block: controls read main's config (S.cfg first, then S), write through setupSet, and drive the local live preview.
const LOOKS = {
  top: [{ id: 'pill', nm: 'Pill', p: 'Hangs from the top edge', d: false }, { id: 'dot', nm: 'Dot', p: 'A small tab, hover to peek', d: true }],
  corner: [{ id: 'dot', nm: 'Dot', p: 'Only the orb, hover to peek', d: true }, { id: 'card', nm: 'Card', p: 'The session always shows', d: false }],
};
const COLORS = [['#5fc3d3', 'Cyan'], ['#a99cf0', 'Violet'], ['#ff9f43', 'Orange'], ['#4cd97b', 'Green'], ['#ececec', 'White']];
const ZOOM = { small: .85, normal: 1, large: 1.2 };
const PV = { st: 'work', notif: false, hov: '', timer: 0 };
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const C = (k, d) => { const v = S.cfg && S.cfg[k] !== undefined ? S.cfg[k] : S[k]; return v === undefined ? d : v; };
const OFF_BY_DEFAULT = ['hideIdle', 'lockPos']; // island toggles that start off
const isMac = () => (C('platform') ? C('platform') === 'darwin' : !!S.mac);
const mini = d => `<div class="mi${d ? ' d' : ''}"><i class="o"></i><span class="p">LOUPE</span><span class="v">working</span></div>`;
// 'above' (Windows) counts as a top-edge placement for looks and preview
const isTop = () => C('where', 'corner') !== 'corner';
const lookId = () => (isTop() ? C('lookTop', 'pill') : C('lookCorner', isMac() ? 'dot' : 'card'));

function thumb(seg) {
  let th = seg.querySelector('.th'); const fresh = !th;
  if (fresh) { th = document.createElement('i'); th.className = 'th'; th.style.transition = 'none'; seg.prepend(th); }
  const b = seg.querySelector('[aria-pressed=true]');
  th.style.opacity = b ? 1 : 0;
  if (b) { th.style.width = b.offsetWidth + 'px'; th.style.transform = `translateX(${b.offsetLeft}px)`; }
  if (fresh) { void th.offsetWidth; th.style.transition = ''; }
}
function paintPreview() {
  const top = isTop(), mac = isMac(), looks = LOOKS[top ? 'top' : 'corner'];
  const look = looks.find(l => l.id === lookId()) || looks[0], openOn = C('openOn', 'hover');
  const aside = PV.notif && C('notifyAside', true) && C('where', 'corner') === 'corner' && !mac;
  const live = $('#i-live'), big = $('#i-big');
  big.className = 'ms big' + (top ? ' on-top' : '');
  big.style.setProperty('--z', ZOOM[C('size', 'normal')] || 1);
  live.className = 'mi' + (look.d || aside ? ' d' : '') + (C('showCount', true) ? ' cnt' : '') + (C('showProj', true) ? '' : ' nop') + (C('showStep', true) ? '' : ' nostep')
    + (PV.st === 'need' ? ' need' : '') + (C('hideIdle', false) && PV.st === 'idle' ? ' gone' : '') + (aside ? ' aside' : '') + (PV.hov ? ' ' + PV.hov : '');
  live.style.setProperty('--need', C('needColor', COLORS[0][0]));
  $('#i-toast').classList.toggle('on', PV.notif);
  big.style.setProperty('--aside', ($('#i-toast').offsetWidth + 20) + 'px');
  $('#i-lv').textContent = PV.st === 'need' ? 'needs you' : PV.st === 'idle' ? 'idle' : 'working';
  $('#i-r2').className = 'r' + (PV.st === 'need' ? ' nd' : '');
  $('#i-hint').textContent = look.nm + (openOn === 'click' || look.d ? ' · hover to peek, click to open' : ' · hover to open');
  $$('#i-st button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === PV.st)));
  thumb($('#i-st'));
}
function paintIsland() {
  const top = isTop(), mac = isMac();
  // Screen: Main, every other display, With the mouse; hidden with one display
  const ds = C('displays', []) || [], disp = $('#i-disp');
  const opts = [['main', 'Main'], ...ds.filter(d => !d.primary).map(d => [String(d.id), d.label]), ['mouse', 'With the mouse']];
  $('#i-disprow').hidden = ds.length < 2;
  const sig = JSON.stringify(opts);
  if (disp.dataset.sig !== sig) { disp.dataset.sig = sig; disp.innerHTML = opts.map(([v, t]) => `<button data-v="${esc(v)}">${esc(t)}</button>`).join(''); }
  const cur = String(C('display', 'main')), prim = ds.find(d => d.primary), shown = prim && cur === String(prim.id) ? 'main' : cur;
  const DEF = { where: 'corner', size: 'normal', openOn: 'hover' };
  $$('#isl-set .seg[data-ik]').forEach(seg => {
    const k = seg.dataset.ik, val = k === 'display' ? shown : String(C(k, DEF[k]));
    $$('button', seg).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === val)));
  });
  $$('#isl-set .tg[data-ik]').forEach(t => t.setAttribute('aria-pressed', String(!!C(t.dataset.ik, !OFF_BY_DEFAULT.includes(t.dataset.ik)))));
  // Look cards follow Where
  $('#i-looks').innerHTML = LOOKS[top ? 'top' : 'corner'].map(l => `<button class="lp" data-look="${l.id}" aria-pressed="${l.id === lookId()}"><div class="ms${top ? ' on-top' : ''}">${mini(l.d)}</div><b>${l.nm}</b><small>${l.p}</small></button>`).join('');
  const nc = String(C('needColor', COLORS[0][0])).toLowerCase();
  $('#i-sw').innerHTML = COLORS.map(([c, n]) => `<button style="background:${c}" data-c="${c}" aria-label="${n}" aria-pressed="${c === nc}"></button>`).join('');
  $('#i-asiderow').classList.toggle('gdis', top || mac);
  // Glass sliders; Blur needs Windows 11's acrylic (cfg.acrylic from main)
  for (const k of ['see', 'blur']) { const r = $('#i-' + k), v = C(k, k === 'see' ? 18 : 0); r.value = v; r.style.setProperty('--p', v + '%'); $('#i-' + k + '-v').textContent = v + '%'; }
  const acr = !!C('acrylic', false);
  $('#i-blur').disabled = !acr; $('#i-blurrow').classList.toggle('gdis', !acr);
  $('#i-blursub').textContent = acr ? 'How soft the desktop looks behind it' : mac ? 'Windows 11 only for now' : 'Needs Windows 11';
  $$('#i-gp button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.see === +C('see', 18) && (!acr || +b.dataset.blur === +C('blur', 0)))));
  $('#i-asidesub').textContent = mac ? 'Windows only: slides left, then back' : 'Bottom right only: slides left, then back';
  paintPreview();
  $$('#isl-set .seg').forEach(thumb);
}
function put(k, v) { (S.cfg || S)[k] = v; paintIsland(); api.setupSet(k, v).then(set); }
$('#isl-set').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const seg = b.closest('.seg');
  if (b.matches('.tg[data-ik]')) return put(b.dataset.ik, !C(b.dataset.ik, !OFF_BY_DEFAULT.includes(b.dataset.ik)));
  if (seg && seg.dataset.ik) return put(seg.dataset.ik, b.dataset.v);
  if (b.dataset.look) return put(isTop() ? 'lookTop' : 'lookCorner', b.dataset.look);
  if (b.dataset.c) return put('needColor', b.dataset.c);
  if (b.dataset.see) { put('see', +b.dataset.see); if (C('acrylic', false)) put('blur', +b.dataset.blur); return; }
  if (seg && seg.id === 'i-st') { PV.st = b.dataset.v; return paintPreview(); }
  if (b.id === 'i-nt') { PV.notif = true; paintPreview(); clearTimeout(PV.timer); PV.timer = setTimeout(() => { PV.notif = false; paintPreview(); }, 4000); }
});
$('#isl-set').addEventListener('input', e => { const r = e.target.closest('input[data-pk]'); if (r) put(r.dataset.pk, +r.value); });
{
  const live = $('#i-live');
  live.onmouseenter = () => { PV.hov = lookId() === 'dot' || C('openOn', 'hover') === 'click' ? 'peek' : 'open'; paintPreview(); };
  live.onmouseleave = () => { PV.hov = ''; paintPreview(); };
  live.onclick = () => { PV.hov = 'open'; paintPreview(); };
  addEventListener('resize', () => $$('#isl-set .seg').forEach(thumb));
}

document.addEventListener('click', e => {
  const hb = e.target.closest('[data-hs]');
  if (hb) return void startHush(hb.dataset.hs);
  const fb = e.target.closest('[data-fx]');
  if (fb) return void fixAction(fb.dataset.ad, fb.dataset.fx);
  const t = e.target.closest('.tg[data-k]');
  if (t) return void api.setupSet(t.dataset.k, !on(t.dataset.k)).then(set);
  const w = e.target.closest('.pk[data-w]');
  if (w) return void api.setupSet('where', w.dataset.w).then(set);
  const c = e.target.closest('.chips button');
  if (c) { const o = c.parentElement.dataset.o; return void api.setupSet(o, o === 'closeDelay' ? Number(c.dataset.v) : c.dataset.v).then(set); }
  const a = e.target.closest('[data-a]');
  if (a && !a.disabled) api.setupDo(a.dataset.a).then(set);
});
// Move island: this window has the keyboard while you drag, so Esc and Enter end it here
addEventListener('keydown', e => {
  if (!S || !S.cfg.moving) return;
  if (e.key === 'Escape') { e.preventDefault(); api.setupDo('move-cancel').then(set); }
  else if (e.key === 'Enter') { e.preventDefault(); api.setupDo('move-done').then(set); }
});
const setStep = s => { step = s; paint(); };
// the step order: the Mac has no Where step
const ORDER = () => (S && S.mac ? [1, 2] : [1, 'w', 2]), at = d => ORDER()[ORDER().indexOf(step) + d];
$$('#dots button').forEach(b => (b.onclick = () => setStep(b.dataset.s === 'w' ? 'w' : +b.dataset.s)));
$('#back').onclick = () => setStep(at(-1));
$('#next').onclick = () => (step === 2 ? api.setupDo('close') : setStep(at(1)));

api.onSetup(set);
api.onSetupMode(m => { mode = m === 'first' ? 'first' : 'settings'; step = 1; paint(); });
api.setupGet().then(set);
