// popup.html: draws the spec main sends (popups.js) with textContent only, reports its height, sends back the pick.
{
  const api = window.loupe, root = document.getElementById('root');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const svg = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '14'); s.setAttribute('height', '14'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); s.append(p); return s; };
  const pick = v => api.popDo('pick', v);
  const mb = n => `${(n / 1048576).toFixed(1)}`;

  function card(S) {
    const c = el('div', S.dot === 'bad' ? 'card bad' : 'card'), hd = el('div', 'hd'), t = el('div', 't');
    c.setAttribute('role', 'alertdialog'); c.setAttribute('aria-label', S.message);
    t.append(el('b', '', S.message));
    if (S.detail) t.append(el('span', '', S.detail));
    const x = el('button', 'x'); x.setAttribute('aria-label', S.progress ? 'Hide' : 'Close'); x.append(svg('M6 6l12 12M18 6L6 18'));
    x.onclick = () => pick(S.cancelId);
    hd.append(el('i', `dot ${S.dot}`), t, x);
    c.append(hd);
    if (S.box) c.append(el('div', S.mono ? 'box mono' : 'box', S.box));
    if (S.details) { const d = el('details', 'det'); d.append(el('summary', '', 'Details'), el('pre', '', S.details)); c.append(d); }
    if (S.progress) {
      const bar = el('div', 'bar'), fill = el('i'), meta = el('div', 'meta'), got = el('span', '', 'starting'), pc = el('span', '', '0%');
      bar.append(fill); meta.append(got, pc); c.append(bar, meta);
      api.onPop(p => {
        const v = Math.max(0, Math.min(100, +p.percent || 0));
        fill.style.width = `${v}%`; pc.textContent = `${Math.round(v)}%`;
        if (p.total) got.textContent = `${mb(p.transferred || 0)} of ${mb(p.total)} MB`;
      });
    } else {
      const btns = el('div', 'btns');
      S.buttons.forEach((b, i) => { const B = el('button', i === S.main ? 'btn p' : 'btn', b); B.onclick = () => pick(i); btns.append(B); });
      c.append(btns);
    }
    root.append(c);
    // Enter runs the main button (focused), Esc answers cancel, like the native box
    if (!S.quiet) (c.querySelector('.btn.p') || c.querySelector('.btn') || x).focus();
    addEventListener('keydown', e => { if (e.key === 'Escape') pick(S.cancelId); });
  }

  function menu(S) {
    const CK = 'M5 12.5l4.5 4.5L19 7.5', CH = 'M9 6l6 6-6 6';
    let sub = null, openRow = null;
    const panel = (rows, at, cls) => {
      const m = el('div', cls); m.setAttribute('role', 'menu');
      rows.forEach((r, i) => {
        if (r.sep) return m.append(el('div', 'sep'));
        const b = el('button', r.accent ? 'row upd' : 'row'), ck = el('span', 'ck');
        b.setAttribute('role', r.check === null ? 'menuitem' : 'menuitemcheckbox');
        if (r.check !== null) b.setAttribute('aria-checked', r.check);
        if (r.check) ck.append(svg(CK));
        b.append(ck, el('span', 'l', r.label));
        if (r.bad) { b.classList.add('bad'); b.title = r.label; } // an error in its own words can run past the row
        b.disabled = r.off;
        if (r.sub) {
          const s = svg(CH); s.classList.add('ch'); b.append(s);
          b.onmouseenter = b.onclick = () => showSub(r.sub, [...at, i], b);
        } else {
          b.onmouseenter = () => { if (!at.length) hideSub(); };
          b.onclick = () => pick([...at, i]);
        }
        m.append(b);
      });
      return m;
    };
    const hideSub = () => { if (sub) sub.classList.remove('on'); if (openRow) openRow.classList.remove('open'); openRow = null; };
    const showSub = (rows, at, b) => {
      hideSub();
      const n = panel(rows, at, 'menu sub on');
      // line it up with its row: bottom-aligned above a bottom taskbar, top-aligned below the menu bar
      if (S.below) n.style.marginTop = `${b.offsetTop - 5}px`;
      else n.style.marginBottom = `${b.offsetParent.offsetHeight - b.offsetTop - b.offsetHeight - 5}px`;
      sub.replaceWith(n); sub = n; openRow = b; b.classList.add('open');
    };
    const main = panel(S.rows, [], 'menu');
    // the submenu slot keeps its room (hidden) so the window's height never jumps
    const longest = S.rows.filter(r => r.sub).sort((a, b) => b.sub.length - a.sub.length)[0];
    sub = longest ? panel(longest.sub, [], 'menu sub') : el('div');
    root.append(sub, main);
    document.body.addEventListener('mousedown', e => { if (e.target === document.body || e.target === root) pick(null); });
    addEventListener('keydown', e => { if (e.key === 'Escape') pick(null); });
  }

  addEventListener('keydown', e => { if (e.key === 'Tab') document.body.classList.add('kb'); });
  api.popGet().then(S => {
    if (!S) return;
    document.body.classList.toggle('mac', !!S.mac);
    document.body.classList.toggle('below', !!S.below);
    (S.kind === 'menu' ? menu : card)(S);
    const size = () => api.popDo('size', root.offsetHeight);
    new ResizeObserver(size).observe(root);
    size();
  });
}
