// Hush setup, main-process parts that need no Electron: what the clipboard holds (classify), the two Claude prompts, how to
// open a terminal that runs claude, finding the claude CLI, and the clipboard watcher (its clipboard and save are injected).
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// trimmed clipboard text: a Discord Client ID, a Client Secret, or neither
const classify = text => {
  const t = String(text || '').trim();
  if (/^\d{15,22}$/.test(t)) return { id: t };
  if (/^[\w-]{16,64}$/.test(t) && !/^\d+$/.test(t)) return { secret: t };
  return null;
};

const prompts = {
  setup: () => `LOUPE needs Discord keys so its Hush add-on can mute Discord while I dictate. Do the Discord steps in my Chrome with Claude in Chrome. I'm signed in to Discord there.

1. Open https://discord.com/developers/applications. If it asks me to sign in, stop and tell me to sign in, then go on.
2. Click New Application and name it Hush. If a terms box needs ticking, ask me to tick it. Don't tick it yourself.
3. Open OAuth2. Under Redirects, add http://localhost and click Save Changes.
4. Click Copy next to Client ID. LOUPE reads it from the clipboard and shows "Client ID saved".
5. Stop at Client Secret. Tell me: "Click Reset Secret, confirm, then click Copy." Don't click Reset Secret, and don't read, copy or type the secret yourself.
6. When LOUPE shows "Hush is running", tell me it's done. If a step fails, tell me which one and what the page shows.

Don't change anything else in my Discord account.`,
  fix: ({ addon, error, version, os: osName, dir, log }) => {
    const A = String(addon).charAt(0).toUpperCase() + String(addon).slice(1);
    return `LOUPE's ${A} add-on failed on this ${osName}.

Error: ${error}
LOUPE ${version}. Settings folder: ${dir}. Log: ${dir}/loupe.log (last 40 lines below).
Hush comes from github.com/loupedesk/hush releases, checked against its .sig before it is kept. Whisper is whisper.cpp in the folder picked in Settings.

Find the cause and fix it on this machine. Ask me before you install, download or delete anything. Don't change LOUPE's own files in its install folder.
When it's fixed, tell me to press Retry on the ${A} tile in LOUPE Settings.

--- loupe.log, last 40 lines ---
${log}`;
  },
};

// last n lines of a file, '' when it is missing
const tail = (file, n = 40) => { try { return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).slice(-n).join('\n'); } catch { return ''; } };

const which = (cmd, run = execFileSync) => {
  try { return String(run('where', [cmd], { encoding: 'utf8', timeout: 5000, windowsHide: true })).split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || null; }
  catch { return null; }
};

// the claude CLI: PATH first, then where its installers put it. Windows prefers a real .exe (a .cmd shim mangles a multi-line argument).
function findClaude({ platform = process.platform, run = execFileSync, exists = fs.existsSync, home = os.homedir() } = {}) {
  try {
    if (platform === 'win32') {
      const l = String(run('where', ['claude'], { encoding: 'utf8', timeout: 5000, windowsHide: true })).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const p = l.find(x => /\.exe$/i.test(x)) || l[0];
      if (p) return p;
    } else {
      const p = String(run('/bin/zsh', ['-lc', 'command -v claude'], { encoding: 'utf8', timeout: 8000 })).trim().split('\n').pop();
      if (p) return p;
    }
  } catch {}
  const spots = platform === 'win32' ? [path.join(home, '.local', 'bin', 'claude.exe')]
    : [path.join(home, '.local', 'bin', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
  return spots.find(exists) || null;
}

const shq = s => `'${String(s).replace(/'/g, `'\\''`)}'`; // POSIX single quotes
const psq = s => `'${String(s).replace(/'/g, "''")}'`; // PowerShell single quotes

// {cmd, args} that open a NEW visible terminal running claude with the prompt read from promptFile. The prompt text is never
// on the command line: PowerShell gets an -EncodedCommand (no quoting, and wt would split a plain one at ';'), the Mac a
// `$(cat file)`. cwd is where claude starts. wt: pass false to skip Windows Terminal (default: look for wt.exe on PATH).
function launchArgs({ platform = process.platform, claudePath, promptFile, chrome = false, cwd = '', wt = which('wt.exe') }) {
  const flag = chrome ? ' --chrome' : '';
  if (platform === 'darwin') {
    const sh = `${cwd ? `cd ${shq(cwd)} && ` : ''}${shq(claudePath)}${flag} "$(cat ${shq(promptFile)})"`;
    const as = sh.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return { cmd: 'osascript', args: ['-e', `tell application "Terminal" to do script "${as}"`, '-e', 'tell application "Terminal" to activate'] };
  }
  // Windows PowerShell 5.1 drops embedded double quotes in a native argument, so they go in as \"
  const ps = [cwd && `Set-Location -LiteralPath ${psq(cwd)}`, `$p = Get-Content -Raw -LiteralPath ${psq(promptFile)}`,
    `$p = $p -replace '"','\\"'`, `& ${psq(claudePath)}${flag} $p`].filter(Boolean).join('\n');
  const enc = Buffer.from(ps, 'utf16le').toString('base64');
  const shell = ['powershell.exe', '-NoExit', '-EncodedCommand', enc];
  return wt ? { cmd: typeof wt === 'string' ? wt : 'wt.exe', args: [...(cwd ? ['-d', cwd] : []), ...shell] }
    : { cmd: 'cmd.exe', args: ['/c', 'start', '', ...shell] };
}

// Claude Desktop link: a new Code session with the prompt in its composer and the folder set (Desktop asks before
// it takes the folder; q is cut at about 14,000 characters). support.claude.com/en/articles/14729294
const desktopUrl = ({ text, folder }) => `claude://code/new?q=${encodeURIComponent(text)}${folder ? `&folder=${encodeURIComponent(folder)}` : ''}`;

// Clipboard watcher. read() gives the clipboard text, save(id, secret) resolves '' or an error line, emit(event) tells the UI.
// Text on the clipboard at start is ignored, and a repeat of the same text is not seen (polling cannot tell). The id and the
// secret may come in either order; the secret lives only in this closure and is dropped on stop.
function watcher({ read, save, emit, onSaved = () => {}, clear = () => {}, ms = 400, ttl = 15 * 60e3 }) {
  let timer = null, ttlT = null, last = '', id = '', secret = '', busy = false;
  const stop = () => { clearInterval(timer); clearTimeout(ttlT); timer = ttlT = null; id = secret = ''; };
  const tick = async () => {
    if (busy) return;
    let t; try { t = String(read() || '').trim(); } catch { return; }
    if (t === last) return;
    last = t;
    const c = classify(t);
    if (!c) return;
    if (c.id) { id = c.id; emit({ step: 'id', id }); } else { secret = c.secret; emit({ step: 'secret' }); }
    if (!id || !secret) return;
    busy = true;
    const [i, s] = [id, secret];
    let why; try { why = await save(i, s); } catch { why = 'Could not save the keys. Try again.'; }
    busy = false;
    if (!timer) return; // stopped while saving
    if (why) { id = secret = ''; return emit({ step: 'error', text: why }); }
    try { if (String(read() || '').trim() === s) clear(); } catch {} // the secret should not sit on the clipboard
    stop();
    emit({ step: 'saved' });
    onSaved();
  };
  const start = () => {
    stop(); busy = false;
    try { last = String(read() || '').trim(); } catch { last = ''; }
    timer = setInterval(tick, ms);
    ttlT = setTimeout(stop, ttl);
  };
  return { start, stop, active: () => !!timer, tick };
}

module.exports = { classify, prompts, tail, findClaude, launchArgs, desktopUrl, watcher };
