// One orb (orb.js: the mark's three dots) shows the most urgent session. The list under it is plain text.
import { INK, markDots, paintDot, blendDots } from './orb.js';

let claudeFront = false; // Claude's window is in front (main.js): no "needs you" sound, no panel popping open
window.loupe.onFront(on => { claudeFront = on; });
const $ = id => document.getElementById(id);
const island = $('island'), sess = $('sess'), more = $('more'), verbEl = $('verb'), projEl = $('proj');
const orbs = [$('orb-s'), $('orb-l')]; // collapsed and open sizes, same state
const rows = new Map();
let hovered = false, last = [];
// a bad Claude link (main.js linkState): { state, problem } or null. linkLater: Not now, until the state changes
let linkBad = null, linkLater = false;
const linkOn = () => !!linkBad && !linkLater;
const LINKWORD = { none: 'Claude not linked', broken: 'Claude link needs repair', node: 'Node.js not found' };

// Mac: main passes the notch size (pt) as ?notch=WxH; index.html's .notch rules shape the island around it
const notch = new URLSearchParams(location.search).get('notch');
if (notch) {
  const [w, h] = notch.split('x'), r = document.documentElement;
  r.classList.add('notch');
  r.style.setProperty('--notch-w', w + 'px');
  r.style.setProperty('--notch-h', h + 'px');
}

function look(s) {
  switch (s && s.state) {
    case 'need': return { s: 'need' };
    case 'work': return { s: 'work' }; // one look for every call: a shape per call was distracting
    case 'think': return { s: 'think' };
    case 'done': return { s: 'done', still: true };
    case 'err': return { s: 'err', still: true }; // stopped: dim dots, red centre
    default: return { s: 'idle', drift: true }; // nothing going on: the LOUPE mark, three white dots
  }
}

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

// --- orb drawing: orb.js gives three dots per state in a 20-unit box
const dpr = Math.min(2, devicePixelRatio || 1);
orbs.forEach(c => {
  const px = +c.dataset.px;
  c.width = c.height = px * dpr;
  c.style.width = c.style.height = px + 'px';
  c._k = (px * dpr) / 20;
  c._ctx = c.getContext('2d');
});
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
// new text fades in instead of snapping
function say(el, t) {
  if (el.textContent === t) return;
  el.textContent = t;
  if (!reduce.matches && getComputedStyle(el).opacity !== '0') el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
}
// #5 #6: a new state blends in over BLEND and holds at least HOLD, so quick tool hops read as one movement.
// Waking from idle, the speed eases up from rest over EASE_IN. Idle, the mark sways a fraction of a unit.
// Values picked in the issue mock (2026-11-21).
const BLEND = 400, HOLD = 600, EASE_IN = 900, DRIFT = 0.5;
let dictLook = null, dictLv = 0; // dictation (below) takes the orb over while it runs
let cur = look(null), from = null, blendAt = 0, next = null, switchedAt = -1e9, rate = 1, clock = 0;
let cols = markDots('idle').map(d => [...INK[d.ink]]); // each dot's colour, eased toward its state's ink
const key = l => [l.s, !!l.still].join();
function setLook(l) { if (key(l) !== key(next || cur)) { next = l; if (l.now) switchedAt = -1e9; kick(); } } // now: dictation doesn't wait out HOLD

function draw(c, t, w, now) {
  const opt = { drift: reduce.matches ? 0 : DRIFT, ts: now / 1000, lv: dictLv }, ctx = c._ctx;
  const B = markDots(cur.s, t, opt), dots = from ? blendDots(markDots(from.s, from.still || from.drift ? 0 : clock, opt), B, w) : B; // the old state keeps its own pose
  ctx.setTransform(c._k, 0, 0, c._k, 0, 0);
  ctx.clearRect(0, 0, 20, 20);
  dots.forEach((d, i) => paintDot(ctx, d, cols[i]));
}

// frames run only while the orb moves, blends or eases; a still orb costs nothing between kicks.
// The idle sway runs at 5 fps on a timer, not on every display refresh: skipped rAF ticks at 60-144 Hz were most
// of LOUPE's idle CPU.
let raf = 0, idle = 0, lastDraw = 0, slow = false;
function frame(now) {
  raf = 0;
  if (now - lastDraw < (slow ? 180 : 30)) { raf = requestAnimationFrame(frame); return; }
  const dt = Math.min(0.1, (now - lastDraw) / 1000);
  lastDraw = now;
  if (next && now - switchedAt >= HOLD) {
    if (!reduce.matches) { from = cur; blendAt = now; }
    if (cur.drift && !next.drift) rate = 0; // waking from idle
    cur = next; next = null; switchedAt = now;
  }
  const w = from ? Math.min(1, (now - blendAt) / BLEND) : 1;
  const want = markDots(cur.s).map(d => INK[d.ink]);
  cols = cols.map((c, i) => c.map((v, j) => v + (want[i][j] - v) * 0.16)); // ink eases over ~0.5 s at 30 fps
  const settled = cols.every((c, i) => c.every((v, j) => Math.abs(v - want[i][j]) < 0.5));
  if (settled) cols = want.map(c => [...c]);
  rate = reduce.matches ? 1 : Math.min(1, rate + dt * 1000 / EASE_IN);
  const still = cur.still || cur.drift || reduce.matches; // the idle sway runs off the wall clock, not this one
  if (!still) clock += dt * rate * rate;
  const drifting = cur.drift && !reduce.matches;
  for (const c of orbs) if (c.offsetParent) draw(c, still ? 0 : clock, w * w * (3 - 2 * w), now); // hidden canvas: skip
  if (w >= 1) from = null;
  const busy = !still || !settled || from || next;
  slow = !busy && drifting;
  if (busy) raf = requestAnimationFrame(frame);
  else if (drifting) idle = setTimeout(kick, 200);
}
const kick = () => { clearTimeout(idle); idle = 0; if (!raf) raf = requestAnimationFrame(frame); };
kick();
reduce.addEventListener('change', kick);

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
  island.classList.toggle('idle', !!head && (head.state === 'idle' || head.state === 'done')); // lighter glass
  const asking = list.filter(s => s.ask && !dismissed.has(askKey(s)));
  // Claude in front: you answer there, so the panel doesn't pop open. The orb still shows "needs you".
  if (!closing) setOpen(hovered || (!claudeFront && (asking.length > 0 || list.some(s => s.state === 'need' && !s.ask))));

  const lk = !head && linkOn() ? { s: 'need', still: true } : look(head);
  if (dictLook) setLook(dictLook); // dictating: the pill is the recorder until it's done
  else {
    setLook(lk);
    say(projEl, head ? [head.name, step(head)].filter(Boolean).join(' › ') : '');
    say(verbEl, head ? verb(head, notch ? 'ear' : 'pill') : linkOn() ? LINKWORD[linkBad.state] : '');
    verbEl.classList.toggle('need', lk.s === 'need');
  }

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
  renderAsk(asking[0], asking.length - 1);
  cues(list);
  renderProcs();
}

// --- audio cues, synthesized (picked in cues.html): N4 needs you, D1 done, E1 error
let sound = true;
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
const ding = k => { if (sound) { actx.resume(); CUE[k](); } };
let trimSoon = 0;
const seen = new Map(); // session id -> last state; a session's first sighting stays silent
function cues(list) {
  for (const s of list) {
    const was = seen.get(s.id);
    if (sound && was && was !== s.state && CUE[s.state] && !(claudeFront && s.state === 'need')) CUE[s.state]();
    seen.set(s.id, s.state);
  }
}

// ask card: rebuilt only when the request changes, so a half-picked multi-select survives state pushes
const askEl = $('card');
const ICON = { Bash: 'run', PowerShell: 'run', Edit: 'edit', Write: 'edit', MultiEdit: 'edit', NotebookEdit: 'edit', Read: 'read' };
let shown = null;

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

function renderAsk(s, waiting) {
  const key = s ? askKey(s) : null;
  if (key === shown) {
    const w = askEl.querySelector('.wait');
    if (w) w.textContent = waiting > 0 ? `+${waiting} waiting` : '';
    return;
  }
  shown = key;
  window.loupe.focus(false); // a new card or none: give the keyboard back
  askEl.replaceChildren();
  if (!s) return;
  const a = s.ask, send = choice => { shown = null; window.loupe.answer(a.req, choice); };

  const who = el('div', 'who');
  who.append(el('b', '', s.name), ...(step(s) ? [el('span', 'st', step(s))] : []));
  if (a.kind === 'perm') { // the tool, as its icon or its name
    const t = el('span', 't');
    t.innerHTML = `<svg class="i" style="width:13px;height:13px"><use href="#${ICON[a.tool] || 'run'}"/></svg>`;
    if (!ICON[a.tool]) t.append(a.tool);
    who.append(t);
  }
  who.append(el('span', 'sp'), el('span', 'wait', waiting > 0 ? `+${waiting} waiting` : ''));
  const inApp = el('button', 'link');
  inApp.title = 'Answer in Claude';
  inApp.innerHTML = '<svg class="i" style="width:13px;height:13px"><use href="#out"/></svg>';
  inApp.onclick = () => { if (a.req) send('app'); window.loupe.open(s.id); };
  // ×: close the card here. A held ask goes back to Claude Code, which then asks in the thread
  const close = el('button', 'link');
  close.title = 'Dismiss';
  close.innerHTML = '<svg class="i" style="width:13px;height:13px"><use href="#x"/></svg>';
  close.onclick = () => { dismissed.add(key); if (a.req) send('app'); shown = null; render(last); };
  who.append(inApp, close);
  askEl.append(who);

  if (a.kind === 'perm') {
    if (a.detail) askEl.append(el('div', 'code', a.detail));
    if (!a.req) return; // mirrored: answered in the thread, the card only shows it
    const row = el('div', 'btns');
    row.append(btn('Allow', 'pri', () => send('allow')), btn('Deny', '', () => send('deny')));
    if (a.always) row.append(btn('Always', '', () => send('always')));
    askEl.append(row);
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
  a.questions.forEach(q => {
    askEl.append(el('div', 'q', q.question));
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
  // mirrored: Claude owns it, so the button just opens the session there, no picking needed (#14)
  const submit = btn(a.req ? 'Submit' : 'Answer in Claude', 'pri', () => { if (!a.req) return window.loupe.open(s.id); if (done()) send(answers()); });
  submit.disabled = !!a.req;
  const ft = el('div', 'btns');
  ft.append(submit);
  askEl.append(ft);
}

// --- open / close: the island morphs between its two sizes, content fades in on top
const EASE = 'cubic-bezier(.32,.72,0,1)'; // fast start, long soft settle
let morph = null, fading = null, closeDelay = 300, closing = null;
window.loupe.onConfig(c => {
  closeDelay = c.closeDelay; sound = c.sound;
  procsCfg = { ok: !!c.procsOk, on: !!c.procs, asked: !!c.procsAsked };
  if (!procsCfg.on) { procs = null; pview = false; }
  renderProcs();
  document.body.classList.toggle('goo-on', c.goo);
  document.documentElement.classList.toggle('dock', !!c.dock);
  document.documentElement.classList.toggle('glass-dark', (c.glass || 'dark') === 'dark');
  document.documentElement.classList.toggle('glass-solid', c.glass === 'solid');
  volEl.value = master.gain.value = c.volume;
  showSound();
});

function setOpen(open) {
  if (island.classList.contains('open') === open && !fading) return;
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
  if (document.body.classList.contains('goo-on')) drip(open, a.height, b.height);
  (open ? island.querySelector('.body') : island.querySelector('.mini')).animate(
    [{ opacity: 0, transform: 'translateY(-4px) scale(.98)' }, { opacity: 1, transform: 'none' }],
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
island.addEventListener('mouseenter', () => {
  window.loupe.hover(true);
  clearTimeout(closing); closing = null;
  if (island.classList.contains('open')) { hovered = true; return; } // still open from the last hover
  entering = setTimeout(() => { entering = null; hovered = true; setOpen(true); }, OPEN_DELAY);
});
island.addEventListener('mouseleave', () => {
  window.loupe.hover(false);
  clearTimeout(entering); entering = null;
  if (!hovered) return; // never opened
  hovered = false;
  clearTimeout(closing);
  closing = setTimeout(() => { closing = null; setOpen(last.some(s => s.state === 'need')); }, closeDelay);
});
window.loupe.onLeave(() => island.dispatchEvent(new MouseEvent('mouseleave'))); // main saw the cursor outside the window
more.addEventListener('click', () => sess.classList.toggle('showterm'));
// Windows: press and drag the island to slide it along its edge (#10). Under 5 px of travel it stays a click.
let dragged = false;
if (!notch) island.addEventListener('pointerdown', e => {
  if (e.button !== 0 || e.target.closest('button, input, textarea')) return;
  const x0 = e.screenX, id = e.pointerId;
  let moving = false;
  const move = ev => {
    const dx = ev.screenX - x0;
    if (!moving && Math.abs(dx) < 5) return;
    if (!moving) { moving = true; island.setPointerCapture(id); window.loupe.drag({ phase: 'start', dx: 0 }); }
    window.loupe.drag({ phase: 'move', dx });
  };
  const up = ev => {
    island.removeEventListener('pointermove', move); island.removeEventListener('pointerup', up); island.removeEventListener('pointercancel', up);
    if (moving) { dragged = true; window.loupe.drag({ phase: 'end', dx: ev.screenX - x0 }); setTimeout(() => { dragged = false; }, 0); }
  };
  island.addEventListener('pointermove', move); island.addEventListener('pointerup', up); island.addEventListener('pointercancel', up);
});
// a click on the open panel (a session row included, which also jumps to it) folds it away. It stays shut until
// the cursor leaves and comes back, since mouseenter only fires again then. A card waiting for an answer keeps it open.
island.addEventListener('click', e => {
  if (dragged) { dragged = false; return; } // the end of a drag, not a click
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

// Mac: main reports where the front app's menus end and the menu bar icons start (window x). When the menus reach
// the left ear, the orb and project slide right through the notch to sit before the verb, shortened to fit before
// the icons; with no room for both, the verb steps aside. Short menus again: they slide back.
if (notch && window.loupe.onMenubar) {
  const mini = island.querySelector('.mini'), side = mini.querySelector('.side'), gap = mini.querySelector('.gap'), orbS = $('orb-s');
  let bar = null;
  const home = () => {
    mini.classList.remove('crowded', 'noverb');
    mini.style.removeProperty('--dx-side'); mini.style.removeProperty('--dx-verb');
    projEl.style.maxWidth = verbEl.style.maxWidth = '';
  };
  const ears = () => {
    if (island.classList.contains('open')) return; // the row is hidden; keep it as it is for when the panel closes
    const mx = mini.getBoundingClientRect().left;
    if (!bar || island.classList.contains('idle') || !projEl.textContent || bar.right <= mx + side.offsetLeft + 2) return home();
    projEl.style.maxWidth = verbEl.style.maxWidth = '';
    mini.classList.remove('noverb');
    const x0 = Math.max(bar.right, mx + gap.offsetLeft + gap.offsetWidth) + 10; // past the menus and the notch
    const room = bar.status - 10 - x0, lead = orbS.offsetWidth + 7;
    const vw = verbEl.offsetWidth; // includes its 10px left padding, the space after the project
    if (lead + projEl.offsetWidth + vw > room) {
      let pmax = room - lead - Math.min(vw, 90);
      if (pmax < 40) { mini.classList.add('noverb'); pmax = room - lead; }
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
let procsCfg = { ok: false, on: false, asked: true }, procs = null, pview = false, pask = null, review = false, presult = '';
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
  } else if (presult) {
    h += `<div class="sline"><span class="sum">${esc(presult)}</span></div>`;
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
procrow.onclick = e => { e.stopPropagation(); pview = true; presult = ''; window.loupe.procs(); renderProcs(); };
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
    const pids = pask; pask = null; review = false; presult = 'Killing…'; renderProcs();
    const rowsNow = procGroups().flatMap(g => g.rows); // pid@start, so a reused PID is never killed
    const out = await window.loupe.kill(pids.map(p => { const r = rowsNow.find(x => x.Pid === p); return r ? `${p}@${r.Started}` : String(p); }));
    const ok = out.filter(l => / killed /.test(l)).length, bad = out.length - ok;
    presult = bad ? `${ok} killed, ${bad} not: ${out.find(l => !/ killed /.test(l))}` : `${ok} killed`;
    setTimeout(() => { presult = ''; renderProcs(); }, 4000);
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
  const st = linkBad.state, t = {
    none: ['Link Claude Code to LOUPE', 'Adds 10 hooks to Claude Code so your sessions show here. Your other hooks stay, and settings.json is backed up first.', 'Link Claude'],
    broken: ['Claude link needs repair', `${linkBad.problem} Link details in the tray has the full list.`, 'Repair link'],
    node: ['Node.js not found', "Claude runs LOUPE's hooks with node. Install it, then repair the link.", 'Get Node.js'],
  }[st];
  linkEl.innerHTML = `<div class="tile"><div class="q">${esc(t[0])}</div><p>${esc(t[1])}</p><div class="btns">` +
    (st === 'node' ? '<button class="btn" data-a="link">Repair link</button>' : '<button class="btn" data-a="later">Not now</button>') +
    `<button class="btn pri" data-a="${st === 'node' ? 'node' : 'link'}">${esc(t[2])}</button></div></div>`;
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
let rec = null, dictEnd = 0;
function dictShow(s, words) {
  clearTimeout(dictEnd);
  dictLook = s ? { s, now: true } : null;
  island.classList.toggle('dict', !!s);
  island.classList.toggle('polish', s === 'polish');
  if (s) { setLook(dictLook); say(verbEl, words); verbEl.classList.remove('need'); } else { dictLv = 0; render(last); }
}
const dictLater = (ms, s, words) => { dictShow(s, words); dictEnd = setTimeout(() => dictShow(null), ms); };
async function recStart(m) {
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
      dictLv = Math.min(1, rms * 9);
      r.levels.push(dictLv); r.levels.shift();
      dbars.forEach((b, i) => (b.style.height = Math.max(2, 20 * r.levels[i]) + 'px'));
      const sec = Math.floor((now - r.t0) / 1000);
      dtm.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
      const quiet = now - (r.lastLoud || r.t0) > SILENT;
      if (quiet !== r.quiet) { r.quiet = quiet; dictShow(quiet ? 'noaudio' : 'listen', quiet ? 'no audio · check mic' : (m.locked || r.locked) ? 'hands-free' : 'listening'); }
    }, 50);
  } catch (e) {
    r.failed = true;
    dictShow('noaudio', 'mic blocked');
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
  if (m.phase === 'noaudio') return dictLater(2500, 'noaudio', 'no audio · check mic');
  if (m.phase === 'error') return dictLater(2500, 'err', m.text || 'dictation failed');
});
