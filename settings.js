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
  claude: '<path d="M8 2.5v11M2.5 8h11M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6"/>',
  codex: '<path d="M3 4.5 6.5 8 3 11.5M8.5 12h4.5"/>',
  hush: '<rect x="6" y="1.5" width="4" height="8" rx="2"/><path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.5M2 2l12 12"/>',
};
const BAD = ['none', 'broken', 'node'];
let S = null, mode = new URLSearchParams(location.search).get('mode') === 'first' ? 'first' : 'settings', step = 1;

// the tray's checkboxes as cards; Processes and Hush are Windows only, the login item only in the installed app
const feats = () => [
  { k: 'answerQuestions', n: 'Answer questions', ic: 'q', d: 'Questions wait on the island and hide from the thread until you answer.' },
  { k: 'answerOnIsland', n: 'Answer permissions', ic: 'perm', d: 'Allow or deny on the island. The thread waits until you pick.' },
  ...(S.mac ? [] : [{ k: 'procs', n: 'Processes', ic: 'procs', tag: 'Windows', d: 'Lists dev servers and watchers sessions left running, so you can close them.' }]),
  { k: 'sound', n: 'Sounds', ic: 'sound', d: 'A soft tone when a session needs you.' },
  { k: 'goo', n: 'Gooey motion', ic: 'goo', d: 'The orb drops into the panel when it opens.' },
  ...(S.packaged ? [{ k: 'login', n: S.mac ? 'Open at Login' : 'Start with Windows', ic: 'auto',
    d: S.mac ? 'LOUPE opens when you log in and sits in the menu bar.' : 'LOUPE opens with Windows and sits in the tray.' }] : []),
];
const HUSH = { k: 'hush', n: 'Hush', ic: 'hush', d: 'Mutes Discord while you dictate to the Claude app or LOUPE, and unmutes only if it did the muting.' };
const on = k => (k === 'login' ? !!S.login : !!S.cfg[k]);
const svg = (k, s = 16) => `<svg width="${s}" height="${s}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;
const tg = f => `<button class="tg" data-k="${f.k}" aria-pressed="${on(f.k)}" aria-label="${f.n}"></button>`;
const card = (f, wide) => `<div class="card${on(f.k) ? ' on' : ''}${wide ? ' wide' : ''}"><div class="hd"><span class="ic">${svg(f.ic)}</span>` +
  `<span class="nm">${f.n}</span>${f.tag ? `<span class="tag">${f.tag}</span>` : ''}${wide ? '' : tg(f)}</div>` +
  (wide ? `<p class="tx">${f.d}</p>${tg(f)}` : `<p>${f.d}</p>`) + '</div>';

function paint() {
  if (!S) return;
  document.body.classList.toggle('mac', S.mac);
  $('#first').hidden = mode !== 'first'; $('#settings').hidden = mode !== 'settings';
  const F = feats(), html = F.map(f => card(f)).join('') + (S.hush ? card(HUSH, true) : '');
  $('#fr-cards').innerHTML = html; $('#set-cards').innerHTML = html;
  const AG = agents(), nOn = AG.filter(a => a.on).length;
  $('#tiles').innerHTML = step === 1 ? AG.map(a => `<div class="tile${a.on ? ' on' : ''}${a.gone ? ' gone' : ''}" title="${a.n}">${svg(a.id, 28)}</div>`).join('')
    : F.map(f => `<div class="tile${on(f.k) ? ' on' : ''}" title="${f.n}">${svg(f.ic, 28)}</div>`).join('');
  $('#cap').textContent = step === 1 ? `${nOn} of ${AG.filter(a => !a.gone).length} linked` : `${F.filter(f => on(f.k)).length} of ${F.length} on`;

  // the agents: one card each with its own Link / Repair / Unlink. Session names are in the lines, so text only.
  const bad = BAD.includes(S.link.state), line = S.link.line + (bad && S.link.problem ? ` · ${S.link.problem}` : '');
  const A = agents(), linked = A.filter(a => a.on);
  $('#island').classList.toggle('need', !linked.length); $('#island-t').textContent = !linked.length ? 'Link an agent to start' : step === 1 ? `${linked.length} linked` : 'Ready';
  $('#s-link').textContent = line;
  for (const id of ['#agents1', '#agents2']) {
    const box = $(id), wide = id === '#agents1'; box.textContent = '';
    for (const a of A) {
      // first run: a wide row, button on the right. Settings: the button sits beside the status line.
      const c = document.createElement('div'), tag = linked.length > 1 && S.cfg.mainAgent === a.id ? ' <span class="tag">Main</span>' : '';
      const b = `<button class="btn${a.p ? ' p' : ''}" data-a="${a.act}"${a.act ? '' : ' disabled'}></button>`, st = '<div class="st"><span class="dot ' + a.dot + '"></span><span></span></div>';
      c.className = `card ag${wide ? ' wide' : ''}${a.on ? ' on' : ''}${a.gone ? ' gone' : ''}`;
      c.innerHTML = wide ? `<span class="ic">${svg(a.id, 18)}</span><div class="tx"><div class="nm"><span></span>${tag}</div><p></p>${st}</div>${b}`
        : `<div class="hd"><span class="ic">${svg(a.id)}</span><span class="nm"><span></span>${tag}</span></div><p></p><div class="ft">${st}${b}</div>`;
      $('.nm span', c).textContent = a.n; $('p', c).textContent = a.d; $('.btn', c).textContent = a.btn; $('.st span + span', c).textContent = a.line;
      box.append(c);
    }
  }
  const pick = linked.length > 1 ? `<div class="mainrow"><span class="t"><span>Main agent</span><span>Its sessions rank first on the island.</span></span><span class="chips" data-o="mainAgent">${linked.map(a => `<button data-v="${a.id}">${a.n}</button>`).join('')}</span></div>` : '';
  $('#main1').innerHTML = $('#main2').innerHTML = pick;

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
  next.textContent = step === 2 ? 'Start LOUPE' : step === 1 && !linked.length ? 'Skip for now' : 'Next';
  next.classList.toggle('p', step !== 1 || !!linked.length);

  // dictation rows (Windows): the hotkey chips come from main, each with what else on this PC uses it
  if (S.dict) {
    const K = S.dict.keys, cur = K.find(k => k.on) || K[0], key = cur.label;
    $('#dkeys').innerHTML = K.map(k => `<button data-v="${k.id}" title="${k.conflict ? `Also used by: ${k.conflict}` : k.top ? 'Recommended' : ''}">${k.label}</button>`).join('');
    $('#s-dkey').textContent = cur.conflict ? `Also used by: ${cur.conflict}` : cur.top ? 'Recommended: nothing else on this PC uses it' : '';
    $('#s-dict').textContent = S.dict.game ? 'Paused while Apex runs'
      : S.cfg.dictMode === 'hold' ? `Hold ${key}, talk, let go. Text pastes where you type.` : `Tap ${key}, talk, tap again. Text pastes where you type.`;
    $('#s-whisper').textContent = S.dict.whisper || 'Not found: choose the whisper.cpp folder';
    $('#dict-tg').setAttribute('aria-pressed', String(!!S.cfg.dictate));
  }
  // island rows
  $$('.win-only').forEach(r => (r.hidden = S.mac));
  $$('.chips').forEach(c => $$('button', c).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v) === String(S.cfg[c.dataset.o]))));
  const dx = S.cfg.dx;
  $('#s-pos').textContent = dx ? `Dragged ${Math.abs(dx)} px sideways` : 'Centered';
  $('#s-reset').disabled = !dx;
  $('#s-ver').textContent = S.ready ? `${S.version}, ${S.ready} downloaded` : S.version;
  const upd = $('#s-upd'); upd.textContent = S.ready ? `Restart to update to ${S.ready}` : 'Check'; upd.disabled = !S.ready && !S.packaged;
}
// the agent cards: what each link state shows. Codex is listed only once found, last when it isn't.
function agents() {
  const L = S.link.state, C = S.codex.state;
  const claude = { id: 'claude', n: 'Claude Code', d: 'Sessions, approve and deny, and question cards.', on: L === 'ok' || L === 'waiting',
    line: S.link.line + (BAD.includes(L) && S.link.problem ? ` · ${S.link.problem}` : ''), dot: BAD.includes(L) ? 'need' : L === 'off' ? '' : 'ok',
    ...({ none: { btn: 'Link Claude', act: 'link', p: 1 }, off: { btn: 'Link Claude', act: 'link' }, broken: { btn: 'Repair link', act: 'link', p: 1 },
      node: { btn: 'Get Node.js', act: 'link', p: 1 } }[L] || { btn: 'Unlink', act: 'unlink-claude' }) };
  const codex = { id: 'codex', n: 'Codex', d: C === 'absent' ? 'Not installed on this PC.' : 'Sessions, approve and deny. App and CLI.',
    on: C === 'ok' || C === 'waiting', gone: C === 'absent',
    line: C === 'waiting' ? 'Linked. Trust LOUPE once in Codex: Settings > Hooks, or /hooks' : S.codex.line + (S.codex.problem ? ` · ${S.codex.problem}` : ''),
    dot: C === 'broken' || C === 'waiting' ? 'need' : C === 'ok' ? 'ok' : '',
    ...({ absent: { btn: 'Link', act: '' }, none: { btn: 'Link Codex', act: 'link-codex', p: 1 }, broken: { btn: 'Repair link', act: 'link-codex', p: 1 } }[C]
      || { btn: 'Unlink', act: 'unlink-codex' }) };
  return C === 'absent' ? [claude, codex] : claude.on || !codex.on ? [claude, codex] : [codex, claude];
}
const set = s => { if (s) { S = s; paint(); } };

document.addEventListener('click', e => {
  const t = e.target.closest('.tg[data-k]');
  if (t) return void api.setupSet(t.dataset.k, !on(t.dataset.k)).then(set);
  const w = e.target.closest('.pk[data-w]');
  if (w) return void api.setupSet('where', w.dataset.w).then(set);
  const c = e.target.closest('.chips button');
  if (c) { const o = c.parentElement.dataset.o; return void api.setupSet(o, o === 'closeDelay' ? Number(c.dataset.v) : c.dataset.v).then(set); }
  const a = e.target.closest('[data-a]');
  if (a && !a.disabled) api.setupDo(a.dataset.a).then(set);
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
