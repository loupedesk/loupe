// The LOUPE mark's three dots (dots.js) show the most urgent session. The list under it is plain text.
import { run, setLevel, setNeed } from './dots.js';

let claudeFront = false; // Claude's window is in front (main.js): no "needs you" sound, no panel popping open
window.loupe.onFront(on => { claudeFront = on; });
const $ = id => document.getElementById(id);
const island = $('island'), sess = $('sess'), more = $('more'), verbEl = $('verb'), projEl = $('proj'), cntEl = $('cnt');
const orbs = [$('orb-s'), $('orb-l')]; // collapsed and open sizes, same state
const rows = new Map();
let hovered = false, last = [];
// a bad Claude link (main.js linkState): { state, problem } or null. linkLater: Not now, until the state changes
let linkBad = null, linkLater = false;
const linkOn = () => !!linkBad && !linkLater;
const noPipe = () => linkOn() && linkBad.state === 'pipe'; // no hook can arrive: shows even over a listed session (Muse)
const linkFailed = () => linkOn() && linkBad.state !== 'none'; // red; not linked yet is setup, in cyan
const LINKWORD = { pipe: 'not connected', none: 'Claude not linked', broken: 'Claude link needs repair', node: 'Node.js not found' };

// Mac: main passes the notch size (pt) as ?notch=WxH; index.html's .notch rules shape the island around it
const notch = new URLSearchParams(location.search).get('notch');
if (notch) {
  const [w, h] = notch.split('x'), r = document.documentElement;
  r.classList.add('notch');
  r.style.setProperty('--notch-w', w + 'px');
  r.style.setProperty('--notch-h', h + 'px');
}

// a session's state as one of the four dot motions; ready, done, stopped and idle all read as Stable
const dotState = s => (s && ['need', 'work', 'think'].includes(s.state) ? s.state : 'idle');

// where: 'row' (panel), 'pill' or 'ear' (Mac notch). The plain-words line comes from sessions.js, cut at a word for each
function verb(s, where = 'row') {
  switch (s.state) {
    case 'need': return 'needs you';
    case 'think': return 'thinking';
    case 'work': return (s.line && s.line[where]) || 'working';
    case 'done': return 'done';
    case 'ready': return 'ready';
    case 'err': return 'stopped';
    default: return `idle ${ago(s.ts)}`;
  }
}
const ago = ts => {
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

// --- the dots: each canvas is sized from data-px; data-k is the dot spacing as a share of its height (orb-s: the
// mock island's 5.4 px spacing, 20 px x .27, on a 26 px canvas)
orbs.forEach(c => { c.style.width = c.style.height = c.dataset.px + 'px'; });
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
// new text fades in instead of snapping
function say(el, t) {
  if (el.textContent === t) return;
  el.textContent = t;
  if (!reduce.matches && getComputedStyle(el).opacity !== '0') el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
}
// a hidden canvas (the other size, or the whole island while nothing runs) is skipped; with none showing and the
// hand-off done, the loop stops until the next kick
let dotNow = 'idle', dictDot = null; // dictation (bottom of this file) takes the dots over while it runs
const kick = run(() => ({ state: dotNow, shown: orbs.filter(c => c.offsetParent).map(c => [c, +c.dataset.k]) }), reduce);
const setDots = st => { dotNow = dictDot || st; kick(); }; // also on every render: the island may have just shown

// a session's step in its project, from its title: "JG - QA" -> QA, "Website: booking card" -> booking card
const step = s => {
  const t = (s.title || '').replace(/^[^:-]*?\s(?:-|:)\s+|^[^:]+:\s+/, '');
  return t && t.toUpperCase() !== s.name.toUpperCase() ? t : s.wt || '';
};
const active = s => s.state === 'need' || s.state === 'work' || s.state === 'think';

// --- session list: one keyed cell per active thread, its name on top and what it's doing under it, reordered in place
const title = s => s.title || [s.name, s.wt].filter(Boolean).join(' › ');
function sync(list) {
  const live = new Set(list.map(s => s.id));
  for (const [k, r] of rows) if (!live.has(k)) { r.remove(); rows.delete(k); }
  list.forEach((s, i) => {
    let r = rows.get(s.id);
    if (!r) {
      r = document.createElement('div');
      r.innerHTML = '<div class="top"><span class="n"></span><span class="bg"></span></div><div class="v"></div>';
      rows.set(s.id, r);
    }
    r.onclick = () => { if (!dragged) window.loupe.open(s.id); };
    const want = i === 0 ? sess.firstChild : rows.get(list[i - 1].id).nextSibling;
    if (r !== want) sess.insertBefore(r, want || more);
    r.className = 'r' + (s.state === 'need' ? ' need' : s.state === 'ready' ? ' new' : active(s) ? '' : ' quiet')
      + (!active(s) && s.state !== 'ready' && !(i && !active(list[i - 1]) && list[i - 1].state !== 'ready') ? ' first' : '') + (s.desktop ? '' : ' term') + (s.host ? ' go' : '');
    r.querySelector('.n').textContent = r.title = title(s);
    say(r.querySelector('.v'), verb(s));
    const bg = bgCount(s.id);
    r.querySelector('.bg').textContent = bg ? `${bg} bg` : '';
  });
}

// cards closed with the × stay closed for that ask; mirrored asks have no req, so key them by session + arrival
const dismissed = new Set();
const askKey = s => s.ask.req || `${s.id}:${s.ask.at}`;
// the card you are reading stays first until its ask is gone; a newer prompt waits behind it. By arrival, not req: a
// held ask handed back to the thread loses its req but is the same prompt.
const askId = s => `${s.id}:${s.ask.at}`;
const pickAsk = (asking, held) => asking.find(s => askId(s) === held) || asking[0];

// the pill stays on one thread while it works, so it doesn't flip between threads on every call; needs-you and stopped still win
let pinned = null;
function top(list) {
  const s = list.find(x => x.state === 'need' || x.state === 'err') || list.find(x => x.id === pinned && active(x)) || list[0];
  pinned = s ? s.id : null;
  return s;
}

window.loupe.onState(render);
function render(list) {
  last = list;
  // the open list shows only active threads: working, thinking or waiting on you
  const act = list.filter(active), app = act.filter(s => s.desktop), termS = act.filter(s => !s.desktop), term = termS.length;

  island.classList.toggle('empty', !list.length && !linkOn()); // not linked: stay visible, like a needs-you
  const head = top(list);
  island.classList.toggle('idle', !!head && !noPipe() && (head.state === 'idle' || head.state === 'done')); // lighter glass
  const asking = list.filter(s => s.ask && !dismissed.has(askKey(s)));
  // Claude in front: you answer there, so the panel doesn't pop open. The orb still shows "needs you".
  if (!closing) setOpen(hovered || (!claudeFront && (asking.length > 0 || list.some(s => s.state === 'need' && !s.ask))));

  const st = noPipe() || (!head && linkOn()) ? 'need' : dotState(head); // a bad Claude link reads like a needs-you
  const failed = linkFailed() && (noPipe() || !head);
  setDots(failed ? 'err' : st);
  if (!dictDot) { // dictating: the pill is the recorder until it's done
    say(projEl, head && !noPipe() ? [head.name, step(head)].filter(Boolean).join(' › ') : '');
    say(verbEl, head && !noPipe() ? verb(head, notch ? 'ear' : 'pill') : linkOn() ? LINKWORD[linkBad.state] : '');
    verbEl.classList.toggle('need', st === 'need'); verbEl.classList.toggle('bad', failed);
  }
  cntEl.textContent = act.length; cntEl.classList.toggle('on', act.length >= 2); // shown by the Count setting, not when open or in the orb

  const calm = !act.length;
  // busy to calm: free the memory the busy panel used once it has settled, instead of minutes later (MEM-2)
  if (calm && !island.classList.contains('calm')) trimSoon = setTimeout(() => window.loupe.trim(), 5000);
  if (!calm) clearTimeout(trimSoon);
  island.classList.toggle('calm', calm);
  // #8: new sessions show "ready" with the active ones; up to four recent idle ones sit under them, dimmed
  const ready = list.filter(s => s.state === 'ready' && s.desktop), recent = list.filter(s => !active(s) && s.state !== 'ready' && s.desktop).slice(0, 4);
  sync([...app.slice(0, 8).sort((a, b) => a.t0 - b.t0), ...ready, ...termS, ...recent]); // rows keep their place: by start, not by latest event
  const need = act.filter(s => s.state === 'need').length, n = app.length;
  $('hd').innerHTML = calm ? (linkOn() ? LINKWORD[linkBad.state].toLowerCase() : 'nothing running') : `<b>${n} active</b>${need ? ` · ${need} need${need === 1 ? 's' : ''} you` : ''}${ready.length ? ` · ${ready.length} ready` : ''}`;
  more.textContent = term ? `${sess.classList.contains('showterm') ? '−' : '+'}${term} terminal` : '';

  island.classList.toggle('asking', asking.length > 0);
  renderAsk(pickAsk(asking, held), asking.length - 1);
  cues(list);
  renderProcs();
}

// --- audio cues, synthesized (picked in cues.html): N4 needs you, D1 done, E1 error
let sound = true, quiet = false; // quiet: ZLEEP has the screens off (main.js), so no cues
const actx = new AudioContext(), master = actx.createGain(); // master = volume slider
master.connect(actx.destination);
function note(f, at, len, type, peak) {
  const t = actx.currentTime + at, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(master); o.start(t); o.stop(t + len + 0.05);
}

// a soft muted note: a sine with two quiet overtones that fade before it (cues.html W2)
function felt(f, at, peak = .12) {
  for (const [r, gn, len] of [[1, 1, .4], [2, .3, .15], [3, .1, .08]]) {
    const t = actx.currentTime + at, o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = f * r;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak * gn, t + .012); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(master); o.start(t); o.stop(t + len + .05);
  }
}

// open panel: speaker at top right, click shows the volume slider (0 = silent); saved through main's config
const muteEl = $('mute'), volEl = $('volume');
function showSound() {
  const off = !sound || +volEl.value === 0;
  muteEl.classList.toggle('off', off);
  muteEl.querySelector('use').setAttribute('href', off ? '#muted' : '#vol');
}
muteEl.onclick = () => muteEl.parentElement.classList.toggle('show');
// right click: mute / unmute, same switch as the tray's Sounds
muteEl.oncontextmenu = e => { e.preventDefault(); sound = !sound; window.loupe.setConfig({ sound }); showSound(); };
volEl.oninput = () => { master.gain.value = +volEl.value; showSound(); };
volEl.onchange = () => { window.loupe.setConfig({ volume: +volEl.value }); if (sound) CUE.done(); }; // preview the level
const CUE = {
  need: () => { note(330, 0, .18, 'sine', .3); note(440, .12, .3, 'sine', .22); },
  done: () => note(1760, 0, .06, 'sine', .12),
  err: () => { note(220, 0, .15, 'triangle', .25); note(196, .17, .25, 'triangle', .25); },
  // dictation: W2 "felt" from cues.html (Julian, 2026-12-11): C5 then G5 to start, back down to stop
  rec: () => { felt(523, 0); felt(784, .07); },
  stop: () => { felt(784, 0); felt(523, .07); },
  cancel: () => felt(392, 0, .08),
};
const ding = k => { if (sound && !quiet) { actx.resume(); CUE[k](); } };

let trimSoon = 0;
const seen = new Map(); // session id -> last state; a session's first sighting stays silent
function cues(list) {
  for (const s of list) {
    const was = seen.get(s.id);
    if (sound && !quiet && was && was !== s.state && CUE[s.state] && !(claudeFront && s.state === 'need')) CUE[s.state]();
    seen.set(s.id, s.state);
  }
}

// ask card: rebuilt only when the request changes, so a half-picked multi-select survives state pushes
const askEl = $('card');
const ICON = { Bash: 'run', PowerShell: 'run', Edit: 'edit', Write: 'edit', MultiEdit: 'edit', NotebookEdit: 'edit', Read: 'read' };
let shown = null, held = null; // held: askId of the card on screen
// a card that just changed or appeared ignores clicks for half a second: that click was meant for what was there before
const GUARD_MS = 500;
let swapAt = -GUARD_MS;
askEl.addEventListener('click', e => { if (performance.now() - swapAt < GUARD_MS) { e.stopPropagation(); e.preventDefault(); } }, true);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function btn(text, cls, onClick) {
  const b = el('button', 'btn' + (cls ? ' ' + cls : ''), text);
  b.onclick = onClick;
  return b;
}

// labelled text in a box that scrolls, with "More below" over its corner until the end shows. Always textContent, never HTML.
function box(rows, cls, onEnd = () => {}) { // onEnd: the last line has been on screen
  const wrap = el('div', 'box'), code = el('div', 'code ' + cls), below = el('span', 'below', 'More below');
  rows.forEach(([k, v]) => { if (rows.length > 1 || cls === 'rules') code.append(el('div', 'k', k)); code.append(el('div', 'v', v)); });
  const mark = () => {
    const under = code.scrollTop + code.clientHeight < code.scrollHeight - 2;
    below.classList.toggle('on', under);
    if (code.clientHeight && !under) onEnd();
  };
  code.onscroll = mark;
  new ResizeObserver(mark).observe(code); // also when the panel opens: closed, the box has no height
  wrap.append(code, below);
  return wrap;
}

function renderAsk(s, waiting) {
  const key = s ? askKey(s) + (s.ask.sent ? ' sent' : s.ask.closed ? ' closed' : '') : null;
  if (key === shown) {
    const w = askEl.querySelector('.wait');
    if (w) w.textContent = waiting > 0 ? `1 of ${waiting + 1}` : '';
    return;
  }
  shown = key; held = s ? askId(s) : null; swapAt = performance.now();
  window.loupe.focus(false); // a new card or none: give the keyboard back
  askEl.replaceChildren();
  if (!s) return;
  const a = s.ask, send = choice => {
    if (typeof choice === 'string') shown = held = null; // a question keeps its card, for Undo
    window.loupe.answer(a.req, choice);
  };

  const who = el('div', 'who');
  who.append(el('b', '', s.name), ...(step(s) ? [el('span', 'st', step(s))] : []));
  if (a.kind === 'perm') { // the tool, as its icon or its name
    const t = el('span', 't');
    t.innerHTML = `<svg class="i" style="width:13px;height:13px"><use href="#${ICON[a.tool] || 'run'}"/></svg>`;
    if (!ICON[a.tool]) t.append(a.tool);
    who.append(t);
  }
  who.append(el('span', 'sp'), el('span', 'wait', waiting > 0 ? `1 of ${waiting + 1}` : ''));
  // In Claude: a labelled pill left of the answer buttons. Hands a held ask back to the thread, then opens the session.
  // Muse (muse.js) has no Claude thread to open: its cards are read-only, answered in the Muse app
  const inApp = s.id.startsWith('muse:') ? el('span', 'mnote', 'Answer in the Muse app') : btn('', 'go', () => { if (a.req && !a.both) send('app'); window.loupe.open(s.id); });
  if (inApp.tagName === 'BUTTON') inApp.innerHTML = '<svg class="i"><use href="#out"/></svg>In Claude';
  // ×: close the card here. A held ask goes back to Claude Code, which then asks in the thread
  const close = el('button', 'link');
  close.title = 'Dismiss';
  close.innerHTML = '<svg class="i" style="width:13px;height:13px"><use href="#x"/></svg>';
  close.onclick = () => { dismissed.add(askKey(s)); if (a.req && !a.both) send('app'); shown = held = null; render(last); };
  who.append(close);
  askEl.append(who);

  if (a.kind === 'perm') {
    if (a.fields.length) askEl.append(box(a.fields, ''));
    const always = btn('Always', '', () => send('always'));
    always.disabled = true; // until every rule it adds has been on screen
    if (a.req && a.always.length) askEl.append(box(a.always, 'rules', () => { always.disabled = false; }));
    const row = el('div', 'btns');
    row.append(inApp, el('span', 'sp'));
    if (a.long) row.append(el('span', 'mnote', 'Too long to show in full'));
    if (!a.req) { inApp.classList.add('pri'); return askEl.append(row); } // mirrored: answered in the thread, so In Claude is the one action
    row.append(btn('Allow', 'pri', () => send('allow')), btn('Deny', '', () => send('deny')));
    if (a.always.length) row.append(always);
    askEl.append(row);
    return;
  }

  // answered: Undo for as long as main holds it
  if (a.sent) {
    const row = el('div', 'btns');
    row.append(el('span', 'sp'), btn('Undo', '', () => window.loupe.undo(a.req)));
    askEl.append(el('div', 'q sent', `Sent: ${a.sent}`), row);
    return;
  }
  // pick, then Submit at the bottom. Held: Submit answers here, and Other takes a typed answer.
  // Mirrored: only the thread can answer, so the button opens the session there.
  const OTHER = '\0other', picks = {}, typed = {};
  const val = (q, l) => (l === OTHER ? typed[q.question].value.trim() : l);
  const done = () => a.questions.every(q => picks[q.question] && picks[q.question].length && picks[q.question].every(l => val(q, l)));
  const answers = () => Object.fromEntries(a.questions.map(q => [q.question, picks[q.question].map(l => val(q, l)).join(', ')]));
  const pick = (q, label, row) => {
    const cur = picks[q.question] || [];
    picks[q.question] = !q.multiSelect ? [label] : cur.includes(label) ? cur.filter(x => x !== label) : [...cur, label];
    row.querySelectorAll('.opt').forEach(x => x.classList.toggle('sel', picks[q.question].includes(x.dataset.label)));
    const other = picks[q.question].includes(OTHER);
    row.classList.toggle('typing', other);
    // typing needs keyboard focus, which LOUPE otherwise never takes; it gives it back on answer or dismiss
    if (other && label === OTHER) { window.loupe.focus(true); typed[q.question].focus(); }
    if (a.req) submit.disabled = !done();
  };
  a.questions.forEach((q, n) => {
    const { q: head, why } = a.parts[n];
    askEl.append(el('div', 'q', head));
    if (why || (q.options || []).some(o => o.description)) { // one line on why it asks; More shows the rest of it, and every option in full
      const w = el('div', 'why'), t = el('span', '', why || ''), more = el('button', 'more1', 'More');
      more.onclick = () => { more.textContent = w.classList.toggle('all') ? 'Less' : 'More'; row.classList.toggle('all', w.classList.contains('all')); };
      w.append(t, more);
      askEl.append(w);
      // nothing cut off, here or in the options: no button (watches the options: a hidden why line never resizes)
      queueMicrotask(() => new ResizeObserver(() => { if (!w.classList.contains('all')) more.hidden = ![t, ...row.querySelectorAll('.d')].some(x => x.scrollWidth > x.clientWidth); }).observe(row));
    }
    const row = el('div', 'opts');
    const opt = (label, i, text, desc, rec) => {
      const b = el('button', 'opt');
      b.dataset.label = label;
      b.append(el('span', 'k', String(i + 1)), el('span', 'l', text), el('span', 'd', desc || ''), ...(rec ? [el('span', 'rec', 'rec')] : []));
      b.onclick = () => pick(q, label, row);
      row.append(b);
    };
    (q.options || []).forEach((o, i) => {
      const rec = /\s*\(Recommended\)\s*$/i.test(o.label);
      opt(o.label, i, o.label.replace(/\s*\(Recommended\)\s*$/i, ''), o.description, rec);
    });
    if (a.req) {
      opt(OTHER, (q.options || []).length, 'Other', 'Write your own answer');
      const t = typed[q.question] = el('textarea', 'other');
      t.rows = 2; t.placeholder = 'Type your answer';
      t.oninput = () => { submit.disabled = !done(); };
      t.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (done()) submit.click(); } };
      row.append(t);
    }
    askEl.append(row);
  });
  // mirrored: Claude owns it, so In Claude is the one action, no picking needed (#14)
  const submit = btn('Submit', 'pri', () => { if (done()) send(answers()); });
  submit.disabled = true;
  const ft = el('div', 'btns');
  ft.append(inApp, el('span', 'sp'));
  if (a.req) ft.append(submit); else inApp.classList.add('pri');
  askEl.append(ft);
}

// Windows 11 Blur slider: main keeps an acrylic window (system rounded corners) on the island's visible surface; null hides it
// (blur off, island gone, or faded out by Hide when idle)
let blurOn = false, blurLast = '';
function sendBlur() {
  if (!window.loupe.blurRect) return;
  const surf = document.querySelector('.goo .main') || island, r = surf.getBoundingClientRect(), wrap = island.closest('.wrap');
  const shown = blurOn && r.bottom > 1 && r.width > 1 && r.height > 1 && +getComputedStyle(wrap).opacity > .05;
  // the surface reaches above the screen edge: clip it at the top
  const y = Math.max(0, r.top);
  const rect = shown ? { x: r.left, y, w: r.width, h: r.bottom - y } : null;
  const key = JSON.stringify(rect);
  if (key !== blurLast) { blurLast = key; window.loupe.blurRect(rect); }
}
new ResizeObserver(sendBlur).observe(island);
island.closest('.wrap').addEventListener('transitionend', sendBlur);
addEventListener('resize', sendBlur);

// --- open / close: the island morphs between its two sizes, content fades in on top
const EASE = 'cubic-bezier(.32,.72,0,1)'; // fast start, long soft settle
let morph = null, fading = null, closeDelay = 300, closing = null;
window.loupe.onConfig(c => {
  closeDelay = c.closeDelay; sound = c.sound; quiet = !!c.quiet;
  procsCfg = { ok: !!c.procsOk, on: !!c.procs, asked: !!c.procsAsked };
  if (!procsCfg.on) { procs = null; pview = false; }
  renderProcs();
  document.body.classList.toggle('goo-on', c.goo);
  document.documentElement.classList.toggle('dock', c.spot === 'dock');
  document.documentElement.classList.toggle('corner', c.spot === 'corner');
  document.documentElement.classList.toggle('aleft', !!c.aleft); document.documentElement.classList.toggle('adown', !!c.adown);
  const wasMoving = moving; moving = !!c.moving; document.documentElement.classList.toggle('moving', moving);
  if (moving && !wasMoving) setOpen(false);
  requestAnimationFrame(placeMv);
  document.documentElement.classList.toggle('menubar', !!c.menubar); // Mac top, no notch: fits the menu bar
  document.documentElement.classList.toggle('orb', !!c.orb); // the orb alone until a session needs you: the Mac corner, or a Windows corner card over an app's controls
  const R = document.documentElement.classList;
  R.toggle('no-proj', c.showProj === false); R.toggle('no-step', c.showStep === false); R.toggle('no-count', c.showCount === false);
  R.toggle('open-click', c.openOn === 'click'); R.toggle('hide-idle', !!c.hideIdle);
  const need = /^#[0-9a-f]{6}$/i.test(c.needColor) ? c.needColor : '#5fc3d3';
  document.documentElement.style.setProperty('--accent', need); setNeed(need); kick();
  document.documentElement.style.setProperty('--op', String(1 - (Number.isInteger(c.see) ? c.see : 18) / 100)); // See-through slider
  blurOn = !notch && c.blur > 0; sendBlur();
  volEl.value = master.gain.value = c.volume;
  showSound();
});

function setOpen(open) {
  if (open && moving) return; // Move island: it stays closed while you drag it
  if (island.classList.contains('open') === open && !fading) return;
  if (open) swapAt = performance.now(); // the card appears under the cursor
  if (!open) muteEl.parentElement.classList.remove('show'); // slider starts hidden next time
  if (!open) { pview = false; pask = null; review = false; } // opens on the thread list next time
  if (morph) morph.cancel();
  if (fading) { fading.cancel(); fading = null; }
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!open && !reduce && island.classList.contains('open')) {
    // closing: let the open content fade out first, then shrink
    fading = island.querySelector('.body').animate(
      [{ opacity: 1 }, { opacity: 0 }], // no blur filter: blurring text every frame stutters
      { duration: 120, easing: 'ease-out', fill: 'forwards' });
    fading.onfinish = () => { fading.cancel(); fading = null; renderProcs(); resize(false); };
    return;
  }
  if (open && procsCfg.on) window.loupe.procs();
  if (!open) renderProcs();
  if (!reduce) resize(open); else island.classList.toggle('open', open);
  kick(); // the other canvas just became visible
}

function resize(open) {
  const a = island.getBoundingClientRect();
  island.classList.toggle('open', open);
  kick();
  const b = island.getBoundingClientRect();
  morph = island.animate(
    [{ width: a.width + 'px', height: a.height + 'px' }, { width: b.width + 'px', height: b.height + 'px' }],
    { duration: open ? 520 : 440, easing: EASE });
  const corner = document.documentElement.classList.contains('corner'); // the corner card has no drop
  const rises = corner && !document.documentElement.classList.contains('adown'); // a card at the top opens downward
  if (document.body.classList.contains('goo-on') && !corner) drip(open, a.height, b.height);
  (open ? island.querySelector('.body') : island.querySelector('.mini')).animate(
    [{ opacity: 0, transform: `translateY(${rises ? 4 : -4}px) scale(.98)` }, { opacity: 1, transform: 'none' }],
    { duration: open ? 420 : 320, delay: open ? 110 : 140, easing: EASE, fill: 'backwards' });
}

// gooey droplet: on expand it overshoots the panel's bottom edge and gets absorbed; on collapse it
// trails the shrinking panel and melts back into the bar. y = droplet centre, in island px.
const dropEl = $('drop');
function drip(open, from, to) {
  const at = y => `translateY(${y + 20 - 15}px)`; // goo layer starts 20px above the island; drop is 30px
  // more stops and one soft curve, so the drop glides instead of snapping between three points
  const frames = open
    ? [[from - 8, .55, 0], [to * .6, .85, .25], [to + 10, 1, .5], [to - 6, .85, .75], [to - 24, .6, 1]]
    : [[from - 24, .8, 0], [from * .75, .95, .2], [from * .5, 1, .45], [to + 14, .8, .75], [to - 8, .5, 1]];
  document.body.classList.add('gooing');
  dropEl.animate(frames.map(([y, s, offset]) => ({ transform: `${at(y)} scale(${s})`, offset, opacity: 1 })),
    { duration: open ? 640 : 700, easing: 'cubic-bezier(.45,.05,.25,1)' })
    .onfinish = () => document.body.classList.remove('gooing');
}

// a brief hover-intent delay, so passing the cursor over the top edge doesn't pop the panel open
const OPEN_DELAY = 250;
let entering = null;
const orbMode = () => document.documentElement.classList.contains('orb');
const clickMode = () => orbMode() || document.documentElement.classList.contains('open-click'); // open on a click, not on hover
// orb: hovering shows what's running now (the mini line), a click opens the full panel
function peek(on) {
  if (island.classList.contains('peek') === on) return;
  const a = island.getBoundingClientRect();
  island.classList.toggle('peek', on); kick();
  if (reduce.matches || island.classList.contains('open')) return;
  const b = island.getBoundingClientRect();
  island.animate([{ width: a.width + 'px', height: a.height + 'px' }, { width: b.width + 'px', height: b.height + 'px' }], { duration: 380, easing: EASE });
  if (on) island.querySelector('.mini').animate([{ opacity: 0, transform: 'translateX(6px)' }, { opacity: 1, transform: 'none' }],
    { duration: 300, delay: 90, easing: EASE, fill: 'backwards' });
}
island.addEventListener('mouseenter', () => {
  window.loupe.hover(true);
  clearTimeout(closing); closing = null;
  if (island.classList.contains('open')) { hovered = true; return; } // still open from the last hover
  if (orbMode()) return peek(true);
  if (clickMode()) return; // the mini line already shows; a click opens
  entering = setTimeout(() => { entering = null; hovered = true; setOpen(true); }, OPEN_DELAY);
});
island.addEventListener('mouseleave', () => {
  window.loupe.hover(false);
  clearTimeout(entering); entering = null;
  peek(false);
  if (!hovered) return; // never opened
  hovered = false;
  clearTimeout(closing);
  closing = setTimeout(() => { closing = null; setOpen(last.some(s => s.state === 'need')); }, closeDelay);
});
window.loupe.onLeave(() => island.dispatchEvent(new MouseEvent('mouseleave'))); // main saw the cursor outside the window
more.addEventListener('click', () => sess.classList.toggle('showterm'));
// Windows: press and drag the island to slide it along its edge (#10), or the corner anywhere. Under 5 px of travel
// it stays a click. Lock position turns it off.
let dragged = false, canDrag = false; // main says: Windows, and Lock position off
window.loupe.onConfig(c => { canDrag = !!c.canDrag; });
if (!notch) island.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !canDrag || e.target.closest('button, input, textarea, .code')) return;
  const corner = document.documentElement.classList.contains('corner');
  const x0 = e.screenX, y0 = e.screenY, id = e.pointerId;
  let going = false; // this press has turned into a drag
  const at = ev => ({ dx: ev.screenX - x0, dy: corner || moving ? ev.screenY - y0 : 0, alt: ev.altKey });
  const move = ev => {
    const d = at(ev);
    if (!going && Math.hypot(d.dx, d.dy) < 5) return;
    if (!going) { going = true; island.setPointerCapture(id); window.loupe.drag({ phase: 'start', dx: 0, dy: 0 }); }
    window.loupe.drag({ phase: 'move', ...d });
  };
  const up = ev => {
    island.removeEventListener('pointermove', move); island.removeEventListener('pointerup', up); island.removeEventListener('pointercancel', up);
    if (going) { dragged = true; window.loupe.drag({ phase: 'end', ...at(ev) }); setTimeout(() => { dragged = false; }, 0); }
  };
  island.addEventListener('pointermove', move); island.addEventListener('pointerup', up); island.addEventListener('pointercancel', up);
});
// Move island: Reset and Done sit beside the island, on the side it opens toward
let moving = false;
const mvEl = $('mv');
function placeMv() {
  if (!moving) return;
  const r = island.getBoundingClientRect(), m = mvEl.getBoundingClientRect(), down = document.documentElement.classList.contains('adown') || !document.documentElement.classList.contains('corner');
  const x = Math.max(4, Math.min(innerWidth - m.width - 4, r.left + r.width / 2 - m.width / 2));
  mvEl.style.left = x + 'px'; mvEl.style.top = (down ? r.bottom + 10 : r.top - m.height - 10) + 'px';
}
new ResizeObserver(placeMv).observe(island);
$('mv-done').addEventListener('click', () => window.loupe.move('done'));
$('mv-reset').addEventListener('click', () => window.loupe.move('reset'));
// a click on the open panel (a session row included, which also jumps to it) folds it away. It stays shut until
// the cursor leaves and comes back, since mouseenter only fires again then. A card waiting for an answer keeps it open.
island.addEventListener('click', e => {
  if (dragged) { dragged = false; return; } // the end of a drag, not a click
  if (!island.classList.contains('open') && clickMode()) { hovered = true; island.classList.remove('peek'); return setOpen(true); }
  if (!island.classList.contains('open') || e.target.closest('button, input, #card, #more, #procs, #upd, #link') ||
    muteEl.parentElement.contains(e.target)) return;
  if (last.some(s => s.ask && !dismissed.has(askKey(s)))) return;
  clearTimeout(closing); closing = null; hovered = false;
  setOpen(false);
});

// Mac: the open panel's glass is a native window behind this one (main.js). Keep it on the island's rect
// while open or morphing. It starts 16px above the screen, so its top corners are off-screen and the top is square.
if (notch) {
  const top = -16, min = +notch.split('x')[1] + 30;
  new ResizeObserver(() => {
    const r = island.getBoundingClientRect();
    const on = island.classList.contains('open') || (morph && morph.playState === 'running');
    window.loupe.glass(on && r.height > min ? { x: r.left, y: top, w: r.width, h: r.height - top } : null);
  }).observe(island);
}

// Windows: main keeps the closed island off the front app's controls (main.js, avoid). It needs the island's rect in
// the window; null while it is hidden or open, which also stops the sampling.
if (!notch) { // the Mac has no listener for it
  const sendRect = () => {
    const r = island.getBoundingClientRect();
    window.loupe.islandRect(r.width && !island.classList.contains('open') ? { x: r.left, y: r.top, w: r.width, h: r.height } : null);
  };
  new ResizeObserver(sendRect).observe(island);
  new MutationObserver(sendRect).observe(island, { attributes: true, attributeFilter: ['class'] });
  window.loupe.onConfig(() => requestAnimationFrame(sendRect)); // a new spot (top, corner, orb) moves it without a resize
}

// Mac: main reports where the front app's menus end and the menu bar icons start (window x). When the menus reach
// the left ear, the orb and project slide right through the notch to sit before the verb, shortened to fit before
// the icons; with no room for both, the verb steps aside. Short menus again: they slide back.
if (notch && window.loupe.onMenubar) {
  const mini = island.querySelector('.mini'), side = mini.querySelector('.side'), gap = mini.querySelector('.gap'), orbS = $('orb-s');
  let bar = null;
  const home = () => {
    mini.classList.remove('crowded', 'noverb', 'compact', 'gone');
    mini.style.removeProperty('--dx-side'); mini.style.removeProperty('--dx-verb');
    projEl.style.maxWidth = verbEl.style.maxWidth = '';
  };
  // the orb alone, left of the notch; right of it when menus reach that far; hidden when both sides are full.
  // No helper report (no Accessibility yet): compact too, since nothing says the ears are clear.
  const compact = mx => {
    mini.classList.add('compact');
    const ol = mx + orbS.offsetLeft, nr = mx + gap.offsetLeft + gap.offsetWidth, w = orbS.offsetWidth;
    if (!bar || bar.right <= ol - 6) return;
    if (bar.status >= nr + 10 + w + 6) mini.style.setProperty('--dx-side', `${nr + 10 - ol}px`);
    else mini.classList.add('gone');
  };
  const ears = () => {
    if (island.classList.contains('open')) return; // the row is hidden; keep it as it is for when the panel closes
    home();
    if (island.classList.contains('idle') || !projEl.textContent) return;
    const mx = mini.getBoundingClientRect().left;
    if (!bar) return compact(mx);
    // the right ear's far edge (the verb, or the dictation wave), against where the menu bar icons start
    const rEnd = Math.max(0, ...[verbEl, ...island.querySelectorAll('.dwave, .dtm, .dtag')].map(e => e.getBoundingClientRect().right));
    const leftClear = bar.right <= mx + side.offsetLeft + 2, rightClear = rEnd <= bar.status - 6;
    if (leftClear && rightClear) return;
    if (leftClear) return compact(mx); // small screen: icons reach the right ear
    const x0 = Math.max(bar.right, mx + gap.offsetLeft + gap.offsetWidth) + 10; // past the menus and the notch
    const room = bar.status - 10 - x0, lead = orbS.offsetWidth + 7;
    const vw = verbEl.offsetWidth; // includes its 10px left padding, the space after the project
    if (lead + projEl.offsetWidth + vw > room) {
      let pmax = room - lead - Math.min(vw, 90);
      if (pmax < 40) { mini.classList.add('noverb'); pmax = room - lead; }
      if (pmax < 40) { mini.classList.remove('noverb'); return compact(mx); } // not even a short project fits
      projEl.style.maxWidth = Math.max(pmax, 0) + 'px';
      if (!mini.classList.contains('noverb')) verbEl.style.maxWidth = Math.max(room - lead - projEl.offsetWidth - 10, 0) + 'px';
    }
    mini.classList.add('crowded');
    mini.style.setProperty('--dx-side', `${x0 - (mx + orbS.offsetLeft)}px`);
    mini.style.setProperty('--dx-verb', `${x0 + lead + projEl.offsetWidth - (mx + verbEl.offsetLeft)}px`);
  };
  window.loupe.onMenubar(m => { bar = m; ears(); });
  window.loupe.onState(() => requestAnimationFrame(ears)); // after render() has set the text
  new MutationObserver(() => requestAnimationFrame(ears)).observe(island, { attributes: true, attributeFilter: ['class'] });
}

// --- Processes (Windows): what Claude sessions left running, from reap.ps1 via main. Off until turned on.
// One line per thread (click to open its rows), "No session" for leftovers of threads that are gone, and one line
// of suggested kills at the bottom: everything thread-less, plus the tasks of threads idle 2 h or more.
// Keep rows (allow.txt) are never suggested. Every kill asks first.
const IDLE_MS = 2 * 3600e3, YOUNG_H = 1 / 60; // rows under a minute old are tool calls still running: not shown
let procsCfg = { ok: false, on: false, asked: true }, procs = null, pview = false, pask = null, review = false, presult = '', pfail = ''; // pfail: the red headline when a kill failed
const openG = new Set(), unpicked = new Set();
const procsEl = $('procs'), procrow = $('procrow'), chipEl = $('chip'), updEl = $('upd');
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hrs = h => h < 1 ? `${Math.max(1, Math.round(h * 60))}m` : h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`;
// a leftover is still in use while under 15 min old, or while its command runs from the folder of a working
// session (a dev server whose launching shell exited): no Kill, never suggested (#16)
const norm = p => String(p).toLowerCase().replace(/\\/g, '/').replace(/\/+$/, '');
// shortcut: the folder only matches when the command names it (a server run by its full path, C:/ or /c/ form);
// Bash tool command lines carry no cwd, so for those the 15 minutes do the work. Upgrade: read each orphan's cwd.
const inFolder = (cmd, cwd) => { const c = norm(cmd), d = norm(cwd); return c.includes(d) || c.includes(d.replace(/^([a-z]):/, '/$1')); };
const inUse = r => Date.now() - Date.parse(r.Started) < 15 * 60e3 ||
  last.some(s => active(s) && s.cwd && inFolder(r.Cmd, s.cwd));
const bgCount = id => procs ? procs.sessions.filter(r => r.sid === id && r.AgeH >= YOUNG_H).length : 0;

function procGroups() {
  if (!procs) return [];
  const by = new Map();
  for (const r of procs.sessions) {
    if (r.AgeH < YOUNG_H) continue;
    const s = last.find(x => x.id === r.sid);
    const key = s ? s.id : '?';
    if (!by.has(key)) by.set(key, {
      key, name: s ? title(s) : 'Unknown thread', rows: [],
      state: !s ? 'work' : active(s) ? 'work' : Date.now() - s.ts >= IDLE_MS ? 'idle' : 'quiet', ts: s ? s.ts : 0,
    });
    by.get(key).rows.push(r);
  }
  const gs = [...by.values()].sort((a, b) => b.ts - a.ts);
  if (procs.leftovers.length) gs.push({ key: '-', name: 'No session', state: 'gone', rows: procs.leftovers.map(r => ({ ...r, inUse: inUse(r) })) });
  return gs;
}
const suggested = gs => gs.flatMap(g => g.state === 'gone' || g.state === 'idle' ? g.rows.filter(r => !r.Allowed && !r.inUse).map(r => ({ r, g })) : []);
const stateWord = g => g.state === 'gone' ? 'closed or archived' : g.state === 'work' ? 'working' : `idle ${ago(g.ts)}`;

function renderProcs() {
  const on = procsCfg.ok && procsCfg.on;
  island.classList.toggle('showupd', procsCfg.ok && !procsCfg.asked);
  if (procsCfg.ok && !procsCfg.asked && !updEl.firstChild) updEl.innerHTML = `<div class="tile">
    <div class="q">New: Processes</div>
    <p>Claude sessions can leave dev servers, log tails and watchers running after you are done with them. They hold ports and memory until you restart.</p>
    <p>LOUPE can list them under each thread and point out the ones from threads you have finished. You pick what closes, and nothing closes without your OK.</p>
    <div class="btns"><button class="btn" data-a="later">Not now</button><button class="btn pri" data-a="on">Turn on</button></div></div>`;
  const gs = on ? procGroups() : [], sg = suggested(gs);
  const all = gs.flatMap(g => g.rows), mb = all.reduce((a, r) => a + r.MemMB, 0);
  chipEl.textContent = on && sg.length ? `${sg.length} to kill` : '';
  island.classList.toggle('empty', !last.length && !chipEl.textContent && !linkOn()); // no threads but leftovers: stay visible
  island.classList.toggle('hasprocs', on && !!procs);
  procrow.innerHTML = `Processes<span></span>${all.length} · ${mb} MB${sg.length ? ` · ${sg.length} to kill` : ''}`;
  island.classList.toggle('procsview', on && pview);
  if (!on || !pview) return;
  const picked = sg.filter(x => !unpicked.has(x.r.Pid)), pmb = picked.reduce((a, x) => a + x.r.MemMB, 0);
  let h = `<div class="top"><b>Processes</b><span>${all.length} · ${mb} MB</span><span class="sp"></span><button class="ib" data-a="back">Threads</button><button class="ib" data-a="off">Turn off</button></div><div class="tile list">`;
  if (!gs.length) h += '<div class="empty">Nothing running in the background.</div>';
  h += gs.map(g => {
    const open = openG.has(g.key), gm = g.rows.reduce((a, r) => a + r.MemMB, 0);
    return `<div class="grp${open ? ' open' : ''}"><button class="gh ${g.state === 'idle' || g.state === 'quiet' ? 'idle' : g.state === 'gone' ? 'gone' : ''}" data-g="${esc(g.key)}">` +
      `<span class="nm">${esc(g.name)}</span><span class="st">${stateWord(g)}</span><span class="ct">${g.rows.length} · ${gm} MB</span><span class="cv">›</span></button>` +
      (open ? g.rows.map(r => `<div class="p${r.Allowed ? ' keep' : ''}" data-pid="${r.Pid}"><span class="n" data-open="1" title="PID ${r.Pid}">${esc(r.Label || r.Name)}${r.Allowed ? '<span class="tag">keep</span>' : ''}</span>` +
        `<span class="m">${r.Ports ? `:${esc(r.Ports.split(',')[0])} · ` : ''}${r.MemMB} MB · ${hrs(r.AgeH)}</span>${r.inUse ? '<span class="tag">in use</span>' : `<button class="x" data-kill="${r.Pid}">Kill</button>`}` +
        `<div class="cmd">PID ${r.Pid} · ${esc(r.Cmd)}</div></div>`).join('') : '') + '</div>';
  }).join('');
  h += '</div><div class="tile">';
  if (pask) {
    const set = all.filter(r => pask.includes(r.Pid)), m = set.reduce((a, r) => a + r.MemMB, 0);
    h += `<div class="sline"><span class="sum"><b>Kill ${set.length === 1 ? esc(set[0].Label || set[0].Name) : `${set.length} processes`}?</b> ${m} MB, can't be undone</span>` +
      `<button class="btn sm" data-a="no">Cancel</button><button class="btn sm kill" data-a="yes">Kill</button></div>`;
  } else if (presult || pfail) {
    h += `<div class="sline"><span class="sum">${pfail ? `<b class="bad">${esc(pfail)}</b> ` : ''}${esc(presult)}</span></div>`;
  } else if (!sg.length) {
    h += '<div class="sline"><span class="sum">Nothing to kill</span></div>';
  } else {
    if (review) h += sg.map(({ r, g }) => `<div class="s${unpicked.has(r.Pid) ? '' : ' on'}" data-pick="${r.Pid}"><span class="ck"></span>` +
      `<span class="n">${esc(r.Label || r.Name)}</span><span class="why">${g.state === 'gone' ? 'thread gone' : `idle ${ago(g.ts)}`} · ${r.MemMB} MB</span></div>`).join('');
    h += `<div class="sline"><span class="sum"><b>${picked.length} to kill</b> · ${pmb} MB</span><button class="btn sm" data-a="review">${review ? 'Done' : 'Review'}</button>` +
      `<button class="btn sm kill" data-a="kp"${picked.length ? '' : ' disabled'}>Kill ${picked.length}</button></div>`;
  }
  const keep = procsEl.querySelector('.list'), top = keep ? keep.scrollTop : 0;
  procsEl.innerHTML = h + '</div>';
  const list = procsEl.querySelector('.list'); if (list) list.scrollTop = top;
}

window.loupe.onProcs(p => { procs = p; render(last); });
procrow.onclick = e => { e.stopPropagation(); pview = true; presult = pfail = ''; window.loupe.procs(); renderProcs(); };
updEl.addEventListener('click', e => {
  e.stopPropagation();
  const a = e.target.closest('[data-a]'); if (!a) return;
  procsCfg.asked = true; updEl.replaceChildren();
  if (a.dataset.a === 'on') { procsCfg.on = true; pview = true; window.loupe.setConfig({ procs: true, procsAsked: true }); }
  else window.loupe.setConfig({ procsAsked: true });
  renderProcs();
});
procsEl.addEventListener('click', async e => {
  e.stopPropagation(); // the re-render detaches e.target, so the island's fold-on-click check can't see it came from here
  const t = e.target.closest('[data-a], [data-g], [data-kill], [data-pick], [data-open]'); if (!t) return;
  const a = t.dataset.a;
  if (a === 'back') pview = false;
  else if (a === 'off') { procsCfg.on = false; pview = false; window.loupe.setConfig({ procs: false, procsAsked: true }); }
  else if (a === 'review') review = !review;
  else if (a === 'no') pask = null;
  else if (a === 'kp') pask = suggested(procGroups()).filter(x => !unpicked.has(x.r.Pid)).map(x => x.r.Pid);
  else if (a === 'yes') {
    const pids = pask; pask = null; review = false; pfail = ''; presult = 'Killing…'; renderProcs();
    const rowsNow = procGroups().flatMap(g => g.rows); // pid@start, so a reused PID is never killed
    const out = await window.loupe.kill(pids.map(p => { const r = rowsNow.find(x => x.Pid === p); return r ? `${p}@${r.Started}` : String(p); }));
    const ok = out.filter(l => / killed /.test(l)).length, gone = out.filter(l => / already gone$/.test(l)).length, bad = pids.length - ok - gone;
    pfail = bad ? `${bad} of ${pids.length} not killed` : '';
    presult = bad ? out.find(l => !/ killed | already gone$/.test(l)) || '' : `${ok} killed${gone ? `, ${gone} already gone` : ''}`;
    setTimeout(() => { presult = pfail = ''; renderProcs(); }, 4000);
  }
  else if (t.dataset.g) { const k = t.dataset.g; openG.has(k) ? openG.delete(k) : openG.add(k); }
  else if (t.dataset.kill) pask = [+t.dataset.kill];
  else if (t.dataset.pick) { const p = +t.dataset.pick; unpicked.has(p) ? unpicked.delete(p) : unpicked.add(p); }
  else if (t.dataset.open) t.closest('.p').classList.toggle('open');
  if (!t.dataset.open) renderProcs();
});
// --- the Claude link (main.js linkState): Link Claude, Repair link or Get Node.js in the open panel
const linkEl = $('link');
function drawLink() {
  island.classList.toggle('linkbad', linkOn());
  if (!linkOn()) return linkEl.replaceChildren();
  const st = linkBad.state, failed = linkFailed(), t = {
    none: ['Link Claude Code to LOUPE', 'Adds 10 hooks to Claude Code so your sessions show here. Your other hooks stay, and settings.json is backed up first.', 'Link Claude'],
    broken: ['Claude link needs repair', `${linkBad.problem} Sessions and prompts may not show here until it is fixed.`, 'Repair link'],
    pipe: ['I am not connected to Claude', 'Sessions and prompts stay in Claude until I am.', 'Try again'],
    node: ['Node.js not found', 'Claude reaches me through Node.js, so sessions may not show here. Install it, then quit LOUPE and open it again.', 'Get Node.js'],
  }[st];
  linkEl.classList.toggle('bad', failed);
  linkEl.innerHTML = `<div class="tile"><div class="q">${esc(t[0])}</div><p>${esc(t[1])}</p>` +
    (linkBad.details ? `<details class="det"><summary>Details</summary><pre>${esc(linkBad.details)}</pre></details>` : '') +
    `<div class="btns"><button class="btn" data-a="later">Not now</button><button class="btn ${failed ? 'kill' : 'pri'}" data-a="${st === 'node' ? 'node' : 'link'}">${esc(t[2])}</button></div></div>`;
}
linkEl.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.a === 'later') { linkLater = true; drawLink(); render(last); } else window.loupe.link(b.dataset.a);
});
window.loupe.onLink(l => { if (JSON.stringify(l) !== JSON.stringify(linkBad)) linkLater = false; linkBad = l; drawLink(); render(last); });

// --- dictation (Windows; main.js + dictate.js): main watches the keys and pastes, this window records.
// The pill shows the orb's level bars, a strip of recent levels, a timer and the style the front app picked.
// No level past the noise floor for 1.2 s turns it red: "no audio".
const dwave = $('dwave'), dtm = $('dtm'), dtag = $('dtag'), BARS = 18, NOISE = 0.012, SILENT = 1200;
dwave.innerHTML = '<i></i>'.repeat(BARS);
const dbars = [...dwave.children];
let rec = null, dictEnd = 0, micBad = ''; // micBad: why the mic did not open, kept for main's "noaudio" reply
function dictShow(s, words) {
  clearTimeout(dictEnd);
  dictDot = s === 'done' ? 'idle' : s || null; // done: the mark settles while "pasted" shows
  island.classList.toggle('dict', !!s);
  island.classList.toggle('polish', s === 'polish');
  if (s) { dotNow = dictDot; kick(); say(verbEl, words); verbEl.classList.remove('need'); verbEl.classList.toggle('bad', s === 'noaudio' || s === 'err'); } else { setLevel(0); render(last); }
}
const dictLater = (ms, s, words) => { dictShow(s, words); dictEnd = setTimeout(() => dictShow(null), ms); };
async function recStart(m) {
  micBad = '';
  dtag.textContent = m.tag || '';
  dtm.textContent = '0:00';
  dbars.forEach(b => (b.style.height = '2px'));
  dictShow('listen', m.locked ? 'hands-free' : 'listening');
  ding('rec');
  const r = rec = { chunks: [], heard: false, t0: performance.now(), levels: Array(BARS).fill(0), quiet: false };
  try {
    r.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
    if (rec !== r) return void r.stream.getTracks().forEach(t => t.stop()); // let go before the mic opened
    r.ac = new AudioContext();
    const src = r.ac.createMediaStreamSource(r.stream), an = r.ac.createAnalyser(), sp = r.ac.createScriptProcessor(4096, 1, 1);
    an.fftSize = 1024; r.buf = new Float32Array(an.fftSize);
    sp.onaudioprocess = e => r.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    src.connect(an); src.connect(sp); sp.connect(r.ac.destination);
    r.nodes = [src, sp];
    r.tick = setInterval(() => {
      an.getFloatTimeDomainData(r.buf);
      let sum = 0; for (const v of r.buf) sum += v * v;
      const rms = Math.sqrt(sum / r.buf.length), now = performance.now();
      if (rms > NOISE) r.heard = true, r.lastLoud = now;
      const lv = Math.min(1, rms * 9); setLevel(lv);
      r.levels.push(lv); r.levels.shift();
      dbars.forEach((b, i) => (b.style.height = Math.max(2, 20 * r.levels[i]) + 'px'));
      const sec = Math.floor((now - r.t0) / 1000);
      dtm.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      const quiet = now - (r.lastLoud || r.t0) > SILENT;
      if (quiet !== r.quiet) { r.quiet = quiet; dictShow(quiet ? 'noaudio' : 'listen', quiet ? 'no audio · check mic' : (m.locked || r.locked) ? 'hands-free' : 'listening'); if (r.heard) verbEl.classList.remove('bad'); } // a pause after speech is no failure
    }, 50);
  } catch (e) {
    r.failed = true;
    micBad = { NotFoundError: 'no mic found', NotAllowedError: 'mic access denied' }[e.name] || 'mic did not open';
    dictShow('noaudio', micBad);
  }
}
function recEnd(r) {
  clearInterval(r.tick);
  if (r.stream) r.stream.getTracks().forEach(t => t.stop());
  if (r.nodes) r.nodes.forEach(n => n.disconnect());
  const rate = r.ac ? r.ac.sampleRate : 16000;
  if (r.ac) r.ac.close();
  return rate;
}
// float chunks at the device rate -> 16 kHz mono 16-bit WAV, what whisper.cpp reads
function toWav(chunks, rate) {
  const len = chunks.reduce((a, c) => a + c.length, 0), all = new Float32Array(len);
  let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
  const ratio = rate / 16000, n = Math.floor(len / ratio), pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * ratio), z = Math.min(len, Math.floor((i + 1) * ratio));
    let sum = 0; for (let j = a; j < z; j++) sum += all[j];
    pcm[i] = Math.max(-1, Math.min(1, sum / Math.max(1, z - a))) * 0x7fff;
  }
  const b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (p, t) => { for (let i = 0; i < t.length; i++) v.setUint8(p + i, t.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
  new Uint8Array(b, 44).set(new Uint8Array(pcm.buffer));
  return { bytes: new Uint8Array(b), secs: n / 16000 };
}
window.loupe.onDict(m => {
  if (m.cmd === 'start') return recStart(m);
  if (m.cmd === 'lock') { if (rec) rec.locked = true; return say(verbEl, 'hands-free'); }
  if (m.cmd === 'cancel') { if (rec) recEnd(rec); rec = null; if (m.quiet) return dictShow(null); ding('cancel'); return dictLater(600, 'done', 'cancelled'); }
  if (m.cmd === 'stop') { // main waits for an answer to every stop, even with no mic
    const r = rec; rec = null;
    ding('stop');
    if (!r || r.failed) return window.loupe.dictAudio({ bytes: new Uint8Array(0), secs: 0, heard: false });
    const wav = toWav(r.chunks, recEnd(r));
    dictShow('polish', 'transcribing');
    return window.loupe.dictAudio({ ...wav, heard: r.heard });
  }
  if (m.phase === 'polish') return dictShow('polish', 'transcribing');
  if (m.phase === 'done') return dictLater(1200, 'done', `pasted · ${m.words} ${m.words === 1 ? 'word' : 'words'}`);
  if (m.phase === 'noaudio') return dictLater(2500, 'noaudio', micBad || 'no audio · check mic');
  if (m.phase === 'error') return dictLater(2500, 'err', m.text || 'dictation failed');
});
