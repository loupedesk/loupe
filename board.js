// Optional task board (config.json "board": its address, off without one). Questions LOUPE holds also show there, so
// another device can answer. The whole list goes out every 2 s while a question is open and answers come back in the
// reply: a question answered elsewhere just stops being listed. Nothing is sent while none is open.
function address(u) {
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.origin : ''; } catch { return ''; }
}

// what the board is told about one open ask. got: answers already in, by question index
function rows(ask, { who, project, got = {} }) {
  return ask.questions.flatMap((q, i) => (i in got || !q || typeof q.question !== 'string' ? [] : [{
    id: `q-${ask.qid}-${i}`, who, project, at: ask.at, question: q.question, head: ask.parts[i].q, why: ask.parts[i].why,
    multi: !!q.multiSelect, closed: !!ask.closed, options: (q.options || []).filter(Boolean).map(o => ({ label: o.label, description: o.description })),
  }]));
}

// kick() is called on every state push; it sends at most one list at a time, EVERY ms apart
function link({ url, from, list, answer, log = () => {}, fetch: get = fetch, now = Date.now, every = 2000 }) {
  let busy = false, at = -Infinity, listed = false, bad = '';
  return async function kick() {
    if (busy || now() - at < every) return;
    const l = list();
    if (!l.length && !listed) return;
    busy = true; at = now();
    try {
      const r = await get(`${url}/api/questions`, { method: 'POST', signal: AbortSignal.timeout(4000),
        headers: { 'content-type': 'application/json', origin: url }, body: JSON.stringify({ from, list: l }) });
      if (!r.ok) throw new Error(`the board said ${r.status}`);
      listed = l.length > 0; bad = '';
      const { answers } = await r.json();
      for (const q of l) if (answers && typeof answers[q.id] === 'string' && answers[q.id]) answer(q.id, answers[q.id]);
    } catch (e) { // the chat and LOUPE still answer; said once per outage
      if (bad !== e.message) log('board', e);
      bad = e.message;
    } finally { busy = false; }
  };
}

module.exports = { address, rows, link };
