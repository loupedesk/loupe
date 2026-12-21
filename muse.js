// Muse (Julian's Instagram agent, in Meta's cloud) cannot send hooks. It appends one JSON line per event to a status
// file; this reads the new lines and turns each into the hook events sessions.apply already understands. No Electron.
// The file is untrusted: it only supplies display text (cut to 200 characters), never a command or a path.
const fs = require('fs');

const CUT = 200, MAX_LINE = 4096, TAIL = 64 * 1024, REPLAY_MS = 10 * 60e3, QUIET_MS = 10 * 60e3, EVERY_MS = 2000;
const txt = v => (typeof v === 'string' ? v.slice(0, CUT) : '');
const KNOWN = ['turn_start', 'turn_end', 'question', 'permission', 'answered'];

// one parsed status line -> hook-shaped events ([] for anything unusable)
function toEvents(l, now = Date.now()) {
  if (!l || typeof l !== 'object' || typeof l.session !== 'string' || !l.session || !KNOWN.includes(l.event)) return [];
  const chat = txt(l.chat).replace(/[\\/]/g, '-') || 'Muse', text = txt(l.text), task = txt(l.task);
  const t = Date.parse(l.t);
  const base = { session_id: 'muse:' + l.session.slice(0, 100), cwd: 'muse\\' + chat, orb_ts: Math.min(Number.isFinite(t) ? t : now, now) };
  const ev = (hook_event_name, tool_name, tool_input) => ({ ...base, hook_event_name, ...(tool_name ? { tool_name, tool_input } : {}) });
  switch (l.event) {
    case 'turn_start': return [ev('UserPromptSubmit'), ev('PreToolUse', 'Muse', { description: task || text })];
    case 'turn_end': return [ev('Stop')];
    // no orb_req on the next two: nothing waits on LOUPE, so the card only mirrors it (answered in the Muse app)
    case 'question': return [ev('PreToolUse', 'AskUserQuestion', { questions: [{ question: text, header: 'Muse', options: [] }] })];
    case 'permission': return [ev('PermissionRequest', 'Muse', { description: text, command: text })]; // command: the card's code line
    default: return [ev('PostToolUse')]; // answered
  }
}

// polls `file` (fs.watch is unreliable on Dropbox), reads only what was appended, calls apply(ev) per event and onChange()
// once per batch. Returns stop().
function watchMuse({ file, apply, onChange = () => {}, now = Date.now, every = EVERY_MS }) {
  let off = null, rest = Buffer.alloc(0), skip = false; // off null: not read yet. skip: dropping the tail of an overlong line
  const open = new Map(); // session_id -> { last, cwd } for sessions that started a turn and have not ended it

  const take = (ev, t) => {
    apply(ev);
    if (ev.hook_event_name === 'Stop') open.delete(ev.session_id);
    else open.set(ev.session_id, { last: t, cwd: ev.cwd });
  };
  const ingest = (text, replay) => {
    let any = false;
    for (const raw of text.split('\n')) {
      const s = raw.trim();
      if (!s || s.length > MAX_LINE) continue;
      let l; try { l = JSON.parse(s); } catch { continue; }
      const evs = toEvents(l, now());
      if (replay && evs.length && now() - evs[0].orb_ts > REPLAY_MS) continue; // history stays history
      for (const ev of evs) { try { take(ev, evs[0].orb_ts); any = true; } catch {} }
    }
    return any;
  };
  const read = (fd, from, to) => { const b = Buffer.alloc(to - from); fs.readSync(fd, b, 0, b.length, from); return b; };

  function tick() {
    let changed = false, fd = null;
    try {
      fd = fs.openSync(file, 'r');
      const size = fs.fstatSync(fd).size;
      if (off !== null && size < off) { off = null; rest = Buffer.alloc(0); skip = false; } // shrunk or replaced: start over
      if (off === null) {
        const from = Math.max(0, size - TAIL);
        let b = read(fd, from, size);
        if (from > 0) { const i = b.indexOf(10); b = i < 0 ? Buffer.alloc(0) : b.subarray(i + 1); } // the first line is cut
        const end = b.lastIndexOf(10) + 1;
        changed = ingest(b.subarray(0, end).toString('utf8'), true);
        rest = b.subarray(end); off = size;
      } else if (size > off) {
        let b = Buffer.concat([rest, read(fd, off, size)]);
        off = size;
        if (skip) { const i = b.indexOf(10); if (i < 0) b = Buffer.alloc(0); else { b = b.subarray(i + 1); skip = false; } }
        const end = b.lastIndexOf(10) + 1;
        changed = ingest(b.subarray(0, end).toString('utf8'), false);
        rest = b.subarray(end);
      }
      if (rest.length > MAX_LINE) { rest = Buffer.alloc(0); skip = true; }
    } catch { /* missing or unreadable: keep polling quietly */ } finally { if (fd !== null) try { fs.closeSync(fd); } catch {} }
    // Muse cannot tell a closed chat from an idle one: no line for 10 minutes ends the turn
    const t = now();
    for (const [id, o] of [...open]) {
      if (t - o.last <= QUIET_MS) continue;
      try { take({ session_id: id, cwd: o.cwd, hook_event_name: 'Stop', orb_ts: t }, t); changed = true; } catch {}
    }
    if (changed) try { onChange(); } catch {}
  }

  tick();
  const timer = setInterval(tick, every);
  if (timer.unref) timer.unref();
  return () => clearInterval(timer);
}

module.exports = { toEvents, watchMuse };
