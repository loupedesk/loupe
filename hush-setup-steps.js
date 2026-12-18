// Which step of the Discord guide is lit. Only what was observed counts: a page address (where the user is) and the
// events main sent (id copied, secret copied, keys saved, Hush running). Loaded by hush-setup.html and by the tests.
// -> { cur: 0..4 the lit step (5 = none left), done: how many steps are ticked, running }
function stepFor(url, ev = {}) {
  if (ev.running) return { cur: 5, done: 5, running: true };
  if (ev.saved || ev.secret) return { cur: 5, done: 5, running: false };
  if (ev.id) return { cur: 4, done: 4, running: false };
  const u = String(url || '');
  // the portal shows its welcome and Log In box at the same address as the signed-in list, so an address alone proves
  // neither: steps 1 and 2 are ticked once an application id is in it (then the app exists, so both happened)
  const made = /\/developers\/applications\/\d+/.test(u);
  const cur = made ? 2 : 0;
  return { cur, done: cur, running: false };
}
if (typeof module !== 'undefined') module.exports = { stepFor };
else window.hushSteps = { stepFor };
