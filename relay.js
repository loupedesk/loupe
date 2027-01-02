// Claude Code hook -> LOUPE. Fail-open: exits 0 with no output whenever LOUPE is closed or doesn't answer.
// Questions and permissions show in the thread at once and LOUPE mirrors them. The tray's "Answer questions on LOUPE"
// and "Answer permissions on LOUPE" make them wait for LOUPE instead (LOUPE hands them back when Claude comes to front).
// With a task board (config "board") a question waits at PermissionRequest: Claude shows it in the thread meanwhile, and the first answer wins.
// LOUPE writes this file to ~/.loupe/relay.js on every launch. Usage in settings.json: node "<home>/.loupe/relay.js"
const net = require('net');
const os = require('os');

const MAC = process.platform === 'darwin';
// LOUPE's app.getPath('userData')
const CFG = MAC ? `${os.homedir()}/Library/Application Support/LOUPE/config.json` : `${process.env.APPDATA}/loupe/config.json`;
const bail = () => process.exit(0);
// LOUPE writes its private pipe address here on launch (pipe.js). No file: LOUPE never ran, so stay out of the way.
let PIPE;
try { PIPE = require('fs').readFileSync(`${os.homedir()}/.loupe/pipe`, 'utf8').trim(); } catch { bail(); }
const cfg = () => {
  try { return JSON.parse(require('fs').readFileSync(CFG, 'utf8')); }
  catch { return {}; }
};
const quick = setTimeout(bail, 400);

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => (raw += c));
process.stdin.on('end', () => {
  let ev;
  try { ev = JSON.parse(raw); } catch { return bail(); }
  ev.orb_entry = process.env.CLAUDE_CODE_ENTRYPOINT || 'cli';
  ev.orb_host = process.env.CLAUDE_CODE_HOST_SESSION_ID || ''; // Claude app session id, for claude:// links
  ev.orb_ts = Date.now();
  ev.orb_ppid = process.ppid; // LOUPE walks up from here to the session's claude.exe, to group its background tasks
  // a held hook keeps its prompt out of the thread, so only the tray switches hold one (#14)
  const q = ev.hook_event_name === 'PreToolUse' && ev.tool_name === 'AskUserQuestion', perm = ev.hook_event_name === 'PermissionRequest';
  const c = cfg(), both = /^https?:\/\//i.test(c.board) && c.answerQuestions === true && ev.tool_name === 'AskUserQuestion';
  ev.orb_wait = both ? perm : (q || perm) && c[q ? 'answerQuestions' : 'answerOnIsland'] === true;
  const sock = net.connect(PIPE, () => {
    if (!ev.orb_wait) return sock.end(JSON.stringify(ev) + '\n', bail);
    clearTimeout(quick); // the hook's own timeout bounds the wait
    sock.write(JSON.stringify(ev) + '\n');
  });
  sock.on('error', bail);
  sock.on('close', bail);
  let reply = '';
  sock.setEncoding('utf8');
  sock.on('data', c => {
    reply += c;
    const i = reply.indexOf('\n');
    if (i < 0) return;
    let out = null;
    try { out = JSON.parse(reply.slice(0, i)); } catch {}
    if (out) process.stdout.write(JSON.stringify(out), bail);
    else bail();
  });
});
