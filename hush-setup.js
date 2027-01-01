// The guide column of the Hush setup window. Main sends 'hush-setup-event'; the lit step comes from hush-setup-steps.js.
const api = window.loupe || {}, $ = id => document.getElementById(id);
const STEPS = [
  ['Sign in to Discord', 'On the right. LOUPE never sees your password. Then press New Application'],
  ['New Application, name it Hush', 'Tick the terms box, then Create'],
  ['OAuth2: add http://localhost', 'Under Redirects, then Save Changes'],
  ['Copy the Client ID', 'LOUPE catches it, nothing to paste'],
  ['Reset Secret, then Copy', 'Saved where Hush reads it'],
];
const st = { url: '', id: false, secret: false, saved: false, running: false, error: '' };
const call = (f, ...a) => (typeof api[f] === 'function' ? Promise.resolve(api[f](...a)).catch(() => null) : Promise.resolve(null));

function draw() {
  const { cur, done, running } = window.hushSteps.stepFor(st.url, st);
  $('steps').innerHTML = STEPS.map(([t, d], k) =>
    `<li class="${k < done ? 'done' : k === cur ? 'now' : ''}"><span class="n">${k < done ? '✓' : k + 1}</span><span>${t}<small>${d}</small></span></li>`).join('');
  $('ok').hidden = !st.saved && !running;
  $('ok-t').textContent = running ? 'Hush is running' : 'Keys saved. Starting Hush';
  $('close').hidden = !running;
  $('note').textContent = st.error; $('note').classList.toggle('bad', !!st.error);
}
const on = typeof api.onHushSetup === 'function' ? api.onHushSetup : () => {};
on(e => {
  if (!e) return;
  if (e.step === 'page') st.url = e.url;
  else if (e.step === 'error') st.error = String(e.text || '');
  else if (['id', 'secret', 'saved', 'running'].includes(e.step)) { st[e.step] = true; st.error = ''; }
  draw();
});
$('again').onclick = () => { Object.assign(st, { id: false, secret: false, saved: false, running: false, error: '' }); draw(); call('hushSetup', 'guide'); };
$('fix').onclick = async () => { const r = await call('addonFix', { addon: 'hush' }); if (r && r.ok === false) $('note').textContent = 'Claude is not installed here.'; };
$('close').onclick = () => window.close();
draw();
