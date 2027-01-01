// The tray flyout. Main owns every value: tiles ask main (fly-set, the four tile keys only), buttons send fly-do,
// and main sends the new state back on 'fly' while the flyout shows.
import { run } from './dots.js';

const $ = s => document.querySelector(s), api = window.loupe;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let S = null;

// the header mark runs the current state while the flyout shows; hidden, the loop stops
const mark = $('#mark');
const kick = run(() => ({ state: S ? S.dot : 'idle', shown: document.hidden ? [] : [[mark, 0.27]] }), reduce);

const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
function paint() {
  document.body.classList.toggle('mac', S.mac);
  $('#line').hidden = S.link.bad; $('#fix').hidden = !S.link.bad;
  $('#line').textContent = S.link.bad ? '' : S.link.line;
  $('#fix').textContent = S.link.bad ? S.link.line : ''; $('#fix').classList.toggle('bad', S.link.failed);
  // session rows: text only, built with textContent
  const live = $('#live');
  live.hidden = S.link.bad || !S.rows.length;
  live.replaceChildren(...S.rows.map(r => {
    const b = document.createElement('button'), i = document.createElement('i'), n = document.createElement('span'), s = document.createElement('span');
    b.className = 'ses'; b.onclick = () => api.flyDo('open', r.id);
    i.className = r.state === 'need' ? 'need' : r.state === 'work' || r.state === 'think' ? 'work' : '';
    n.className = 'n'; n.textContent = r.name;
    s.className = r.state === 'need' ? 's need' : 's'; s.textContent = r.step;
    b.append(i, n, s);
    return b;
  }));
  for (const t of document.querySelectorAll('.qt')) t.setAttribute('aria-pressed', String(!!S.cfg[t.dataset.k]));
  $('#where').hidden = S.mac && S.notch; // the Mac notch has one spot; an external display picks top or corner
  for (const b of document.querySelectorAll('.ws button')) b.setAttribute('aria-pressed', String(S.cfg.where === b.dataset.w));
  $('#snd').textContent = S.cfg.sound ? 'On' : 'Off';
  $('#hush').hidden = S.hush === null; // null: this LOUPE has no Hush add-on
  if (S.hush !== null) { $('#hush-s').textContent = cap(S.hush); $('#hush-s').classList.toggle('bad', S.hushBad); }
  $('#ver').textContent = S.ready ? `${S.version} → ${S.ready}` : S.version;
  $('#upd').hidden = !S.ready;
  kick();
}
// main sizes the window to the panel, and shows it after the first size (so after the first paint)
let sized = null;
const set = s => {
  if (!s) return;
  S = s; paint();
  if (!sized) (sized = new ResizeObserver(() => api.flyDo('size', Math.ceil($('#fly').getBoundingClientRect().height)))).observe($('#fly'));
};

for (const t of document.querySelectorAll('.qt')) t.onclick = () => api.flySet(t.dataset.k, !S.cfg[t.dataset.k]).then(set);
for (const b of document.querySelectorAll('.ws button')) b.onclick = () => api.flySet('where', b.dataset.w).then(set);
$('#fix').onclick = () => api.flyDo('link');
$('#gear').onclick = () => api.flyDo('settings');
$('#upd').onclick = () => api.flyDo('update');
$('#quit').onclick = () => api.flyDo('quit');

// each time it shows: the panel rises in, and the mark picks up again
document.addEventListener('visibilitychange', () => {
  kick();
  if (!document.hidden && !reduce.matches) $('#fly').animate([{ opacity: 0, transform: `translateY(${S && S.mac ? -8 : 8}px) scale(.98)` }, { opacity: 1, transform: 'none' }],
    { duration: 420, easing: 'cubic-bezier(.32,.72,0,1)' });
});
api.onFly(set);
api.flyGet().then(set);
